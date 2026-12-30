"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { openDb } from "../../../lib/store";
import { setLang, translate, useLang, useT } from "../../../lib/i18n";

type StoreName = "meta" | "years" | "snapshots" | "progress";

const STORES: { name: StoreName; keyPath: string; label: string }[] = [
  { name: "meta", keyPath: "k", label: "meta" },
  { name: "years", keyPath: "year", label: "years" },
  { name: "snapshots", keyPath: "year", label: "snapshots" },
  { name: "progress", keyPath: "id", label: "progress" },
];

type Row = Record<string, unknown>;

function keyOf(store: StoreName, row: Row): string {
  const keyPath = STORES.find((s) => s.name === store)?.keyPath ?? "id";
  return String(row[keyPath] ?? "");
}

function preview(row: Row): string {
  const text = JSON.stringify(row);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB error"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction error"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

async function readStore(store: StoreName): Promise<Row[]> {
  const db = await openDb();
  const tx = db.transaction(store, "readonly");
  return await requestToPromise(
    tx.objectStore(store).getAll() as IDBRequest<Row[]>,
  );
}

async function putRow(store: StoreName, row: Row): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).put(row);
  await txDone(tx);
}

async function deleteRow(store: StoreName, key: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  const keyPath = STORES.find((s) => s.name === store)?.keyPath ?? "id";
  const value = keyPath === "year" ? Number(key) : key;
  tx.objectStore(store).delete(value);
  await txDone(tx);
}

async function clearStore(store: StoreName): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).clear();
  await txDone(tx);
}

export default function DbToolsPage() {
  const lang = useLang();
  const t = useT();
  const [store, setStore] = useState<StoreName>("snapshots");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorText, setEditorText] = useState("");
  const [editorKey, setEditorKey] = useState(0);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);

  const keyPath = useMemo(
    () => STORES.find((s) => s.name === store)?.keyPath ?? "id",
    [store],
  );

  const refresh = useCallback(async (target: StoreName) => {
    setLoading(true);
    setError("");
    try {
      const list = await readStore(target);
      setRows(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh(store);
  }, [store, refresh]);

  function openAdd() {
    setEditingKey(null);
    setEditorText("");
    setEditorKey((k) => k + 1);
    setEditorOpen(true);
    setNotice("");
  }

  function openEdit(row: Row) {
    setEditingKey(keyOf(store, row));
    setEditorText(JSON.stringify(row, null, 2));
    setEditorKey((k) => k + 1);
    setEditorOpen(true);
    setNotice("");
  }

  async function saveEditor() {
    setError("");
    setNotice("");
    const text = editorRef.current?.value ?? editorText;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      setError(
        `${t("Invalid JSON", "JSON 无效")}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setError(t("JSON must be an object", "JSON 必须是对象"));
      return;
    }
    const row = parsed as Row;
    if (row[keyPath] == null || row[keyPath] === "") {
      setError(t(`Missing key field "${keyPath}"`, `缺少主键字段 "${keyPath}"`));
      return;
    }
    if (store === "snapshots") {
      if (typeof row.year !== "number" || !row.data || typeof row.data !== "object") {
        setError(
          t(
            "snapshots row must be { year: number, data: object }",
            "snapshots 行必须是 { year: number, data: object }",
          ),
        );
        return;
      }
    }
    try {
      await putRow(store, row);
      setEditorOpen(false);
      setNotice(
        t(
          `Saved ${store} key ${String(row[keyPath])}`,
          `已保存 ${store} 主键 ${String(row[keyPath])}`,
        ),
      );
      await refresh(store);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleDelete(row: Row) {
    const key = keyOf(store, row);
    if (!window.confirm(t(`Delete ${store} key ${key}?`, `删除 ${store} 主键 ${key}？`))) return;
    setError("");
    setNotice("");
    try {
      await deleteRow(store, key);
      setNotice(t(`Deleted ${store} key ${key}`, `已删除 ${store} 主键 ${key}`));
      await refresh(store);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleClear() {
    if (!window.confirm(t(`Clear all rows in ${store}?`, `清空 ${store} 中的所有行？`))) return;
    setError("");
    setNotice("");
    try {
      await clearStore(store);
      setNotice(t(`Cleared ${store}`, `已清空 ${store}`));
      await refresh(store);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-accent-10 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="text-[15px] font-semibold tracking-tight">
              Aero Allocate
            </Link>
            <span className="hidden text-xs text-accent-50 sm:inline">
              {translate(lang, "dbtoolsSubtitle")}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={translate(lang, "language")}
              onClick={() => setLang(lang === "en" ? "zh" : "en")}
              className="rounded-full bg-accent-5 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent-10"
            >
              {lang === "en" ? "EN → 中文" : "中文 → EN"}
            </button>
            <Link
              href="/"
              className="rounded-full bg-accent-5 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent-10"
            >
              {translate(lang, "home")}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">dbtools</h1>
            <p className="mt-1 text-xs text-accent-50">
              {translate(lang, "dbtoolsDesc")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={openAdd}
              className="rounded-xl bg-brand-40 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-50"
            >
              {t("+ Add / Update", "+ 新增 / 更新")}
            </button>
            <button
              type="button"
              onClick={() => void handleClear()}
              className="rounded-xl bg-accent-5 px-4 py-2 text-xs font-medium transition-colors hover:bg-accent-10"
            >
              {t("Clear table", "清空表")}
            </button>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          {STORES.map((s) => (
            <button
              key={s.name}
              type="button"
              onClick={() => {
                setRows([]);
                setStore(s.name);
                setEditorOpen(false);
                setNotice("");
                setError("");
              }}
              className={`rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                store === s.name
                  ? "bg-brand-5 text-brand-40 ring-1 ring-brand-40"
                  : "bg-accent-5 hover:bg-accent-10"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 rounded-xl bg-red-50/10 px-4 py-3 text-sm text-red-50">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-4 rounded-xl bg-green-50/10 px-4 py-3 text-sm text-green-50">
            {notice}
          </div>
        )}

        {editorOpen && (
          <div className="mt-4 rounded-2xl bg-accent-5 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">
                {editingKey == null
                  ? t(`Add / Update ${store}`, `新增 / 更新 ${store}`)
                  : t(`Edit ${store} key ${editingKey}`, `编辑 ${store} 主键 ${editingKey}`)}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-lg px-2 py-1 text-xs text-accent-50 transition-colors hover:bg-accent-10 hover:text-foreground"
              >
                {t("Close", "关闭")}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-accent-50">
              {t("Key field: ", "主键字段：")}
              <span className="font-mono">{keyPath}</span>
              {t(". Existing key will be overwritten.", "。已有主键将被覆盖。")}
            </p>
            <textarea
              key={editorKey}
              ref={editorRef}
              defaultValue={editorText}
              spellCheck={false}
              className="mt-3 h-80 w-full resize-y rounded-xl border border-accent-20 bg-background p-3 font-mono text-[11px] leading-relaxed outline-none focus:border-brand-40"
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void saveEditor()}
                className="rounded-xl bg-brand-40 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-50"
              >
                {t("Save", "保存")}
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 overflow-x-auto rounded-2xl bg-accent-5 p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">
              {store} <span className="text-accent-50">({rows.length})</span>
            </h2>
            <button
              type="button"
              onClick={() => void refresh(store)}
              className="rounded-lg px-2 py-1 text-xs text-accent-50 transition-colors hover:bg-accent-10 hover:text-foreground"
            >
              {t("Refresh", "刷新")}
            </button>
          </div>
          {loading ? (
            <div className="mt-4 text-xs text-accent-50">{t("Loading…", "加载中…")}</div>
          ) : rows.length === 0 ? (
            <div className="mt-4 text-xs text-accent-50">{t("No rows.", "没有数据。")}</div>
          ) : (
            <table className="mt-3 w-full text-left text-xs">
              <thead>
                <tr className="border-b border-accent-10 text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  <th className="py-2 pr-3 font-medium">{t("Key", "主键")}</th>
                  <th className="py-2 pr-3 font-medium">{t("Preview", "预览")}</th>
                  <th className="py-2 text-right font-medium">{t("Actions", "操作")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const key = keyOf(store, row);
                  return (
                    <tr
                      key={key || `${store}-${index}`}
                      className="border-b border-accent-10 align-top"
                    >
                      <td className="py-2 pr-3 font-mono text-[11px]">{key}</td>
                      <td className="max-w-xl break-all py-2 pr-3 font-mono text-[10px] text-accent-50">
                        {preview(row)}
                      </td>
                      <td className="whitespace-nowrap py-2 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(row)}
                          className="rounded-lg bg-accent-10 px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-accent-20"
                        >
                          {t("Edit", "编辑")}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(row)}
                          className="ml-2 rounded-lg bg-red-50/10 px-2.5 py-1 text-[11px] font-medium text-red-50 transition-colors hover:bg-red-50/20"
                        >
                          {t("Delete", "删除")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </main>
    </div>
  );
}
