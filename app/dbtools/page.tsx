"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { openDb } from "../../lib/store";
import mockLedger from "../../test/data/ledger-token-20261228T125622Z.json";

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
    setEditorText(
      store === "snapshots"
        ? JSON.stringify({ year: 2026, data: mockLedger }, null, 2)
        : store === "meta"
          ? JSON.stringify({ k: "", v: "" }, null, 2)
          : store === "years"
            ? JSON.stringify({ year: 2026, status: "ready" }, null, 2)
            : JSON.stringify({ id: "2026|base", payload: {} }, null, 2),
    );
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
      setError(`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setError("JSON must be an object");
      return;
    }
    const row = parsed as Row;
    if (row[keyPath] == null || row[keyPath] === "") {
      setError(`Missing key field "${keyPath}"`);
      return;
    }
    if (store === "snapshots") {
      if (typeof row.year !== "number" || !row.data || typeof row.data !== "object") {
        setError("snapshots row must be { year: number, data: object }");
        return;
      }
    }
    try {
      await putRow(store, row);
      setEditorOpen(false);
      setNotice(`Saved ${store} key ${String(row[keyPath])}`);
      await refresh(store);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleDelete(row: Row) {
    const key = keyOf(store, row);
    if (!window.confirm(`Delete ${store} key ${key}?`)) return;
    setError("");
    setNotice("");
    try {
      await deleteRow(store, key);
      setNotice(`Deleted ${store} key ${key}`);
      await refresh(store);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleClear() {
    if (!window.confirm(`Clear all rows in ${store}?`)) return;
    setError("");
    setNotice("");
    try {
      await clearStore(store);
      setNotice(`Cleared ${store}`);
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
              Local DB Tools
            </span>
          </div>
          <Link
            href="/"
            className="rounded-full bg-accent-5 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent-10"
          >
            ← Home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">dbtools</h1>
            <p className="mt-1 text-xs text-accent-50">
              Inspect and edit the local IndexedDB database (aero-allocate).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={openAdd}
              className="rounded-xl bg-brand-40 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-50"
            >
              + Add / Update
            </button>
            <button
              type="button"
              onClick={() => void handleClear()}
              className="rounded-xl bg-accent-5 px-4 py-2 text-xs font-medium transition-colors hover:bg-accent-10"
            >
              Clear table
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
                  ? `Add / Update ${store}`
                  : `Edit ${store} key ${editingKey}`}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-lg px-2 py-1 text-xs text-accent-50 transition-colors hover:bg-accent-10 hover:text-foreground"
              >
                Close
              </button>
            </div>
            <p className="mt-1 text-[11px] text-accent-50">
              Key field: <span className="font-mono">{keyPath}</span>. Existing key
              will be overwritten.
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
                Save
              </button>
              {store === "snapshots" && (
                <button
                  type="button"
                  onClick={() => {
                    setEditorText(
                      JSON.stringify({ year: 2026, data: mockLedger }, null, 2),
                    );
                    setEditorKey((k) => k + 1);
                  }}
                  className="rounded-xl bg-accent-10 px-4 py-2 text-xs font-medium transition-colors hover:bg-accent-20"
                >
                  Fill mock data (2026)
                </button>
              )}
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
              Refresh
            </button>
          </div>
          {loading ? (
            <div className="mt-4 text-xs text-accent-50">Loading…</div>
          ) : rows.length === 0 ? (
            <div className="mt-4 text-xs text-accent-50">No rows.</div>
          ) : (
            <table className="mt-3 w-full text-left text-xs">
              <thead>
                <tr className="border-b border-accent-10 text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  <th className="py-2 pr-3 font-medium">Key</th>
                  <th className="py-2 pr-3 font-medium">Preview</th>
                  <th className="py-2 text-right font-medium">Actions</th>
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
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(row)}
                          className="ml-2 rounded-lg bg-red-50/10 px-2.5 py-1 text-[11px] font-medium text-red-50 transition-colors hover:bg-red-50/20"
                        >
                          Delete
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
