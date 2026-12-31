"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getSnapshot, resetAll } from "../../../lib/store";
import { LEDGER_VERSION, type LedgerFile } from "../../../lib/ledger/engine";
import {
  buildNftAnalytics,
  type AnalyticsInsight,
  type ConcentrationMetrics,
  type MonthlyAllocationRow,
  type MonthlyPerformanceRow,
  type MonthTransition,
  type NftAnalyticsReport,
  type PartialReason,
  type PoolAttributionRow,
} from "../../../lib/analytics";
import { fmtUsdc } from "../../../lib/format";
import { useT } from "../../../lib/i18n";
import { AppHeader } from "../../_components/app-header";
import { VersionWarning } from "../../_components/version-warning";
import { fmtPower6 } from "../../_components/nft-card";

const CHAIN_COLOR: Record<string, string> = {
  base: "#0232ff",
  op: "#ff0000",
  arb: "#203147",
  eth: "#637eea",
  ink: "#7132f5",
  robinhood: "#cdff00",
  arc: "#392d60",
  elysium: "#34869d",
};

const FEE_COLOR = "var(--brand-40)";
const INC_COLOR = "color-mix(in srgb, var(--brand-40) 50%, var(--accent-5))";

function chainColor(chain: string) {
  return CHAIN_COLOR[chain] ?? "#959cbf";
}

function fmtPct(value: number | null | undefined, digits = 2) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(digits)}%`;
}

function fmtApr(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(2)}%`;
}

function fmtPp(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}pp`;
}

function fmtSignedPct(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  const pct = value * 100;
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}%`;
}

function fmtTsUtc(ts: number | null | undefined) {
  if (!ts) return "—";
  const d = new Date(ts * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
}

function fmtAmount(raw: string) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (n === 0) return "0";
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (n >= 0.0001) return n.toLocaleString("en-US", { maximumFractionDigits: 6 });
  return n.toExponential(2);
}

function niceMax(value: number) {
  if (value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  const f = value / base;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nf * base;
}

function reasonLabel(r: PartialReason, t: (en: string, zh: string) => string) {
  switch (r) {
    case "protocol_launch":
      return t("Launch", "上线部分月");
    case "sync_cutoff":
      return t("Sync cutoff", "同步截断");
    case "nft_partial_holding":
      return t("Partial holding", "部分持仓");
  }
}

function shortMonth(m: string) {
  return m.slice(5, 7);
}

// ---------- Inline SVG Charts (Zero external chart libraries) ----------

function PerformanceChart({
  rows,
  mode,
}: {
  rows: MonthlyPerformanceRow[];
  mode: "daily_apr" | "monthly_total";
}) {
  const t = useT();
  const plotH = 156;
  const padT = 18;
  const padB = 30;
  const axisL = 48;
  const axisR = 44;
  const width = 640;
  const height = padT + plotH + padB;
  const slot = (width - axisL - axisR) / rows.length;
  const barW = Math.min(26, slot * 0.52);

  if (mode === "daily_apr") {
    const maxDaily = niceMax(
      Math.max(...rows.map((r) => r.dailyUsdc ?? 0), 0),
    );
    const maxApr = niceMax(
      Math.max(...rows.map((r) => (r.apr != null && r.apr > 0 ? r.apr : 0)), 0),
    );
    const aprPoints = rows
      .map((r, i) => {
        if (r.apr == null || r.status === "pre_launch" || r.status === "inactive") {
          return null;
        }
        const x = axisL + i * slot + slot / 2;
        const y = padT + plotH * (1 - Math.max(0, r.apr) / maxApr);
        return { x, y, month: r.month, apr: r.apr };
      })
      .filter((p): p is NonNullable<typeof p> => p != null);

    return (
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full min-w-[460px]">
          {[0, 0.5, 1].map((tk) => {
            const y = padT + plotH * (1 - tk);
            return (
              <g key={tk}>
                <line
                  x1={axisL}
                  x2={width - axisR}
                  y1={y}
                  y2={y}
                  stroke="var(--accent-10)"
                  strokeDasharray={tk === 0 ? undefined : "3 4"}
                />
                <text x={axisL - 6} y={y + 3} fontSize="9" textAnchor="end" fill="var(--accent-50)">
                  ${(maxDaily * tk).toFixed(maxDaily >= 10 ? 0 : 1)}
                </text>
                <text x={width - axisR + 6} y={y + 3} fontSize="9" textAnchor="start" fill="var(--accent-50)">
                  {(maxApr * tk).toFixed(0)}%
                </text>
              </g>
            );
          })}

          {rows.map((r, i) => {
            const x = axisL + i * slot + (slot - barW) / 2;
            const baseY = padT + plotH;
            const val = r.dailyUsdc ?? 0;
            const h = maxDaily > 0 ? (val / maxDaily) * plotH : 0;
            const isPre = r.status === "pre_launch";
            const isPartial = r.status === "partial";
            return (
              <g key={r.month}>
                {h > 0 && (
                  <rect
                    x={x}
                    y={baseY - h}
                    width={barW}
                    height={h}
                    rx={3}
                    fill={FEE_COLOR}
                    fillOpacity={isPartial ? 0.55 : 0.9}
                    stroke={isPartial ? FEE_COLOR : "none"}
                    strokeDasharray={isPartial ? "3 2" : undefined}
                  >
                    <title>
                      {`${r.month} · ${t("Daily", "日均")}: ${fmtUsdc(val)} · APR: ${fmtApr(r.apr)}`}
                    </title>
                  </rect>
                )}
                <text
                  x={axisL + i * slot + slot / 2}
                  y={baseY + 14}
                  fontSize="9.5"
                  textAnchor="middle"
                  fill={isPre ? "var(--accent-30)" : "var(--accent-50)"}
                >
                  {shortMonth(r.month)}
                </text>
                {isPartial && (
                  <text
                    x={axisL + i * slot + slot / 2}
                    y={baseY + 25}
                    fontSize="8"
                    textAnchor="middle"
                    fill="var(--accent-40)"
                  >
                    P
                  </text>
                )}
              </g>
            );
          })}

          {aprPoints.length > 1 &&
            aprPoints.slice(1).map((p, idx) => {
              const prev = aprPoints[idx]!;
              return (
                <line
                  key={`apr-${p.month}`}
                  x1={prev.x}
                  y1={prev.y}
                  x2={p.x}
                  y2={p.y}
                  stroke="#f59e0b"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              );
            })}
          {aprPoints.map((p) => (
            <circle
              key={`dot-${p.month}`}
              cx={p.x}
              cy={p.y}
              r={3.5}
              fill="#f59e0b"
              stroke="var(--bg)"
              strokeWidth="1.5"
            >
              <title>{`${p.month} APR: ${fmtApr(p.apr)}`}</title>
            </circle>
          ))}
        </svg>
      </div>
    );
  }

  const maxTotal = niceMax(
    Math.max(...rows.map((r) => r.rewards.pricedUsdc), 0),
  );
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full min-w-[460px]">
        {[0, 0.5, 1].map((tk) => {
          const y = padT + plotH * (1 - tk);
          return (
            <g key={tk}>
              <line
                x1={axisL}
                x2={width - axisR}
                y1={y}
                y2={y}
                stroke="var(--accent-10)"
                strokeDasharray={tk === 0 ? undefined : "3 4"}
              />
              <text x={axisL - 6} y={y + 3} fontSize="9" textAnchor="end" fill="var(--accent-50)">
                ${(maxTotal * tk).toFixed(0)}
              </text>
            </g>
          );
        })}
        {rows.map((r, i) => {
          const x = axisL + i * slot + (slot - barW) / 2;
          const baseY = padT + plotH;
          const feeH = maxTotal > 0 ? (r.rewards.pricedFeesUsdc / maxTotal) * plotH : 0;
          const incH = maxTotal > 0 ? (r.rewards.pricedIncentivesUsdc / maxTotal) * plotH : 0;
          const isPre = r.status === "pre_launch";
          const isPartial = r.status === "partial";
          return (
            <g key={r.month}>
              {feeH > 0 && (
                <rect
                  x={x}
                  y={baseY - feeH}
                  width={barW}
                  height={feeH}
                  rx={2}
                  fill={FEE_COLOR}
                  fillOpacity={isPartial ? 0.65 : 1}
                />
              )}
              {incH > 0 && (
                <rect
                  x={x}
                  y={baseY - feeH - incH}
                  width={barW}
                  height={incH}
                  rx={2}
                  fill={INC_COLOR}
                />
              )}
              <text
                x={axisL + i * slot + slot / 2}
                y={baseY + 14}
                fontSize="9.5"
                textAnchor="middle"
                fill={isPre ? "var(--accent-30)" : "var(--accent-50)"}
              >
                {shortMonth(r.month)}
              </text>
              {isPartial && (
                <text
                  x={axisL + i * slot + slot / 2}
                  y={baseY + 25}
                  fontSize="8"
                  textAnchor="middle"
                  fill="var(--accent-40)"
                >
                  P
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function ChainAllocationChart({ rows }: { rows: MonthlyAllocationRow[] }) {
  const active = rows.filter((r) => r.status === "partial" || r.status === "full");
  if (active.length === 0) {
    return null;
  }
  return (
    <div className="space-y-3">
      {active.map((m) => (
        <div key={m.month} className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium tabular-nums">{m.month}</span>
            <span className="text-[11px] text-accent-50">
              {m.chains
                .map((c) => `${c.chain.toUpperCase()} ${fmtPct(c.allocationShare, 1)}`)
                .join(" · ")}
            </span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-accent-10">
            {m.chains.map((c) => {
              const pct = (c.allocationShare ?? 0) * 100;
              if (pct <= 0) return null;
              return (
                <div
                  key={c.chain}
                  style={{ width: `${pct}%`, backgroundColor: chainColor(c.chain) }}
                  title={`${m.month} · ${c.chain.toUpperCase()}: ${pct.toFixed(2)}% (${c.poolCount} pools)`}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function InsightCard({ insight }: { insight: AnalyticsInsight }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const tone =
    insight.severity === "warning"
      ? "border-amber-500/30 bg-amber-500/5"
      : insight.severity === "highlight"
        ? "border-brand-40/30 bg-brand-40/5"
        : "border-accent-15 bg-accent-5";
  const badgeTone =
    insight.severity === "warning"
      ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
      : insight.severity === "highlight"
        ? "bg-brand-40/15 text-brand-40"
        : "bg-accent-10 text-accent-50";

  return (
    <div className={`min-w-0 overflow-hidden rounded-xl border p-4 ${tone}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase ${badgeTone}`}>
            {insight.severity}
          </span>
          <span className="min-w-0 break-words text-xs font-semibold">{insight.title}</span>
        </div>
        <span className="shrink-0 rounded bg-accent-10 px-1.5 py-0.5 font-mono text-[10px] text-accent-50">
          {insight.period}
        </span>
      </div>
      <p className="mt-2 break-words text-xs leading-relaxed text-accent-60 dark:text-accent-50">
        {insight.description}
      </p>
      <div className="mt-2.5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-[11px] font-medium text-accent-50 transition-colors hover:text-foreground"
        >
          {open ? t("Hide evidence ▴", "收起证据 ▴") : t("View evidence ▾", "查看数据依据 ▾")}
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-1.5 overflow-hidden rounded-lg bg-background/70 p-2.5 text-[11px] text-accent-50">
          <div className="break-all">
            <span className="font-medium text-foreground">{t("Source fields: ", "源字段：")}</span>
            <span className="font-mono text-[10px]">
              {insight.evidence.sourceFields.join(", ")}
            </span>
          </div>
          {insight.evidence.refs && insight.evidence.refs.length > 0 && (
            <div className="break-all">
              <span className="font-medium text-foreground">{t("Refs: ", "关联标识：")}</span>
              <span className="font-mono text-[10px]">
                {insight.evidence.refs.join(", ")}
              </span>
            </div>
          )}
          {insight.evidence.caveats && insight.evidence.caveats.length > 0 && (
            <div className="break-words">
              <span className="font-medium text-foreground">{t("Caveats: ", "口径提示：")}</span>
              <span>{insight.evidence.caveats.join(" ")}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TransitionCard({ tr }: { tr: MonthTransition }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-accent-10 bg-background/50 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold tabular-nums">
          {tr.fromMonth} → {tr.toMonth}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
          <span className="rounded-full bg-green-50/10 px-2 py-0.5 text-green-50">
            +{tr.enteredPools.length} {t("Entered", "新增")}
          </span>
          <span className="rounded-full bg-red-50/10 px-2 py-0.5 text-red-50">
            -{tr.exitedPools.length} {t("Exited", "退出")}
          </span>
          <span className="rounded-full bg-accent-10 px-2 py-0.5 text-accent-50">
            {tr.retainedPools.length} {t("Retained", "留存")} ({fmtPct(tr.persistenceRate, 1)})
          </span>
        </div>
      </div>
      {(tr.enteredChains.length > 0 || tr.exitedChains.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-accent-50">
          {tr.enteredChains.length > 0 && (
            <span>
              {t("Chains entered: ", "新增链：")}
              <strong className="uppercase text-foreground">{tr.enteredChains.join(", ")}</strong>
            </span>
          )}
          {tr.exitedChains.length > 0 && (
            <span>
              {t("Chains exited: ", "退出链：")}
              <strong className="uppercase text-foreground">{tr.exitedChains.join(", ")}</strong>
            </span>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="mt-2 text-[11px] text-accent-50 transition-colors hover:text-foreground"
      >
        {open ? t("Hide pool list ▴", "收起池子清单 ▴") : t("Show entered / exited pools ▾", "展开新增 / 退出池子 ▾")}
      </button>
      {open && (
        <div className="mt-2.5 grid gap-3 border-t border-accent-10 pt-2.5 text-[11px] sm:grid-cols-2">
          <div>
            <div className="font-medium text-green-50">
              {t("Entered Pools", "新增池子")} ({tr.enteredPools.length})
            </div>
            <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-accent-50">
              {tr.enteredPools.map((p) => (
                <li key={p.poolUid} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    <span className="mr-1 uppercase text-[9px]">{p.chain}</span>
                    {p.symbol}
                  </span>
                  <span className="shrink-0 tabular-nums">{fmtPct(p.allocationShare, 2)}</span>
                </li>
              ))}
              {tr.enteredPools.length === 0 && <li>—</li>}
            </ul>
          </div>
          <div>
            <div className="font-medium text-red-50">
              {t("Exited Pools", "退出池子")} ({tr.exitedPools.length})
            </div>
            <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-accent-50">
              {tr.exitedPools.map((p) => (
                <li key={p.poolUid} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    <span className="mr-1 uppercase text-[9px]">{p.chain}</span>
                    {p.symbol}
                  </span>
                  <span className="shrink-0 tabular-nums">{fmtPct(p.allocationShare, 2)}</span>
                </li>
              ))}
              {tr.exitedPools.length === 0 && <li>—</li>}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function PoolLifecycleTable({
  pools,
  activeMonthsCount,
}: {
  pools: PoolAttributionRow[];
  activeMonthsCount: number;
}) {
  const t = useT();
  const [chainFilter, setChainFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"rewards" | "alloc" | "months">("rewards");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const chains = useMemo(
    () => [...new Set(pools.map((p) => p.chain))].sort(),
    [pools],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pools
      .filter((p) => chainFilter === "all" || p.chain === chainFilter)
      .filter(
        (p) =>
          !q ||
          p.symbol.toLowerCase().includes(q) ||
          p.gauge.toLowerCase().includes(q) ||
          p.chain.toLowerCase().includes(q),
      )
      .sort((a, b) => {
        if (sortBy === "alloc") {
          return (b.yearAllocationShare ?? 0) - (a.yearAllocationShare ?? 0);
        }
        if (sortBy === "months") {
          return (
            b.activeMonths.length - a.activeMonths.length ||
            b.rewards.pricedUsdc - a.rewards.pricedUsdc
          );
        }
        return b.rewards.pricedUsdc - a.rewards.pricedUsdc;
      });
  }, [pools, chainFilter, query, sortBy]);

  const toggle = (uid: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setChainFilter("all")}
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
              chainFilter === "all"
                ? "bg-brand-40 text-white"
                : "bg-accent-10 text-accent-50 hover:text-foreground"
            }`}
          >
            {t("All", "全部")} ({pools.length})
          </button>
          {chains.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setChainFilter(c)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium uppercase transition-colors ${
                chainFilter === c
                  ? "bg-brand-40 text-white"
                  : "bg-accent-10 text-accent-50 hover:text-foreground"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search symbol or gauge…", "搜索池子或 Gauge…")}
            className="rounded-lg border border-accent-15 bg-background px-2.5 py-1 text-xs outline-none focus:border-brand-40"
          />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "rewards" | "alloc" | "months")}
            className="rounded-lg border border-accent-15 bg-background px-2 py-1 text-xs outline-none"
          >
            <option value="rewards">{t("Sort: Rewards", "按奖励排序")}</option>
            <option value="alloc">{t("Sort: Allocation", "按配置占比排序")}</option>
            <option value="months">{t("Sort: Active Months", "按活跃月数排序")}</option>
          </select>
        </div>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-accent-10 text-[10px] font-medium uppercase tracking-wide text-accent-50">
              <th className="py-2 pr-3">{t("Pool", "池子")}</th>
              <th className="py-2 pr-3">{t("Chain", "链")}</th>
              <th className="py-2 pr-3 text-right">{t("Active Months", "活跃月数")}</th>
              <th className="py-2 pr-3 text-right">{t("Year Alloc", "全年配置占比")}</th>
              <th className="py-2 pr-3 text-right">{t("Priced Rewards", "已估值奖励")}</th>
              <th className="py-2 pr-3 text-right">{t("Reward Share", "收益占比")}</th>
              <th className="py-2 text-right">{t("Gap (Obs.)", "差值(观察)")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => {
              const open = expanded.has(p.poolUid);
              return (
                <Fragment key={p.poolUid}>
                  <tr className="border-b border-accent-10">
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => toggle(p.poolUid)}
                        className="inline-flex items-center gap-1.5 text-left font-medium transition-colors hover:text-brand-40"
                      >
                        <span className="text-[9px] text-accent-50">{open ? "▾" : "▸"}</span>
                        <span>{p.symbol}</span>
                        {p.rewards.hasUnpriced && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] text-amber-600 dark:text-amber-400">
                            {t("Unpriced", "含未定价")}
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="inline-flex items-center gap-1.5 uppercase text-accent-50">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: chainColor(p.chain) }}
                        />
                        {p.chain}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-accent-50">
                      {p.activeMonths.length}/{activeMonthsCount}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {fmtPct(p.yearAllocationShare, 2)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-medium tabular-nums">
                      {fmtUsdc(p.rewards.pricedUsdc)}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {fmtPct(p.rewardShare, 2)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-accent-50">
                      {fmtPp(p.shareGapPp)}
                      {p.shareGapIncomplete ? "*" : ""}
                    </td>
                  </tr>
                  {open && (
                    <tr className="border-b border-accent-10 bg-background/60">
                      <td colSpan={7} className="px-3 py-2.5">
                        <div className="mb-2 font-mono text-[10px] text-accent-50">
                          gauge: {p.gauge}
                        </div>
                        <div className="space-y-1">
                          {p.monthlyBreakdown.map((mb) => (
                            <div
                              key={mb.month}
                              className="flex flex-wrap items-center justify-between gap-3 text-[11px] tabular-nums"
                            >
                              <span className="font-medium">{mb.month}</span>
                              <span className="text-accent-50">
                                {t("Alloc", "配置")}: {fmtPct(mb.allocationShare, 2)} ({fmtPower6(mb.weight)})
                              </span>
                              <span>
                                {t("Fees", "手续费")}: {fmtUsdc(mb.pricedFeesUsdc)} · {t("Inc", "激励")}: {fmtUsdc(mb.pricedIncentivesUsdc)}
                              </span>
                              <span className="text-accent-50">
                                {t("Reward Share", "收益占比")}: {fmtPct(mb.rewardShare, 2)}
                                {mb.unpricedSymbols.length > 0 && (
                                  <span className="ml-1.5 text-amber-600 dark:text-amber-400">
                                    (+{mb.unpricedSymbols.join(", ")} unpriced)
                                  </span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="py-6 text-center text-accent-50">
                  {t("No matching pools", "无匹配池子")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Shared Analytics Report Content ----------

export function AnalyticsReportContent({
  ledger,
  report,
  selectedTokenId,
  onSelectTokenId,
}: {
  ledger: LedgerFile;
  report: NftAnalyticsReport;
  selectedTokenId: string;
  onSelectTokenId?: (tokenId: string) => void;
}) {
  const t = useT();
  const [perfMode, setPerfMode] = useState<"daily_apr" | "monthly_total">("daily_apr");
  const [concPeriod, setConcPeriod] = useState<string>("year");

  const activeMonthKeys = useMemo(() => {
    return report.rewardPerformance.monthly
      .filter((m) => m.status === "partial" || m.status === "full")
      .map((m) => m.month);
  }, [report]);

  const activeConc: ConcentrationMetrics | null = useMemo(() => {
    if (concPeriod === "year") return report.rewardAttribution.concentration.year;
    return report.rewardAttribution.concentration.monthly[concPeriod] ?? null;
  }, [report, concPeriod]);

  return (
    <>
      {/* 1. NFT Overview */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent-5 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-accent-50">sAERO NFT</span>
            {ledger.nfts.map((n) => (
              <button
                key={n.tokenId}
                type="button"
                onClick={() => {
                  onSelectTokenId?.(n.tokenId);
                  setConcPeriod("year");
                }}
                disabled={!onSelectTokenId}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors ${
                  n.tokenId === selectedTokenId
                    ? "bg-brand-40 text-white"
                    : "bg-accent-10 text-accent-50 hover:text-foreground"
                }`}
              >
                #{n.tokenId}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-accent-50">
            <span>
              {t("Sync cutoff: ", "统计截止：")}
              <strong className="font-medium text-foreground">
                {fmtTsUtc(report.source.effectiveSyncTs)}
              </strong>
            </span>
            <span className="rounded-full bg-accent-10 px-2 py-0.5">
              {t("Spot-price USD", "现货价估值")}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 ${
                report.source.coverage.failedChains.length > 0
                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                  : "bg-green-50/10 text-green-50"
              }`}
            >
              {report.source.coverage.okChains}/{report.source.coverage.totalChains}{" "}
              {t("Chains OK", "链正常")}
            </span>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl bg-accent-5 p-4">
            <div className="text-[11px] font-medium uppercase tracking-wide text-accent-50">
              {t("Total Priced Rewards", "已估值总奖励")}
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums text-brand-40">
              {fmtUsdc(report.overview.rewards.pricedUsdc)}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-accent-50">
              <span>
                {t("Fees", "手续费")} {fmtPct(report.overview.rewards.pricedFeeShare, 1)}
              </span>
              {report.overview.rewards.hasUnpriced && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                  +{report.overview.rewards.unpricedTokenCount} {t("unpriced", "未定价")}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-accent-5 p-4">
            <div className="text-[11px] font-medium uppercase tracking-wide text-accent-50">
              {t("Year APR (Weighted)", "年度加权 APR")}
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">
              {fmtApr(report.overview.yearApr)}
            </div>
            <div className="mt-1.5 text-[11px] text-accent-50">
              {report.overview.yearAprUnavailableReason
                ? report.overview.yearAprUnavailableReason
                : `${t("Principal", "本金")}: ${fmtUsdc(report.overview.latestPrincipalUsd)} (${report.overview.latestPrincipalSource})`}
            </div>
          </div>

          <div className="rounded-2xl bg-accent-5 p-4">
            <div className="text-[11px] font-medium uppercase tracking-wide text-accent-50">
              {t("Avg Daily Rewards", "日均已估值奖励")}
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">
              {fmtUsdc(report.overview.avgDailyUsdc)}
            </div>
            <div className="mt-1.5 text-[11px] text-accent-50">
              {t("Over", "累计")} {report.overview.totalActiveDays.toFixed(1)}{" "}
              {t("active days", "活跃天")}
            </div>
          </div>

          <div className="rounded-2xl bg-accent-5 p-4">
            <div className="text-[11px] font-medium uppercase tracking-wide text-accent-50">
              {t("Active Scope", "活跃范围")}
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">
              {report.overview.activeMonthsCount}{" "}
              <span className="text-sm font-normal text-accent-50">
                {t("mo", "月")}
              </span>
            </div>
            <div className="mt-1.5 text-[11px] text-accent-50">
              {report.overview.fullMonthsCount} {t("full", "完整")} ·{" "}
              {report.overview.partialMonthsCount} {t("partial", "部分")} ·{" "}
              {report.overview.uniqueChainsCount} {t("chains", "链")} ·{" "}
              {report.overview.uniquePoolsCount} {t("pools", "池")}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Historical Insights */}
      {report.insights.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">
              {t("Historical Insights", "历史分析结论")}
            </h2>
            <span className="text-[11px] text-accent-50">
              {t("Rule-based · Verifiable evidence", "基于确定性规则 · 全部可溯源")}
            </span>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {report.insights.map((ins) => (
              <InsightCard key={ins.id} insight={ins} />
            ))}
          </div>
        </section>
      )}

      {/* 3. Reward Performance */}
      <section className="rounded-2xl bg-accent-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              {t("Reward Performance", "收益表现")}
            </h2>
            <p className="mt-0.5 text-[11px] text-accent-50">
              {t(
                "Pre-launch months (Jan–Sep 2026) are excluded from comparisons. Partial months are marked (P).",
                "机制上线前月份（2026年1–9月）不参与趋势对比；部分月份标有 (P)。",
              )}
            </p>
          </div>
          <div className="flex rounded-lg bg-accent-10 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setPerfMode("daily_apr")}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                perfMode === "daily_apr"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-accent-50 hover:text-foreground"
              }`}
            >
              {t("Daily & APR", "日均与 APR")}
            </button>
            <button
              type="button"
              onClick={() => setPerfMode("monthly_total")}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                perfMode === "monthly_total"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-accent-50 hover:text-foreground"
              }`}
            >
              {t("Monthly Total", "月度总额")}
            </button>
          </div>
        </div>

        <div className="mt-4">
          <PerformanceChart rows={report.rewardPerformance.monthly} mode={perfMode} />
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-accent-10 text-[10px] font-medium uppercase tracking-wide text-accent-50">
                <th className="py-2 pr-3">{t("Month", "月份")}</th>
                <th className="py-2 pr-3">{t("Status", "状态")}</th>
                <th className="py-2 pr-3 text-right">{t("Obs / Hold", "观测 / 持仓")}</th>
                <th className="py-2 pr-3 text-right">{t("Active Days", "活跃天数")}</th>
                <th className="py-2 pr-3 text-right">{t("Daily USD", "日均奖励")}</th>
                <th className="py-2 pr-3 text-right">{t("Priced USD", "已估值总额")}</th>
                <th className="py-2 pr-3 text-right">{t("Fees / Inc", "手续费 / 激励")}</th>
                <th className="py-2 pr-3 text-right">{t("Monthly APR", "月度 APR")}</th>
                <th className="py-2 text-right">{t("MoM (Daily / APR)", "环比 (日均 / APR)")}</th>
              </tr>
            </thead>
            <tbody>
              {report.rewardPerformance.monthly
                .filter((m) => m.status !== "pre_launch")
                .map((m) => (
                  <tr key={m.month} className="border-b border-accent-10">
                    <td className="py-2.5 pr-3 font-medium tabular-nums">
                      {m.month}
                      {m.coarse && (
                        <span className="ml-1.5 rounded bg-accent-10 px-1 py-0.5 text-[9px] text-accent-50">
                          coarse
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded-full bg-accent-10 px-2 py-0.5 text-[10px] uppercase">
                        {m.status}
                      </span>
                      {m.partialReasons.length > 0 && (
                        <span className="ml-1.5 text-[10px] text-accent-50">
                          {m.partialReasons.map((r) => reasonLabel(r, t)).join(", ")}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-accent-50">
                      {fmtPct(m.observationCoverageRatio, 1)} / {fmtPct(m.holdingCoverageRatio, 1)}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {m.activeDays.toFixed(2)}d
                    </td>
                    <td className="py-2.5 pr-3 text-right font-medium tabular-nums">
                      {fmtUsdc(m.dailyUsdc)}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {fmtUsdc(m.rewards.pricedUsdc)}
                      {m.rewards.hasUnpriced && (
                        <span className="ml-1 text-[10px] text-amber-600 dark:text-amber-400">
                          +{m.rewards.unpricedTokenCount}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-accent-50">
                      {fmtUsdc(m.rewards.pricedFeesUsdc)} / {fmtUsdc(m.rewards.pricedIncentivesUsdc)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-medium tabular-nums">
                      {fmtApr(m.apr)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-accent-50">
                      {m.mom.prevMonth
                        ? `${fmtSignedPct(m.mom.dailyUsdcPct)} / ${fmtPp(m.mom.aprDiffPp)}`
                        : "—"}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Reward Attribution */}
      <section className="grid gap-4 lg:grid-cols-[1.3fr_.7fr]">
        <div className="rounded-2xl bg-accent-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">
              {t("Chain Attribution & Allocation Observation", "链级收益归因与配置观察")}
            </h2>
            <span className="text-[10px] text-accent-50">
              {t(
                "Share gap is historical observation only, not efficiency",
                "占比差值仅作历史观察，非效率或因果结论",
              )}
            </span>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-accent-10 text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  <th className="py-2 pr-3">{t("Chain", "链")}</th>
                  <th className="py-2 pr-3 text-right">{t("Pools", "池数")}</th>
                  <th className="py-2 pr-3 text-right">{t("Priced USD", "已估值奖励")}</th>
                  <th className="py-2 pr-3 text-right">{t("Reward Share", "收益占比")}</th>
                  <th className="py-2 pr-3 text-right">{t("Alloc Share", "配置占比")}</th>
                  <th className="py-2 text-right">{t("Gap (Obs.)", "差值(观察)")}</th>
                </tr>
              </thead>
              <tbody>
                {report.rewardAttribution.byChain.map((c) => (
                  <tr key={c.chain} className="border-b border-accent-10">
                    <td className="py-2.5 pr-3">
                      <span className="inline-flex items-center gap-1.5 font-medium uppercase">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: chainColor(c.chain) }}
                        />
                        {c.chain}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-accent-50">
                      {c.uniquePoolCount}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-medium tabular-nums">
                      {fmtUsdc(c.rewards.pricedUsdc)}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {fmtPct(c.rewardShare, 2)}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {fmtPct(c.yearAllocationShare, 2)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-accent-50">
                      {fmtPp(c.shareGapPp)}
                      {c.shareGapIncomplete ? "*" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl bg-accent-5 p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {t("Reward Concentration", "池子收益集中度")}
              </h3>
              <select
                value={concPeriod}
                onChange={(e) => setConcPeriod(e.target.value)}
                className="rounded-lg border border-accent-15 bg-background px-2 py-1 text-[11px] outline-none"
              >
                <option value="year">{t("Full Year", "全年")}</option>
                {activeMonthKeys.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            {activeConc && activeConc.pricedPoolCount > 0 ? (
              <div className="mt-3 space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-background/60 p-2.5">
                    <div className="text-[10px] text-accent-50">Top 1</div>
                    <div className="mt-0.5 text-sm font-semibold tabular-nums">
                      {fmtPct(activeConc.top1Share, 1)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-background/60 p-2.5">
                    <div className="text-[10px] text-accent-50">Top 3</div>
                    <div className="mt-0.5 text-sm font-semibold tabular-nums">
                      {fmtPct(activeConc.top3Share, 1)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-background/60 p-2.5">
                    <div className="text-[10px] text-accent-50">Top 5</div>
                    <div className="mt-0.5 text-sm font-semibold tabular-nums">
                      {fmtPct(activeConc.top5Share, 1)}
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  {activeConc.topPools.map((p) => (
                    <div key={p.poolUid} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        <span className="mr-1 uppercase text-[9px] text-accent-50">
                          {p.chain}
                        </span>
                        {p.symbol}
                      </span>
                      <span className="shrink-0 tabular-nums text-accent-50">
                        {fmtUsdc(p.pricedUsdc)} ({fmtPct(p.rewardShare, 1)})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-accent-50">
                {t("No priced pool rewards", "暂无已估值池子奖励")}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-accent-5 p-5">
            <h3 className="text-sm font-semibold">
              {t("Unpriced & Top Tokens", "未估值与主要奖励代币")}
            </h3>
            {report.overview.unpricedTokens.length > 0 && (
              <div className="mt-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
                <div className="font-medium text-amber-600 dark:text-amber-400">
                  {t("Unpriced Rewards (Excluded from USD)", "未估值奖励（不计入美元总额）")}
                </div>
                <div className="mt-1.5 space-y-1">
                  {report.overview.unpricedTokens.map((u) => (
                    <div key={u.tokenKey} className="flex items-center justify-between gap-2 text-[11px]">
                      <span>
                        <strong className="uppercase">{u.chain}</strong> · {u.symbol}{" "}
                        <span className="text-accent-50">({u.months.join(", ")})</span>
                      </span>
                      <span className="font-mono tabular-nums">{fmtAmount(u.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="mt-3 space-y-1.5 text-[11px]">
              {report.rewardAttribution.byToken
                .filter((tk) => !tk.isUnpriced)
                .slice(0, 6)
                .map((tk) => (
                  <div key={tk.tokenKey} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      <span className="mr-1 uppercase text-[9px] text-accent-50">
                        {tk.chain}
                      </span>
                      <span className="font-medium">{tk.symbol}</span>{" "}
                      <span className="tabular-nums text-accent-50">
                        {fmtAmount(tk.amount)}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {fmtUsdc(tk.usdc)} ({fmtPct(tk.rewardShare, 1)})
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </section>

      {/* 5. Allocation History */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl bg-accent-5 p-5">
          <h2 className="text-base font-semibold">
            {t("Chain Allocation Migration", "多链配置迁移")}
          </h2>
          <p className="mt-0.5 text-[11px] text-accent-50">
            {t(
              "Voting power distribution across active months (assigned power only).",
              "各活跃月的已分配投票权链分布。",
            )}
          </p>
          <div className="mt-4">
            <ChainAllocationChart rows={report.allocationHistory.monthly} />
          </div>

          <div className="mt-5 border-t border-accent-10 pt-4">
            <h3 className="text-xs font-semibold">
              {t("Power Utilization", "投票权利用率")}
            </h3>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-accent-10 text-[10px] font-medium uppercase tracking-wide text-accent-50">
                    <th className="py-1.5 pr-2">{t("Month", "月份")}</th>
                    <th className="py-1.5 pr-2 text-right">{t("Assigned Avg", "平均已分配")}</th>
                    <th className="py-1.5 pr-2 text-right">{t("Idle Power", "闲置票权")}</th>
                    <th className="py-1.5 text-right">{t("Utilization", "利用率")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.allocationHistory.monthly
                    .filter((m) => m.status === "partial" || m.status === "full")
                    .map((m) => (
                      <tr key={m.month} className="border-b border-accent-10">
                        <td className="py-2 pr-2 font-medium tabular-nums">{m.month}</td>
                        <td className="py-2 pr-2 text-right tabular-nums">
                          {fmtPower6(m.assignedAvg)}
                        </td>
                        <td className="py-2 pr-2 text-right tabular-nums text-accent-50">
                          {fmtPower6(m.idlePower)}
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          {m.utilizationRate != null
                            ? fmtPct(m.utilizationRate, 2)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-accent-5 p-5">
          <h2 className="text-base font-semibold">
            {t("Monthly Pool Entry / Exit", "月度池子进出记录")}
          </h2>
          <p className="mt-0.5 text-[11px] text-accent-50">
            {t(
              "Monthly snapshot set differences (chain:gauge). Intra-month timestamps are unknown.",
              "基于月度快照集合差（chain:gauge），不包含月内精确操作时间。",
            )}
          </p>
          <div className="mt-4 space-y-3">
            {report.allocationHistory.transitions.length > 0 ? (
              report.allocationHistory.transitions.map((tr) => (
                <TransitionCard key={`${tr.fromMonth}-${tr.toMonth}`} tr={tr} />
              ))
            ) : (
              <div className="py-8 text-center text-xs text-accent-50">
                {t("At least 2 active months required", "至少需要 2 个活跃月方可对比进出")}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 6. Pool Analysis */}
      <section className="rounded-2xl bg-accent-5 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">
              {t("Pool Lifecycle Analysis", "单池跨月生命周期分析")}
            </h2>
            <p className="mt-0.5 text-[11px] text-accent-50">
              {t(
                "Keyed by chain + gauge. Click any pool row to inspect monthly weights and rewards.",
                "以 chain + gauge 为唯一键；点击任意池子展开月度权重与收益轨迹。",
              )}
            </p>
          </div>
        </div>
        <PoolLifecycleTable
          pools={report.rewardAttribution.byPool}
          activeMonthsCount={report.overview.activeMonthsCount}
        />
      </section>
    </>
  );
}

// ---------- Main Analytics View ----------

export function AnalyticsView({
  year,
  initialTokenId,
}: {
  year: string;
  initialTokenId?: string;
}) {
  const t = useT();
  const [ledger, setLedger] = useState<LedgerFile | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [versionMismatch, setVersionMismatch] = useState(false);
  const [selectedTokenId, setSelectedTokenId] = useState(initialTokenId ?? "");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const snapshot = await getSnapshot(Number(year));
        if (cancelled) return;
        const data = (snapshot?.data as LedgerFile | undefined) ?? null;
        if (data && data.version !== LEDGER_VERSION) {
          setVersionMismatch(true);
          setLoaded(true);
          return;
        }
        if (!data) {
          setLoaded(true);
          return;
        }
        setLedger(data);
        const match =
          initialTokenId &&
          data.nfts.some((n) => n.tokenId === initialTokenId);
        setSelectedTokenId(match ? initialTokenId! : (data.nfts[0]?.tokenId ?? ""));
        setLoaded(true);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setLoaded(true);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [year, initialTokenId]);

  const report: NftAnalyticsReport | null = useMemo(() => {
    if (!ledger || !selectedTokenId) return null;
    try {
      return buildNftAnalytics(ledger, selectedTokenId);
    } catch {
      return null;
    }
  }, [ledger, selectedTokenId]);

  async function handleResetLocalData() {
    const ok = window.confirm(
      t(
        "Delete all local ledger data? You will need to sync again.",
        "删除所有本地账本数据？之后需要重新同步。",
      ),
    );
    if (!ok) return;
    await resetAll();
    window.location.assign("/");
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      {versionMismatch && (
        <VersionWarning onReset={() => void handleResetLocalData()} />
      )}
      <AppHeader
        subtitle={`${t("NFT Historical Analytics", "sAERO NFT 历史分析")} · ${ledger?.year ?? year}`}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-4 pb-16 pt-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent-5 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              className="rounded-lg bg-accent-10 px-2.5 py-1 text-xs font-medium text-accent-50 transition-colors hover:text-foreground"
            >
              {t("← All Years", "← 年份列表")}
            </Link>
            <span className="text-sm font-semibold tabular-nums">
              {ledger?.year ?? year}
            </span>
          </div>
          <div className="flex items-center gap-1 rounded-full bg-accent-10 p-0.5 text-xs">
            <Link
              href={`/ledger/${year}`}
              className="rounded-full px-3 py-1 font-medium text-accent-50 transition-colors hover:text-foreground"
            >
              {t("Ledger", "账本")}
            </Link>
            <span className="rounded-full bg-background px-3 py-1 font-medium text-foreground shadow-sm">
              {t("Analytics", "历史分析")}
            </span>
          </div>
        </div>
        {error && (
          <div className="rounded-xl bg-red-50/10 px-4 py-3 text-sm text-red-50">
            {t("Failed to load: ", "加载失败：")}
            {error}
          </div>
        )}

        {!loaded && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
          </div>
        )}

        {loaded && !error && !ledger && !versionMismatch && (
          <div className="rounded-2xl border border-dashed border-accent-20 py-16 text-center">
            <p className="text-sm text-accent-50">
              {t(
                `No snapshot found for ${year}. Sync this year on the home page first.`,
                `未找到 ${year} 年的快照。请先在首页同步该年份。`,
              )}
            </p>
            <Link
              href="/"
              className="mt-4 inline-flex items-center rounded-xl bg-brand-40 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-50"
            >
              {t("Back to home", "返回首页")}
            </Link>
          </div>
        )}

        {ledger && report && (
          <AnalyticsReportContent
            ledger={ledger}
            report={report}
            selectedTokenId={selectedTokenId}
            onSelectTokenId={setSelectedTokenId}
          />
        )}
      </main>
    </div>
  );
}
