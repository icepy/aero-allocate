"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getKey } from "../../lib/store";
import { fmtUsdc } from "../../lib/format";
import { useT } from "../../lib/i18n";
import {
  SCREENER_NETWORKS,
  runNetworkScreener,
  sanitizeRpcError,
  type ChainKey,
  type ScreenedPool,
  type ScreenerProgress,
} from "../../lib/screener";
import { AppHeader } from "../_components/app-header";

const HIGH_REWARDS_MIN_USD = 1000;
const MID_REWARDS_MIN_USD = 100;
const ESTIMATE_VOTES = 10_000;

const CHAIN_COLOR: Record<ChainKey, string> = {
  base: "#0232ff",
  op: "#ff0000",
  arb: "#203147",
  eth: "#637eea",
  ink: "#7132f5",
  robinhood: "#cdff00",
  arc: "#392d60",
  elysium: "#34869d",
};

const CHAIN_LABEL: Record<ChainKey, string> = Object.fromEntries(
  SCREENER_NETWORKS.map((n) => [n.key, n.label]),
) as Record<ChainKey, string>;

function shortAddress(addr: string) {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function fmtApr(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

function fmtPower(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtPct(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function estimateFor10kVotes(
  rewards48hUsd: number | null,
  allocationPower: number | null,
): number | null {
  if (
    rewards48hUsd == null ||
    !Number.isFinite(rewards48hUsd) ||
    allocationPower == null ||
    !Number.isFinite(allocationPower) ||
    allocationPower < 0
  ) {
    return null;
  }
  const denom = allocationPower + ESTIMATE_VOTES;
  if (denom <= 0) return null;
  return (rewards48hUsd * ESTIMATE_VOTES) / denom;
}

function fmtElapsed(ms: number) {
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(0).padStart(2, "0");
  return `${m}m ${s}s`;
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

function ArrowIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden className={className}>
      <path
        d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChainBadge({ chain }: { chain: ChainKey }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-20 bg-background px-2 py-0.5 text-[11px] font-medium">
      <span
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: CHAIN_COLOR[chain] }}
      />
      <span>{CHAIN_LABEL[chain]}</span>
    </span>
  );
}

function compareByAprDesc(a: ScreenedPool, b: ScreenedPool): number {
  const aApr =
    a.stakeAprPct != null && Number.isFinite(a.stakeAprPct)
      ? a.stakeAprPct
      : null;
  const bApr =
    b.stakeAprPct != null && Number.isFinite(b.stakeAprPct)
      ? b.stakeAprPct
      : null;
  if (aApr == null && bApr == null) {
    return (b.rewards48hUsd ?? 0) - (a.rewards48hUsd ?? 0);
  }
  if (aApr == null) return 1;
  if (bApr == null) return -1;
  if (bApr !== aApr) return bApr - aApr;
  return (b.rewards48hUsd ?? 0) - (a.rewards48hUsd ?? 0);
}

function compareByPowerAsc(a: ScreenedPool, b: ScreenedPool): number {
  const aPower =
    a.allocationPower != null && Number.isFinite(a.allocationPower)
      ? a.allocationPower
      : null;
  const bPower =
    b.allocationPower != null && Number.isFinite(b.allocationPower)
      ? b.allocationPower
      : null;
  if (aPower == null && bPower == null) {
    return (b.rewards48hUsd ?? 0) - (a.rewards48hUsd ?? 0);
  }
  if (aPower == null) return 1;
  if (bPower == null) return -1;
  if (aPower !== bPower) return aPower - bPower;
  return (b.rewards48hUsd ?? 0) - (a.rewards48hUsd ?? 0);
}

function ElapsedTimer({
  scanning,
  startedAt,
  finalMs,
}: {
  scanning: boolean;
  startedAt: number | null;
  finalMs: number;
}) {
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    if (!scanning || startedAt == null) return;
    setNowMs(Date.now() - startedAt);
    const id = window.setInterval(() => {
      setNowMs(Date.now() - startedAt);
    }, 500);
    return () => window.clearInterval(id);
  }, [scanning, startedAt]);

  return (
    <span className="tabular-nums">
      {fmtElapsed(scanning ? nowMs : finalMs)}
    </span>
  );
}

const PoolResultTable = memo(function PoolResultTable({
  title,
  subtitle,
  pools,
  emptyText,
  copiedKey,
  onCopy,
}: {
  title: string;
  subtitle: string;
  pools: ScreenedPool[];
  emptyText: string;
  copiedKey: string | null;
  onCopy: (rowKey: string, addr: string) => void;
}) {
  const t = useT();

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          <p className="mt-0.5 text-xs text-accent-50">{subtitle}</p>
        </div>
        <span className="font-mono text-xs text-accent-50">
          {pools.length} {t("pools", "个池子")}
        </span>
      </div>

      {pools.length === 0 ? (
        <div className="mt-3 rounded-2xl border border-dashed border-accent-20 py-14 text-center text-sm text-accent-50">
          {emptyText}
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-2xl border border-accent-20 bg-accent-5">
          <table className="w-full min-w-[900px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-accent-20 text-[11px] font-medium text-accent-50">
                <th className="px-3 py-3">{t("Chain", "链")}</th>
                <th className="px-3 py-3">
                  {t("Pool / Address", "池子 / 地址")}
                </th>
                <th className="px-3 py-3 text-right">APR</th>
                <th className="px-3 py-3 text-right">
                  {t("Est. / 10k VP (48h)", "预计 1万票 (48h)")}
                </th>
                <th className="px-3 py-3 text-right">
                  {t("Total Rewards (48h)", "总奖励 (48h)")}
                </th>
                <th className="px-3 py-3 text-right">
                  {t("Fees (48h)", "手续费 (48h)")}
                </th>
                <th className="px-3 py-3 text-right">
                  {t("Incentives (48h)", "激励/贿赂 (48h)")}
                </th>
                <th className="px-3 py-3 text-right">
                  {t("Allocation Power", "票权厚度")}
                </th>
                <th className="px-3 py-3 text-right">
                  {t("Fee Share", "手续费占比")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-accent-10">
              {pools.map((pool) => {
                const rowKey = `${pool.chain}:${pool.gauge}`;
                const isCopied = copiedKey === rowKey;
                return (
                  <tr
                    key={rowKey}
                    className="transition-colors hover:bg-background/60"
                  >
                    <td className="px-3 py-3">
                      <ChainBadge chain={pool.chain} />
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-foreground">
                        {pool.symbol}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span
                          className="font-mono text-[11px] text-accent-50"
                          title={pool.address}
                        >
                          {shortAddress(pool.address)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onCopy(rowKey, pool.address)}
                          className="rounded bg-accent-10 px-1.5 py-0.5 text-[10px] font-medium text-accent-50 transition-colors hover:bg-accent-20 hover:text-foreground"
                        >
                          {isCopied ? t("Copied", "已复制") : t("Copy", "复制")}
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-brand-40">
                      {fmtApr(pool.stakeAprPct)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-green-50">
                      {fmtUsdc(
                        estimateFor10kVotes(
                          pool.rewards48hUsd,
                          pool.allocationPower,
                        ),
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                      {fmtUsdc(pool.rewards48hUsd)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-accent-50">
                      {fmtUsdc(pool.fees48hUsd)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-accent-50">
                      {fmtUsdc(pool.incentives48hUsd)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {fmtPower(pool.allocationPower)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-accent-50">
                      {fmtPct(pool.feeSharePct)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
});

export default function ScreenerPage() {
  const t = useT();
  const abortRef = useRef<AbortController | null>(null);
  const scanningRef = useRef(false);
  const startTimeRef = useRef<number | null>(null);
  const qualifiedRef = useRef<ScreenedPool[]>([]);
  const degradedRef = useRef(0);
  const latestProgressRef = useRef<ScreenerProgress | null>(null);
  const flushTimerRef = useRef<number | null>(null);

  const [loaded, setLoaded] = useState(false);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [finalElapsedMs, setFinalElapsedMs] = useState(0);
  const [progress, setProgress] = useState<ScreenerProgress | null>(null);
  const [pools, setPools] = useState<ScreenedPool[]>([]);
  const [degradedCount, setDegradedCount] = useState(0);
  const [scanError, setScanError] = useState("");
  const [scanNotice, setScanNotice] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const flushUi = useCallback(() => {
    if (flushTimerRef.current != null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (latestProgressRef.current) {
      setProgress(latestProgressRef.current);
    }
    setPools([...qualifiedRef.current]);
    setDegradedCount(degradedRef.current);
  }, []);

  const scheduleFlush = useCallback(() => {
    if (flushTimerRef.current != null) return;
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      if (latestProgressRef.current) {
        setProgress(latestProgressRef.current);
      }
      setPools([...qualifiedRef.current]);
      setDegradedCount(degradedRef.current);
    }, 250);
  }, []);

  useEffect(() => {
    let active = true;
    void getKey().then((stored) => {
      if (!active) return;
      setApiKey(stored);
      setLoaded(true);
    });
    return () => {
      active = false;
      if (flushTimerRef.current != null) {
        window.clearTimeout(flushTimerRef.current);
      }
    };
  }, []);

  async function handleStartScan() {
    if (scanningRef.current || !apiKey) return;
    scanningRef.current = true;
    qualifiedRef.current = [];
    degradedRef.current = 0;
    latestProgressRef.current = null;
    const now = Date.now();
    startTimeRef.current = now;
    setStartedAt(now);
    setFinalElapsedMs(0);
    setScanning(true);
    setScanError("");
    setScanNotice("");
    setPools([]);
    setDegradedCount(0);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await runNetworkScreener({
        key: apiKey,
        minRewardsUsd: HIGH_REWARDS_MIN_USD,
        signal: controller.signal,
        onProgress: (p) => {
          latestProgressRef.current = p;
          scheduleFlush();
        },
        onPool: (pool) => {
          if (pool.degraded) {
            degradedRef.current += 1;
          } else if (
            pool.rewards48hUsd != null &&
            pool.rewards48hUsd > MID_REWARDS_MIN_USD
          ) {
            qualifiedRef.current.push(pool);
          }
          scheduleFlush();
        },
      });
    } catch (err) {
      if (isAbortError(err)) {
        setScanNotice(
          t(
            "Scan cancelled. Showing pools scanned before stopping.",
            "扫描已中止，当前展示已扫描的部分结果。",
          ),
        );
      } else {
        setScanError(sanitizeRpcError(err, apiKey));
      }
    } finally {
      flushUi();
      if (startTimeRef.current != null) {
        setFinalElapsedMs(Date.now() - startTimeRef.current);
      }
      abortRef.current = null;
      scanningRef.current = false;
      setScanning(false);
    }
  }

  function handleStopScan() {
    abortRef.current?.abort();
  }

  const handleCopyAddress = useCallback((rowKey: string, addr: string) => {
    void navigator.clipboard
      .writeText(addr)
      .then(() => {
        setCopiedKey(rowKey);
        window.setTimeout(() => {
          setCopiedKey((cur) => (cur === rowKey ? null : cur));
        }, 1500);
      })
      .catch(() => {
        // clipboard unavailable
      });
  }, []);

  const highPools = useMemo(() => {
    return pools
      .filter(
        (p) =>
          p.rewards48hUsd != null && p.rewards48hUsd >= HIGH_REWARDS_MIN_USD,
      )
      .sort(compareByAprDesc);
  }, [pools]);

  const midPools = useMemo(() => {
    return pools
      .filter(
        (p) =>
          p.rewards48hUsd != null &&
          p.rewards48hUsd > MID_REWARDS_MIN_USD &&
          p.rewards48hUsd < HIGH_REWARDS_MIN_USD,
      )
      .sort(compareByPowerAsc);
  }, [pools]);

  const totalCount = progress?.total ?? 0;
  const scannedCount = progress?.scanned ?? 0;
  const progressPct =
    totalCount > 0 ? Math.min(100, (scannedCount / totalCount) * 100) : 0;

  if (!loaded) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <AppHeader
          subtitle={t(
            `${SCREENER_NETWORKS.length}-Chain 48h Live Scan`,
            `${SCREENER_NETWORKS.length} 链 48h 实时扫描`,
          )}
        />
        <main className="mx-auto max-w-7xl px-4 pb-12 pt-6 sm:px-6">
          <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
            <div className="skeleton h-52 rounded-2xl" />
            <div className="skeleton h-52 rounded-2xl" />
          </div>
          <div className="mt-6 skeleton h-72 rounded-2xl" />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <AppHeader
        subtitle={t(
          `${SCREENER_NETWORKS.length}-Chain 48h Live Scan`,
          `${SCREENER_NETWORKS.length} 链 48h 实时扫描`,
        )}
      />

      <main className="mx-auto max-w-7xl px-4 pb-12 pt-6 sm:px-6">
        <section className="rise-in grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
          <div className="flex flex-col justify-between rounded-2xl bg-accent-5 p-5 sm:p-6">
            <div>
              <div className="flex items-center gap-2 text-xs text-accent-50">
                <span className="h-1.5 w-1.5 rounded-full bg-green-50" />
                {t(
                  "Read-only on-chain scan · Does not touch your ledger",
                  "链上只读扫描 · 不修改本地账本",
                )}
              </div>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
                {t("Live Multichain Pool Scan", "全网池子实时扫描")}
              </h1>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-accent-50">
                {t(
                  "Scan active pools across 8 chains before voting, grouped by 48h rewards and current voting power.",
                  "投票前一键扫描 8 条链的活跃池子，按 48h 奖励规模与当前票权厚度分层呈现。",
                )}
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-accent-10 pt-4">
              <div className="grid grid-cols-3 gap-5">
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                    {t("Window", "统计窗口")}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums">
                    48h
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                    {t("Chains", "覆盖链数")}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums">
                    {SCREENER_NETWORKS.length}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                    {t("Est. Basis", "预估口径")}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums">
                    10k VP
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleStartScan()}
                  disabled={!apiKey || scanning}
                  className="inline-flex h-[40px] items-center justify-center gap-1.5 rounded-xl bg-brand-40 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {scanning
                    ? t("Scanning…", "扫描中…")
                    : progress != null
                      ? t("Rescan", "重新扫描")
                      : t("Start Scan", "开始扫描")}
                  {!scanning && <ArrowIcon className="h-4 w-4" />}
                </button>
                {scanning && (
                  <button
                    type="button"
                    onClick={handleStopScan}
                    className="inline-flex h-[40px] items-center justify-center rounded-xl border border-accent-20 bg-background px-4 text-sm font-medium transition-colors hover:bg-accent-10"
                  >
                    {t("Stop", "停止")}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col rounded-2xl bg-accent-5 p-5">
            {scanning || progress != null ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        scanning
                          ? "animate-pulse bg-brand-40"
                          : "bg-green-50"
                      }`}
                    />
                    {scanning
                      ? t("Live Scan Progress", "实时扫描进度")
                      : t("Scan Complete", "扫描完成")}
                  </div>
                  <div className="flex items-center gap-2.5 font-mono text-xs text-accent-50">
                    {progress?.aeroPriceUsd != null && (
                      <span>AERO ${progress.aeroPriceUsd.toFixed(4)}</span>
                    )}
                    <ElapsedTimer
                      scanning={scanning}
                      startedAt={startedAt}
                      finalMs={finalElapsedMs}
                    />
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-4 gap-2">
                  <div className="rounded-xl bg-background px-3 py-2">
                    <div className="text-[10px] text-accent-50">
                      {t("Scanned", "已扫描")}
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                      {scannedCount}
                      <span className="text-xs font-normal text-accent-50">
                        /{totalCount || "—"}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-xl bg-background px-3 py-2">
                    <div className="text-[10px] text-accent-50">≥ $1,000</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-green-50">
                      {highPools.length}
                    </div>
                  </div>
                  <div className="rounded-xl bg-background px-3 py-2">
                    <div className="text-[10px] text-accent-50">$100–$1k</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-brand-40">
                      {midPools.length}
                    </div>
                  </div>
                  <div className="rounded-xl bg-background px-3 py-2">
                    <div className="text-[10px] text-accent-50">
                      {t("Incomplete", "数据不全")}
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-amber-50">
                      {degradedCount}
                    </div>
                  </div>
                </div>

                <div className="mt-3">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-accent-10">
                    <div
                      className="h-full rounded-full bg-brand-40 transition-all duration-200"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="mt-1.5 h-4 truncate font-mono text-[11px] text-accent-50">
                    {progress?.message ?? "\u00A0"}
                  </div>
                </div>
              </>
            ) : (
              <div>
                <h2 className="text-sm font-semibold">
                  {t("Scan Tiers", "分层规则")}
                </h2>
                <div className="mt-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-background px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-green-50" />
                      <span className="text-xs font-medium">
                        {t("Rewards ≥ $1,000", "总奖励 ≥ $1,000")}
                      </span>
                    </div>
                    <span className="text-[11px] text-accent-50">
                      {t("Ranked by APR ↓", "按 APR 从高到低")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-background px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-brand-40" />
                      <span className="text-xs font-medium">
                        {t("Rewards $100 – $1,000", "总奖励 $100 – $1,000")}
                      </span>
                    </div>
                    <span className="text-[11px] text-accent-50">
                      {t("Ranked by Votes ↑", "按票权厚度从低到高")}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-auto border-t border-accent-10 pt-3">
              <div className="flex flex-wrap gap-1.5">
                {SCREENER_NETWORKS.map((net) => {
                  const cov = progress?.coverage?.find(
                    (c) => c.chain === net.key,
                  );
                  const failed = cov != null && !cov.ok;
                  return (
                    <span
                      key={net.key}
                      title={cov?.error}
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        failed
                          ? "bg-red-50/10 text-red-50"
                          : "bg-background text-accent-50"
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: CHAIN_COLOR[net.key] }}
                      />
                      <span className={cov?.ok ? "text-foreground" : ""}>
                        {net.label}
                      </span>
                      {(scanning || progress != null) && (
                        <span className="font-mono text-accent-50">
                          {cov ? (cov.ok ? cov.gauges : "×") : "…"}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {!apiKey && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50/10 px-4 py-3 text-xs text-amber-50">
            <span>
              {t(
                "No Alchemy API key found. Please configure it on the Home page first.",
                "未检测到 Alchemy API 密钥，请先前往首页配置。",
              )}
            </span>
            <Link
              href="/"
              className="font-medium text-brand-40 underline-offset-2 hover:underline"
            >
              {t("Go to Home →", "前往首页配置 →")}
            </Link>
          </div>
        )}

        {scanNotice && (
          <div className="mt-4 rounded-2xl bg-amber-50/10 px-4 py-3 text-xs text-amber-50">
            {scanNotice}
          </div>
        )}
        {scanError && (
          <div className="mt-4 break-all rounded-2xl bg-red-50/10 px-4 py-3 text-xs text-red-50">
            {scanError}
          </div>
        )}

        {!scanning && progress == null ? (
          <section className="mt-6 rounded-2xl border border-dashed border-accent-20 bg-accent-5/60 px-6 py-12 text-center">
            <p className="text-sm font-medium text-foreground">
              {t(
                "Ready to scan 8 chains",
                "准备就绪，可扫描全网 8 条链",
              )}
            </p>
            <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-accent-50">
              {t(
                'Click "Start Scan" above to load High-Reward Pools (≥ $1,000) and Low-Vote Active Pools ($100 – $1,000).',
                "点击上方「开始扫描」后，将自动分层展示高奖励池（≥ $1,000）与低票权活跃池（$100 – $1,000）。",
              )}
            </p>
          </section>
        ) : scanning && highPools.length === 0 && midPools.length === 0 ? (
          <section className="mt-6 rounded-2xl border border-dashed border-accent-20 bg-accent-5/60 px-6 py-12 text-center">
            <div className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
              <span className="h-2 w-2 animate-pulse rounded-full bg-brand-40" />
              {t(
                "Scanning 8 chains…",
                "正在扫描全网 8 条链…",
              )}
            </div>
            <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-accent-50">
              {t(
                "Qualifying pools will stream in below as each chain responds.",
                "符合条件的池子将在扫描到结果后实时呈现在下方。",
              )}
            </p>
          </section>
        ) : (
          <section className="mt-6 space-y-8">
            <PoolResultTable
              title={t("High-Reward Pools (≥ $1,000)", "高奖励池（≥ $1,000）")}
              subtitle={t(
                "Past 48h fees + next 48h incentives ≥ $1,000 · Sorted by APR descending",
                "近 48h 实测手续费 + 未来 48h 激励 ≥ $1,000 · 按 APR 从高到低",
              )}
              pools={highPools}
              emptyText={
                scanning
                  ? t("Scanning on-chain gauges…", "正在扫描全网 8 条链的池子…")
                  : t(
                      "No qualifying pools found in the current 48h window.",
                      "当前 48h 窗口内暂无满足条件的池子。",
                    )
              }
              copiedKey={copiedKey}
              onCopy={handleCopyAddress}
            />

            <PoolResultTable
              title={t(
                "Low-Vote Active Pools ($100 – $1,000)",
                "低票权活跃池（$100 – $1,000）",
              )}
              subtitle={t(
                "48h rewards $100 – $1,000 · Sorted by current voting power ascending",
                "48h 奖励 $100–$1,000 · 按当前票权厚度从低到高",
              )}
              pools={midPools}
              emptyText={
                scanning
                  ? t("Scanning on-chain gauges…", "正在扫描全网 8 条链的池子…")
                  : t(
                      "No qualifying pools found in the current 48h window.",
                      "当前 48h 窗口内暂无满足条件的池子。",
                    )
              }
              copiedKey={copiedKey}
              onCopy={handleCopyAddress}
            />
          </section>
        )}

        <footer className="mt-8 border-t border-accent-10 pt-4 text-[11px] leading-relaxed text-accent-50">
          {t(
            "Methodology: Fees reflect actual on-chain accrual over the past 48h; incentives reflect scheduled emissions over the next 48h. Est. / 10k VP is a static estimate based on current voting power and does not account for future dilution.",
            "口径说明：手续费为过去 48h 链上实测，激励为未来 48h 释放计划；10k VP 预估按当前票权静态折算，未计入后续新增投票稀释。",
          )}
        </footer>
      </main>
    </div>
  );
}
