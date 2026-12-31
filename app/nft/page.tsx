"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  getKey,
  getNftSnapshot,
  listNftSnapshots,
  nftSnapshotId,
  putNftSnapshot,
  removeNftSnapshot,
  type NftSnapshotRecord,
} from "../../lib/store";
import {
  CHAIN_KEYS,
  LEDGER_VERSION,
  runLedger,
} from "../../lib/ledger/engine";
import { fmtUsdc } from "../../lib/format";
import { useT } from "../../lib/i18n";
import { AppHeader } from "../_components/app-header";
import { TokenIdForm } from "./token-id-form";

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
}

function fmtApr(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(2)}%`;
}

function isAbortError(err: unknown): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return err.name === "AbortError";
  }
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: string }).name === "AbortError"
  );
}

export default function NftIndexPage() {
  const t = useT();
  const router = useRouter();
  const abortRef = useRef<AbortController | null>(null);
  const syncingRef = useRef(false);
  const bufRef = useRef<string[]>([]);
  const rafRef = useRef<number | null>(null);

  const [records, setRecords] = useState<NftSnapshotRecord[]>([]);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [syncingTarget, setSyncingTarget] = useState<{
    tokenId: string;
    year: number;
  } | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [syncError, setSyncError] = useState("");
  const [syncNotice, setSyncNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [storedKey, list] = await Promise.all([
        getKey(),
        listNftSnapshots(),
      ]);
      if (!cancelled) {
        setApiKey(storedKey);
        setRecords(list);
        setLoaded(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
      abortRef.current?.abort();
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const pushLine = useCallback((line: string) => {
    bufRef.current = [...bufRef.current, line].slice(-3);
    if (rafRef.current == null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setLines(bufRef.current);
      });
    }
  }, []);

  const syncNft = useCallback(
    async (tokenId: string, year: number) => {
      if (syncingRef.current) return;
      if (!apiKey) {
        setSyncError(
          t(
            "Alchemy API key is required. Please configure it on the home page first.",
            "需要先在首页配置 Alchemy API 密钥后再同步。",
          ),
        );
        return;
      }

      syncingRef.current = true;
      setSyncingTarget({ tokenId, year });
      setSyncError("");
      setSyncNotice("");
      bufRef.current = [];
      setLines([]);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const file = await runLedger({
          tokenIds: [tokenId],
          year,
          key: apiKey,
          chainFilter: CHAIN_KEYS,
          signal: controller.signal,
          onProgress: (evt) => {
            if (controller.signal.aborted) return;
            pushLine(evt.line);
          },
        });

        await putNftSnapshot({
          id: nftSnapshotId(year, tokenId),
          year,
          tokenId,
          generatedAt: file.generatedAt,
          totalUsdc: file.yearAccruedUsdc,
          yearApr: file.yearApr,
          version: file.version,
          data: file,
        });

        setRecords(await listNftSnapshots());
        setSyncNotice(
          t(
            `Synced #${tokenId} (${year}). Click the record below to view details.`,
            `已完成 #${tokenId}（${year} 年）同步。请点击下方列表中的记录查看详情。`,
          ),
        );
      } catch (err) {
        if (isAbortError(err)) {
          setSyncNotice(t("Sync cancelled.", "同步已取消。"));
        } else {
          setSyncError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        abortRef.current = null;
        syncingRef.current = false;
        setSyncingTarget(null);
      }
    },
    [apiKey, pushLine, t],
  );

  async function handleAnalyze(tokenId: string, year: number) {
    setSyncError("");
    setSyncNotice("");
    const cached = await getNftSnapshot(year, tokenId);
    if (
      cached &&
      cached.version === LEDGER_VERSION &&
      cached.data?.version === LEDGER_VERSION
    ) {
      router.push(`/nft/${tokenId}?year=${year}`);
      return;
    }
    await syncNft(tokenId, year);
  }

  function handleCancel() {
    abortRef.current?.abort();
  }

  async function handleRemove(year: number, tokenId: string) {
    const ok = window.confirm(
      t(
        `Delete cached ${year} report for NFT #${tokenId}?`,
        `删除本地缓存的 #${tokenId}（${year} 年）报告？`,
      ),
    );
    if (!ok) return;
    await removeNftSnapshot(year, tokenId);
    setRecords(await listNftSnapshots());
  }

  const syncing = syncingTarget !== null;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <AppHeader subtitle={t("Single-NFT Analytics", "单 NFT 历史分析")} />

      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
        <section className="rise-in grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
          <div className="flex flex-col justify-between rounded-2xl bg-accent-5 p-5 sm:p-6">
            <div>
              <div className="flex items-center gap-2 text-xs text-accent-50">
                <span className="h-1.5 w-1.5 rounded-full bg-green-50" />
                {t(
                  "Single NFT · Isolated local cache · No wallet",
                  "单 NFT 视角 · 独立本地缓存 · 不影响钱包账本",
                )}
              </div>
              <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
                {t("Analyze any sAERO NFT", "分析任意 sAERO NFT")}
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-accent-50">
                {t(
                  "Enter an sAERO token id and select a calendar year. Cached reports open directly; new queries sync here and appear in your saved list below.",
                  "输入 sAERO token id 并选择年份。已有缓存直接进入详情；新查询在本页同步并添加到下方列表。",
                )}
              </p>
            </div>
            <div className="mt-6 grid grid-cols-3 gap-3 border-t border-accent-10 pt-4">
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  {t("Source", "来源")}
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {t("On-chain", "链上")}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  {t("Basis", "口径")}
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {t("Calendar year", "自然年")}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  {t("Storage", "存储")}
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {t("Isolated cache", "独立缓存")}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl bg-accent-5 p-5">
            <div>
              <h2 className="text-sm font-semibold">
                {t("What you'll see", "你将看到")}
              </h2>
              <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-accent-50">
                <li className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-40" />
                  {t(
                    "Normalized daily rewards, monthly APR, and weighted yearly APR",
                    "日均奖励、月度 APR 与资金-天加权年度 APR",
                  )}
                </li>
                <li className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-40" />
                  {t(
                    "Cross-month multichain allocation migration and pool entry / exit",
                    "跨月多链票权迁移与池子进出生命周期",
                  )}
                </li>
                <li className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-40" />
                  {t(
                    "Rule-based historical insights with verifiable source evidence",
                    "基于确定性规则与可溯源证据的历史结论",
                  )}
                </li>
              </ul>
            </div>

            <div className="mt-4 border-t border-accent-10 pt-3">
              <h3 className="text-xs font-semibold">
                {t("Storage & scope", "存储与统计口径")}
              </h3>
              <p className="mt-1.5 text-[11px] leading-relaxed text-accent-50">
                {t(
                  "Saved in an isolated IndexedDB store separate from your wallet ledger. Figures are by calendar year using current spot USD prices; cross-year history is not yet available.",
                  "结果保存在独立的 IndexedDB 缓存中，绝不修改你的钱包年度账本。数据按自然年统计并以当前现货价折算，跨年历史待补。",
                )}
              </p>
            </div>
          </div>
        </section>

        <section className="mt-6 rounded-2xl bg-accent-5 p-5">
          {loaded && !apiKey && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5 text-xs text-amber-600 dark:text-amber-400">
              <span>
                {t(
                  "Configure an Alchemy API key on the home page to sync new NFTs.",
                  "请先在首页配置 Alchemy API 密钥以同步新的 NFT。",
                )}
              </span>
              <Link
                href="/"
                className="shrink-0 rounded-lg bg-brand-40 px-3 py-1 font-medium text-white hover:bg-brand-50"
              >
                {t("Configure key", "去配置")}
              </Link>
            </div>
          )}

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <TokenIdForm
                autoFocus
                busy={syncing}
                onAnalyze={(id, y) => void handleAnalyze(id, y)}
              />
            </div>
            {syncing && (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex h-[42px] shrink-0 items-center justify-center rounded-xl border border-accent-20 px-4 text-sm font-medium transition-colors hover:bg-accent-10"
              >
                {t("Cancel", "取消")}
              </button>
            )}
          </div>

          {syncing && syncingTarget && (
            <div className="mt-3 h-[70px] overflow-hidden rounded-lg bg-background px-3 py-2 font-mono text-[11px] leading-[18px] text-accent-50">
              {lines.length === 0 ? (
                <div>
                  {t(
                    `Syncing #${syncingTarget.tokenId} (${syncingTarget.year})…`,
                    `正在同步 #${syncingTarget.tokenId}（${syncingTarget.year} 年）…`,
                  )}
                </div>
              ) : (
                lines.map((l, i) => (
                  <div key={`${i}-${l}`} className="truncate">
                    {l}
                  </div>
                ))
              )}
            </div>
          )}

          {syncError && (
            <div className="mt-3 rounded-xl bg-red-50/10 px-3.5 py-2.5 text-xs text-red-50">
              {syncError}
            </div>
          )}

          {syncNotice && !syncing && (
            <div className="mt-3 rounded-xl bg-green-50/10 px-3.5 py-2.5 text-xs text-green-50">
              {syncNotice}
            </div>
          )}
        </section>

        <section className="mt-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              {t("Saved Single-NFT Reports", "已查询的单 NFT 记录")}
            </h2>
            <span className="text-[11px] text-accent-50">
              {records.length} {t("saved", "条本地缓存")}
            </span>
          </div>

          {!loaded ? (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <div className="skeleton h-16 rounded-xl" />
              <div className="skeleton h-16 rounded-xl" />
            </div>
          ) : records.length === 0 ? (
            <div className="mt-3 rounded-2xl border border-dashed border-accent-20 py-12 text-center text-xs text-accent-50">
              {t(
                "No single-NFT reports cached yet. Enter a token id above to run your first query.",
                "暂无本地查询记录。请在上方输入 token id 开始查询。",
              )}
            </div>
          ) : (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {records.map((rec) => {
                const stale = rec.version !== LEDGER_VERSION;
                return (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-accent-5 px-4 py-3 transition-colors hover:bg-accent-10"
                  >
                    <Link
                      href={`/nft/${rec.tokenId}?year=${rec.year}`}
                      className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-semibold">
                            #{rec.tokenId}
                          </span>
                          <span className="rounded bg-accent-10 px-1.5 py-0.5 text-[10px] font-medium text-accent-50">
                            {rec.year}
                          </span>
                          {stale && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                              {t("Outdated", "版本过期")}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-accent-50">
                          {fmtDate(rec.generatedAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-right text-xs tabular-nums">
                        <div>
                          <div className="text-[10px] text-accent-50">
                            {t("Rewards", "奖励")}
                          </div>
                          <div className="font-semibold text-brand-40">
                            {fmtUsdc(rec.totalUsdc)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-accent-50">APR</div>
                          <div className="font-medium">{fmtApr(rec.yearApr)}</div>
                        </div>
                      </div>
                    </Link>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={syncing || !apiKey}
                        onClick={() => void syncNft(rec.tokenId, rec.year)}
                        className="rounded-lg px-2 py-1 text-[11px] text-accent-50 transition-colors hover:bg-accent-10 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                        title={t("Re-sync", "重新同步")}
                      >
                        {t("Re-sync", "重拉")}
                      </button>
                      <button
                        type="button"
                        disabled={syncing}
                        onClick={() => void handleRemove(rec.year, rec.tokenId)}
                        className="rounded-lg px-2 py-1 text-[11px] text-accent-50 transition-colors hover:bg-red-50/10 hover:text-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                        title={t("Delete", "删除")}
                      >
                        {t("Delete", "删除")}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
