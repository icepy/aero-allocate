"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { getAddress, getSnapshot } from "../../../lib/store";
import { fmtUsdc, type TokenAmount } from "../../../lib/format";
import { SupportModal } from "../../support-modal";

type Pool = {
  chain: string;
  chainId: number;
  gauge: string;
  pool: string;
  symbol: string;
  poolCollectedFees: TokenAmount[];
  poolCollectedIncentives: TokenAmount[];
  yourFees: TokenAmount[];
  yourIncentives: TokenAmount[];
};

type MonthData = {
  coarse: boolean;
  idlePower: string;
  assignedAvg: string;
  pools: Pool[];
  totals: TokenAmount[];
  totalUsdc: number;
};

type NftData = {
  tokenId: string;
  held: boolean | null;
  claimed: boolean;
  verified: boolean;
  suspect: boolean;
  contractTotalUnclaimed: { token: string; symbol: string; amount: string; chain?: string }[];
  yearTotals: TokenAmount[];
  months: Record<string, MonthData>;
};

type Ledger = {
  address: string;
  year: number;
  generatedAt: string;
  nfts: NftData[];
  yearTotalUsdc: number;
};

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const CHAIN_COLOR: Record<string, string> = {
  base: "#154afa",
  op: "#ff1100",
  arb: "#0ea5e9",
  eth: "#8c9fff",
  ink: "#e879f9",
  robinhood: "#00a075",
  arc: "#f67c00",
  elysium: "#fb923c",
};

const FEE_COLOR = "var(--brand-40)";
const INC_LIGHT_COLOR = "color-mix(in srgb, var(--brand-40) 55%, var(--accent-5))";

const usdOf = (items: TokenAmount[]) =>
  items.reduce((sum, item) => sum + (item.usdc ?? 0), 0);

function fmtAxis(value: number) {
  if (value === 0) return "$0";
  if (value >= 1000) return `$${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k`;
  if (value >= 10) return `$${value.toFixed(0)}`;
  if (value >= 1) return `$${value.toFixed(1)}`;
  if (value >= 0.01) return `$${value.toFixed(2)}`;
  return `$${value.toPrecision(2)}`;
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

function powerNum(raw: string | undefined) {
  try {
    return Number(BigInt(raw || "0")) / 1e18;
  } catch {
    return 0;
  }
}

function truncate6(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.trunc(value * 1e6) / 1e6;
}

function fmtPower6(raw: string | undefined) {
  return truncate6(powerNum(raw)).toLocaleString("en-US", {
    maximumFractionDigits: 6,
  });
}

function fmtNum6(value: number) {
  return truncate6(value).toLocaleString("en-US", {
    maximumFractionDigits: 6,
  });
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
}

function shortAddress(addr: string) {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function niceMax(value: number) {
  if (value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  const f = value / base;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nf * base;
}

function poolKey(pool: Pool, index: number) {
  return `${pool.chain}:${pool.gauge}:${pool.pool}:${index}`;
}

function chainColor(chain: string) {
  return CHAIN_COLOR[chain] ?? "#959cbf";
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

function AeroMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 1080 1080" fill="none" className={className} aria-hidden="true">
      <path
        d="M427.018 400.009C558.043 268.984 717.368 215.875 782.88 281.388C789.491 287.998 794.893 295.564 799.129 303.96C724.323 266.209 583.643 321.026 465.839 438.83C348.035 556.634 293.217 697.315 330.968 772.121C322.573 767.884 315.007 762.482 308.397 755.871C242.884 690.359 295.993 531.034 427.018 400.009Z"
        fill="#8C9FFF"
      />
      <path
        d="M378.352 786.818C416.196 791.302 461.493 782.914 509.5 763.137C509.489 763.135 509.478 763.132 509.468 763.129C554.536 744.58 601.998 715.986 647.93 678.571C647.949 678.556 647.967 678.54 647.985 678.525C649.927 676.943 651.866 675.345 653.803 673.731C668.939 661.116 683.889 647.543 698.512 633.058C699.32 632.257 700.128 631.456 700.933 630.65C735.322 596.261 764.68 559.976 788.413 523.669C787.119 575.005 760.324 634.838 711.763 684.599L711.77 684.633C710.581 685.822 709.388 687.003 708.194 688.179C708.114 688.257 708.035 688.335 707.955 688.414C706.779 689.57 705.602 690.719 704.421 691.862C704.364 691.918 704.306 691.974 704.248 692.03C595.721 797.02 467.119 846.419 387.599 819.367L378.352 786.818Z"
        fill="#8C9FFF"
      />
      <path
        d="M353.682 326.682C484.707 195.657 644.032 142.548 709.544 208.061C716.155 214.671 721.557 222.237 725.794 230.633C650.987 192.881 510.307 247.699 392.503 365.503C274.699 483.307 219.881 623.988 257.632 698.794C249.237 694.557 241.671 689.155 235.061 682.544C169.548 617.032 222.657 457.707 353.682 326.682Z"
        fill="#154AFA"
      />
      <path
        d="M386.219 706.514C402.383 702.428 419.102 696.839 436.164 689.81C436.153 689.807 436.143 689.805 436.132 689.802C481.2 671.252 528.662 642.659 574.594 605.244C574.613 605.229 574.631 605.213 574.649 605.198C576.591 603.616 578.531 602.018 580.467 600.404C595.603 587.789 610.553 574.216 625.176 559.73C625.984 558.93 626.792 558.128 627.598 557.323C661.986 522.934 691.344 486.649 715.077 450.342C713.783 501.677 686.988 561.511 638.427 611.272L638.434 611.305C637.245 612.494 636.052 613.676 634.858 614.852C634.779 614.93 634.699 615.008 634.619 615.087C633.444 616.242 632.266 617.392 631.085 618.535C631.028 618.591 630.97 618.647 630.912 618.703C548.837 698.103 455.281 745.708 380.155 752.497L386.219 706.514Z"
        fill="#154AFA"
      />
      <path
        d="M498.536 473.336C629.561 342.311 788.886 289.202 854.398 354.715C861.009 361.326 866.411 368.892 870.648 377.287C795.842 339.536 655.161 394.353 537.357 512.157C419.553 629.961 364.735 770.642 402.487 845.448C394.091 841.212 386.525 835.809 379.915 829.199C314.402 763.686 367.511 604.361 498.536 473.336Z"
        fill="#FF1100"
      />
      <path
        d="M402.489 845.45C446.273 869.965 510.742 865.418 581.02 836.466C581.01 836.464 580.999 836.461 580.988 836.459C626.057 817.909 673.518 789.315 719.451 751.9C719.469 751.885 719.487 751.869 719.506 751.854C721.448 750.272 723.387 748.674 725.323 747.061C740.46 734.445 755.41 720.872 770.032 706.387C770.84 705.587 771.648 704.785 772.454 703.979C806.842 669.591 836.201 633.305 859.934 596.998C858.64 648.334 831.845 708.167 783.283 757.929L783.29 757.962C782.101 759.151 780.909 760.333 779.715 761.508C779.635 761.586 779.555 761.665 779.475 761.743C778.3 762.899 777.122 764.049 775.942 765.191C775.884 765.247 775.826 765.303 775.769 765.359C646.046 890.854 487.64 936.924 418.66 867.944C412.087 861.371 407.004 853.545 402.489 845.45Z"
        fill="#FF1100"
      />
    </svg>
  );
}

function Badge({
  tone,
  children,
}: {
  tone: "muted" | "ok" | "bad";
  children: ReactNode;
}) {
  const cls = {
    muted: "bg-accent-10 text-accent-50",
    ok: "bg-green-50/10 text-green-50",
    bad: "bg-red-50/10 text-red-50",
  }[tone];
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${cls}`}
    >
      {children}
    </span>
  );
}

function Sparkline({
  values,
  color = "var(--brand-40)",
}: {
  values: number[];
  color?: string;
}) {
  if (values.length < 2) {
    return <div className="h-11" />;
  }
  const w = 200;
  const h = 44;
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - 4 - ((v - min) / span) * (h - 8);
    return [x, y] as const;
  });
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `0,${h} ${line} ${w},${h}`;
  const id = `spark-${color.replace(/[^a-z0-9]/gi, "")}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-11 w-full">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${id})`} />
      <polyline
        points={line}
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.6" fill={color} />
    </svg>
  );
}

function Donut({
  segments,
}: {
  segments: { chain: string; value: number }[];
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = 54;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
        <circle cx="70" cy="70" r={r} fill="none" stroke="var(--accent-10)" strokeWidth="14" />
        {total > 0 &&
          segments.map((seg) => {
            const len = (seg.value / total) * c;
            const dash = `${len} ${c - len}`;
            const dashOffset = -offset;
            offset += len;
            return (
              <circle
                key={seg.chain}
                cx="70"
                cy="70"
                r={r}
                fill="none"
                stroke={chainColor(seg.chain)}
                strokeWidth="14"
                strokeDasharray={dash}
                strokeDashoffset={dashOffset}
              />
            );
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
          Total
        </div>
        <div className="text-lg font-semibold tabular-nums">{fmtUsdc(total)}</div>
      </div>
    </div>
  );
}

type MonthSeries = {
  key: string;
  label: string;
  fees: number;
  inc: number;
  chains: { chain: string; fees: number; inc: number }[];
};

function StackedBars({
  months,
  selectedKey,
  onSelect,
}: {
  months: MonthSeries[];
  selectedKey: string;
  onSelect: (key: string) => void;
}) {
  const [tip, setTip] = useState<{ x: number; y: number; i: number } | null>(null);
  const max = Math.max(...months.map((m) => m.fees + m.inc), 0);
  const top = niceMax(max);
  const plotH = 150;
  const padT = 8;
  const padB = 26;
  const height = padT + plotH + padB;
  const width = 560;
  const slot = width / months.length;
  const barW = Math.min(26, slot * 0.5);
  const ticks = [0, 0.5, 1];

  return (
    <div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full min-w-[420px]">
          {ticks.map((t) => {
            const y = padT + plotH * (1 - t);
            return (
              <g key={t}>
                <line
                  x1="0"
                  x2={width}
                  y1={y}
                  y2={y}
                  stroke="var(--accent-10)"
                  strokeDasharray={t === 0 ? undefined : "3 4"}
                />
                <text x="2" y={y - 4} fontSize="9" fill="var(--accent-50)">
                  {fmtAxis(top * t)}
                </text>
              </g>
            );
          })}
          {months.map((m, i) => {
            const x = i * slot + (slot - barW) / 2;
            const baseY = padT + plotH;
            const active = m.key === selectedKey;
            let cursor = baseY;
            const segments: ReactNode[] = [];
            const feeH = top > 0 ? (m.fees / top) * plotH : 0;
            const incH = top > 0 ? (m.inc / top) * plotH : 0;
            if (feeH > 0) {
              cursor -= feeH;
              segments.push(
                <rect
                  key="fees"
                  x={x}
                  y={cursor}
                  width={barW}
                  height={feeH}
                  fill={FEE_COLOR}
                  rx={2}
                  className="grow-bar"
                  style={{ animationDelay: `${i * 40}ms` }}
                />,
              );
            }
            if (incH > 0) {
              cursor -= incH;
              segments.push(
                <rect
                  key="incentives"
                  x={x}
                  y={cursor}
                  width={barW}
                  height={incH}
                  fill={INC_LIGHT_COLOR}
                  rx={2}
                  className="grow-bar"
                  style={{ animationDelay: `${i * 40}ms` }}
                />,
              );
            }
            return (
              <g
                key={m.key}
                className="cursor-pointer"
                onClick={() => onSelect(m.key)}
                onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, i })}
                onMouseLeave={() => setTip(null)}
              >
                <rect
                  x={i * slot}
                  y={padT}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                />
                {segments}
                <text
                  x={i * slot + slot / 2}
                  y={baseY + 16}
                  fontSize="10"
                  textAnchor="middle"
                  fill={active ? "var(--fg)" : "var(--accent-50)"}
                  fontWeight={active ? 600 : 400}
                >
                  {m.label}
                </text>
                {active && (
                  <rect
                    x={i * slot + slot / 2 - 8}
                    y={baseY + 21}
                    width={16}
                    height={2}
                    rx={1}
                    fill="var(--brand-40)"
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>
      {tip &&
        typeof document !== "undefined" &&
        createPortal(
          (() => {
            const m = months[tip.i];
            if (!m) return null;
            const total = m.fees + m.inc;
            const tipW = 208;
            const tipH = 120;
            const left = Math.max(
              8,
              Math.min(tip.x + 14, window.innerWidth - tipW - 8),
            );
            const topPos = Math.max(
              8,
              Math.min(tip.y + 14, window.innerHeight - tipH - 8),
            );
            return (
              <div
                className="pointer-events-none fixed z-50 w-52 rounded-xl border border-accent-20 bg-background px-3 py-2 shadow-lg"
                style={{ left, top: topPos }}
              >
                <div className="text-xs font-medium">{m.label}</div>
                <div className="mt-1.5 space-y-1 text-[11px] text-accent-50">
                  <div className="flex items-center justify-between gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: FEE_COLOR }}
                      />
                      Fees
                    </span>
                    <span className="tabular-nums text-foreground">
                      {fmtUsdc(m.fees)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: INC_LIGHT_COLOR }}
                      />
                      Incentives
                    </span>
                    <span className="tabular-nums text-foreground">
                      {fmtUsdc(m.inc)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-accent-10 pt-1 font-semibold text-foreground">
                    <span>Total</span>
                    <span className="tabular-nums">{fmtUsdc(total)}</span>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body,
        )}
    </div>
  );
}

function PoolBars({ pools }: { pools: Pool[] }) {
  const rows = pools
    .map((p, index) => ({
      key: poolKey(p, index),
      symbol: p.symbol,
      chain: p.chain,
      fees: usdOf(p.yourFees),
      inc: usdOf(p.yourIncentives),
    }))
    .map((r) => ({ ...r, total: r.fees + r.inc }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);
  const max = Math.max(...rows.map((r) => r.total), 0);

  if (!rows.length) {
    return <div className="py-8 text-center text-xs text-accent-50">No pool data</div>;
  }

  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.key}>
          <div className="flex items-center justify-between gap-3 text-[11px]">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: chainColor(r.chain) }}
              />
              <span className="truncate font-medium">{r.symbol}</span>
            </span>
            <span className="shrink-0 tabular-nums text-accent-50">{fmtUsdc(r.total)}</span>
          </div>
          <div className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-accent-10">
            <div
              className="h-full bg-brand-40 transition-all duration-500"
              style={{ width: `${max > 0 ? (r.total / max) * 100 : 0}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function TokenLine({ items }: { items: TokenAmount[] }) {
  if (!items.length) return null;
  return (
    <div className="mt-0.5 text-[10px] text-accent-50">
      {items.map((item) => `${item.symbol} ${fmtAmount(item.amount)}`).join(" · ")}
    </div>
  );
}

function TokenTotals({ totals }: { totals: TokenAmount[] }) {
  const sorted = [...totals].sort((a, b) => (b.usdc ?? 0) - (a.usdc ?? 0));
  const shown = sorted.slice(0, 8);
  const rest = sorted.length - shown.length;
  if (!sorted.length) {
    return <div className="text-xs text-accent-50">No token data</div>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map((t, i) => (
        <span
          key={`${t.token}:${i}`}
          className="inline-flex items-center gap-1.5 rounded-full bg-accent-5 px-2.5 py-1 text-[11px]"
        >
          <span className="font-medium">{t.symbol}</span>
          <span className="tabular-nums text-accent-50">{fmtAmount(t.amount)}</span>
          {t.usdc != null && (
            <span className="tabular-nums text-accent-40">{fmtUsdc(t.usdc)}</span>
          )}
        </span>
      ))}
      {rest > 0 && (
        <span className="inline-flex items-center rounded-full bg-accent-5 px-2.5 py-1 text-[11px] text-accent-50">
          +{rest}
        </span>
      )}
    </div>
  );
}

function mergeYearTotals(items: TokenAmount[]) {
  const map = new Map<
    string,
    { symbol: string; amount: number; usdc: number; chains: string[] }
  >();
  for (const item of items) {
    const cur = map.get(item.symbol) ?? {
      symbol: item.symbol,
      amount: 0,
      usdc: 0,
      chains: [],
    };
    cur.amount += Number(item.amount) || 0;
    cur.usdc += item.usdc ?? 0;
    if (item.chain && !cur.chains.includes(item.chain)) cur.chains.push(item.chain);
    map.set(item.symbol, cur);
  }
  return [...map.values()].sort((a, b) => b.usdc - a.usdc);
}

function YearTotals({ items }: { items: TokenAmount[] }) {
  const rows = mergeYearTotals(items);
  if (!rows.length) {
    return <div className="text-xs text-accent-50">No token data</div>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-accent-10 text-[10px] font-medium uppercase tracking-wide text-accent-50">
            <th className="py-2 pr-3 font-medium">Token</th>
            <th className="py-2 pr-3 font-medium">Chain</th>
            <th className="py-2 pr-3 text-right font-medium">Amount</th>
            <th className="py-2 text-right font-medium">USD</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.symbol} className="border-b border-accent-10">
              <td className="py-2 pr-3 font-medium">{row.symbol}</td>
              <td className="py-2 pr-3">
                <div className="flex flex-wrap gap-1">
                  {row.chains.length ? (
                    row.chains.map((chain) => (
                      <span
                        key={chain}
                        className="inline-flex items-center gap-1 rounded-full bg-accent-10 px-2 py-0.5 text-[10px] text-accent-50"
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: chainColor(chain) }}
                        />
                        {chain}
                      </span>
                    ))
                  ) : (
                    <span className="text-accent-50">—</span>
                  )}
                </div>
              </td>
              <td className="py-2 pr-3 text-right tabular-nums">
                {fmtAmount(String(row.amount))}
              </td>
              <td className="py-2 text-right tabular-nums text-accent-50">
                {fmtUsdc(row.usdc)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PoolTable({ pools }: { pools: Pool[] }) {
  const rows = pools
    .map((p, index) => {
      const fees = usdOf(p.yourFees);
      const inc = usdOf(p.yourIncentives);
      return { key: poolKey(p, index), pool: p, fees, inc, total: fees + inc };
    })
    .sort((a, b) => b.total - a.total);
  const grand = rows.reduce((s, r) => s + r.total, 0);

  if (!rows.length) {
    return <div className="py-6 text-center text-xs text-accent-50">No pool data</div>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-accent-10 text-[10px] font-medium uppercase tracking-wide text-accent-50">
            <th className="py-2 pr-3 font-medium">Pool</th>
            <th className="py-2 pr-3 font-medium">Fees</th>
            <th className="py-2 pr-3 font-medium">Incentives</th>
            <th className="py-2 pr-3 text-right font-medium">Total</th>
            <th className="py-2 text-right font-medium">Share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, pool, fees, inc, total }) => (
            <tr key={key} className="border-b border-accent-10 align-top">
              <td className="py-2.5 pr-3">
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: chainColor(pool.chain) }}
                  />
                  <span className="font-medium">{pool.symbol}</span>
                </div>
                <div className="mt-0.5 text-[10px] text-accent-50">{pool.chain}</div>
              </td>
              <td className="py-2.5 pr-3">
                <div className="tabular-nums">{fmtUsdc(fees)}</div>
                <TokenLine items={pool.yourFees} />
              </td>
              <td className="py-2.5 pr-3">
                <div className="tabular-nums">{fmtUsdc(inc)}</div>
                <TokenLine items={pool.yourIncentives} />
              </td>
              <td className="py-2.5 pr-3 text-right font-medium tabular-nums">
                {fmtUsdc(total)}
              </td>
              <td className="py-2.5 text-right tabular-nums text-accent-50">
                {grand > 0 ? `${((total / grand) * 100).toFixed(1)}%` : "0%"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NftCard({
  nft,
  month,
  active,
  onSelect,
}: {
  nft: NftData;
  month: MonthData;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full rounded-2xl p-4 text-left transition-colors ${
        active ? "bg-brand-5 ring-1 ring-brand-40" : "bg-accent-5 hover:bg-accent-10"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">#{nft.tokenId}</span>
        <div className="flex flex-wrap items-center justify-end gap-1">
          {nft.held === true && <Badge tone="muted">Held</Badge>}
          {nft.claimed ? (
            <Badge tone="muted">Claimed</Badge>
          ) : (
            <Badge tone="muted">Unclaimed</Badge>
          )}
          {nft.verified ? (
            <Badge tone="ok">Verified</Badge>
          ) : (
            <Badge tone="muted">Unverified</Badge>
          )}
          {nft.suspect && <Badge tone="bad">SUSPECT</Badge>}
        </div>
      </div>
      <div className="mt-3 text-xl font-semibold tabular-nums">
        {fmtUsdc(month.totalUsdc)}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-accent-50">
        <span>{month.pools.length} pools</span>
        <span>
          Idle{" "}
          <span className={month.coarse ? "text-accent-40" : "text-foreground"}>
            {fmtPower6(month.idlePower)}
          </span>
        </span>
        <span>
          Assigned{" "}
          <span className={month.coarse ? "text-accent-40" : "text-foreground"}>
            {fmtPower6(month.assignedAvg)}
          </span>
        </span>
      </div>
    </button>
  );
}

export function LedgerView({ year }: { year: string }) {
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [monthKey, setMonthKey] = useState("");
  const [nftId, setNftId] = useState("");
  const [supportOpen, setSupportOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const current = await getAddress();
        if (cancelled) return;
        setAddress(current);
        if (!current) {
          setLoaded(true);
          return;
        }
        const snapshot = await getSnapshot(Number(year));
        if (cancelled) return;
        if (!snapshot?.data) {
          setLoaded(true);
          return;
        }
        const data = snapshot.data as Ledger;
        setLedger(data);
        const keys = new Set<string>();
        for (const nft of data.nfts) {
          for (const key of Object.keys(nft.months)) keys.add(key);
        }
        const sorted = [...keys].sort();
        setMonthKey(sorted[sorted.length - 1] ?? `${data.year}-12`);
        setNftId(data.nfts[0]?.tokenId ?? "");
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
  }, [year]);

  const months = useMemo(() => {
    const y = ledger?.year ?? Number(year);
    return Array.from({ length: 12 }, (_, i) => {
      const key = `${y}-${String(i + 1).padStart(2, "0")}`;
      return { key, label: MONTH_LABELS[i] };
    });
  }, [ledger?.year, year]);

  const monthNfts = useMemo(() => {
    if (!ledger) return [];
    return ledger.nfts
      .map((nft) => ({ nft, month: nft.months[monthKey] }))
      .filter(
        (item): item is { nft: NftData; month: MonthData } => Boolean(item.month),
      );
  }, [ledger, monthKey]);

  const monthTotal = monthNfts.reduce((s, x) => s + x.month.totalUsdc, 0);
  const monthPools = monthNfts.reduce((s, x) => s + x.month.pools.length, 0);
  const monthIdle = monthNfts.reduce((s, x) => s + powerNum(x.month.idlePower), 0);
  const selected = monthNfts.find((x) => x.nft.tokenId === nftId) ?? monthNfts[0];

  const monthSeries = useMemo(() => {
    if (!ledger) return [];
    return months.map((m) => {
      let fees = 0;
      let inc = 0;
      const chainMap = new Map<string, { chain: string; fees: number; inc: number }>();
      for (const nft of ledger.nfts) {
        const rec = nft.months[m.key];
        if (!rec) continue;
        for (const p of rec.pools) {
          const f = usdOf(p.yourFees);
          const i = usdOf(p.yourIncentives);
          fees += f;
          inc += i;
          const cur = chainMap.get(p.chain) ?? { chain: p.chain, fees: 0, inc: 0 };
          cur.fees += f;
          cur.inc += i;
          chainMap.set(p.chain, cur);
        }
      }
      const chains = [...chainMap.values()]
        .filter((c) => c.fees + c.inc > 0)
        .sort((a, b) => b.fees + b.inc - (a.fees + a.inc));
      return { key: m.key, label: m.label, fees, inc, chains };
    });
  }, [ledger, months]);

  const selectedChains = useMemo(() => {
    if (!selected) return [];
    const map = new Map<string, number>();
    for (const p of selected.month.pools) {
      const v = usdOf(p.yourFees) + usdOf(p.yourIncentives);
      map.set(p.chain, (map.get(p.chain) ?? 0) + v);
    }
    return [...map.entries()]
      .map(([chain, value]) => ({ chain, value }))
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value);
  }, [selected]);

  const nftSpark = useMemo(() => {
    if (!ledger || !selected) return [];
    return months.map((m) => selected.nft.months[m.key]?.totalUsdc ?? 0);
  }, [ledger, selected, months]);

  const yearSpark = useMemo(
    () => monthSeries.map((m) => m.fees + m.inc),
    [monthSeries],
  );

  const activeMonthLabel = months.find((m) => m.key === monthKey)?.label ?? monthKey;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-accent-10 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5">
              <AeroMark className="h-7 w-7" />
              <span className="text-[15px] font-semibold tracking-tight">
                Aero Allocate
              </span>
            </Link>
            <span className="hidden text-xs text-accent-50 sm:inline">
              sAERO Allocation Ledger · {ledger?.year ?? year}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {address && (
              <span
                className="hidden rounded-full bg-accent-5 px-2.5 py-1 font-mono text-[10px] text-accent-50 sm:inline"
                title={address}
              >
                {shortAddress(address)}
              </span>
            )}
            <Link
              href="/"
              className="rounded-full bg-accent-5 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent-10"
            >
              ← Years
            </Link>
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="rounded-full bg-accent-5 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent-10"
            >
              ♥ Support
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
        {error && (
          <div className="rounded-xl bg-red-50/10 px-4 py-3 text-sm text-red-50">
            Failed to load: {error}
          </div>
        )}
        {!loaded && (
          <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
            <div className="skeleton h-56 rounded-2xl" />
            <div className="skeleton h-56 rounded-2xl" />
          </div>
        )}
        {loaded && !error && !ledger && (
          <div className="rounded-2xl border border-dashed border-accent-20 py-16 text-center">
            <p className="text-sm text-accent-50">
              No snapshot found for {year}. Sync this year on the home page first.
            </p>
            <Link
              href="/"
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-40 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-50"
            >
              Back to home
              <ArrowIcon className="h-4 w-4" />
            </Link>
          </div>
        )}

        {ledger && (
          <>
            <section className="rise-in grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
              <div className="rounded-2xl bg-accent-5 p-5">
                <div className="flex items-center gap-2 text-xs text-accent-50">
                  <span className="h-1.5 w-1.5 rounded-full bg-green-50" />
                  Data as of {fmtDate(ledger.generatedAt)}
                </div>
                <div className="mt-3 text-[11px] font-medium uppercase tracking-wide text-accent-50">
                  {ledger.year} Yearly Rewards
                </div>
                <div className="mt-1 text-4xl font-semibold tracking-tight tabular-nums text-brand-40 sm:text-5xl">
                  {fmtUsdc(ledger.yearTotalUsdc)}
                </div>
                <div className="mt-4 grid grid-cols-3 gap-3">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                      NFT
                    </div>
                    <div className="text-base font-semibold tabular-nums">
                      {ledger.nfts.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                      Monthly Rewards
                    </div>
                    <div className="text-base font-semibold tabular-nums">
                      {fmtUsdc(monthTotal)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                      Monthly Pools
                    </div>
                    <div className="text-base font-semibold tabular-nums">
                      {monthPools}
                    </div>
                  </div>
                </div>
                <div className="mt-4">
                  <Sparkline values={yearSpark} />
                </div>
              </div>

              <div className="rounded-2xl bg-accent-5 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Monthly Reward Trend</h2>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-accent-50">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: FEE_COLOR }}
                      />
                      Fees
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: INC_LIGHT_COLOR }}
                      />
                      Incentives
                    </span>
                  </div>
                </div>
                <div className="mt-3">
                  <StackedBars
                    months={monthSeries}
                    selectedKey={monthKey}
                    onSelect={setMonthKey}
                  />
                </div>
              </div>
            </section>

            <section className="mt-6 grid gap-4 lg:grid-cols-[1.55fr_.85fr]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold tracking-tight">
                      {activeMonthLabel} Allocation Details
                    </h2>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-accent-50">
                      <span>{monthKey} · Click a month bar to switch</span>
                      {selected?.month.coarse && (
                        <span
                          title="Fewer than 3 global checkpoints in this month; weight attribution is imprecise"
                          className="rounded bg-accent-10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-accent-50"
                        >
                          Low precision
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-5">
                    <div className="text-right">
                      <div className="text-base font-semibold tabular-nums">
                        {fmtUsdc(monthTotal)}
                      </div>
                      <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                        Monthly Rewards
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-base font-semibold tabular-nums">
                        {monthNfts.length}
                      </div>
                      <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                        NFT
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-base font-semibold tabular-nums">
                        {fmtNum6(monthIdle)}
                      </div>
                      <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                        Idle Voting Power
                      </div>
                    </div>
                  </div>
                </div>

                {monthNfts.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-accent-20 py-16 text-center text-sm text-accent-50">
                    {monthKey} No data
                  </div>
                ) : (
                  <>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {monthNfts.map(({ nft, month }) => (
                        <NftCard
                          key={nft.tokenId}
                          nft={nft}
                          month={month}
                          active={selected?.nft.tokenId === nft.tokenId}
                          onSelect={() => setNftId(nft.tokenId)}
                        />
                      ))}
                    </div>

                    {selected && (
                      <div className="mt-4 rounded-2xl bg-accent-5 p-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-semibold">
                              #{selected.nft.tokenId} Allocation Details
                            </h3>
                            {selected.nft.held === true && <Badge tone="muted">Held</Badge>}
                            {selected.nft.claimed ? (
                              <Badge tone="muted">Claimed</Badge>
                            ) : (
                              <Badge tone="muted">Unclaimed</Badge>
                            )}
                            {selected.nft.verified ? (
                              <Badge tone="ok">Verified</Badge>
                            ) : (
                              <Badge tone="muted">Unverified</Badge>
                            )}
                            {selected.nft.suspect && <Badge tone="bad">SUSPECT</Badge>}
                          </div>
                          <div className="flex items-center gap-4">
                            <div className="text-right">
                              <div className="text-sm font-semibold tabular-nums">
                                {fmtUsdc(selected.month.totalUsdc)}
                              </div>
                              <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                                Monthly Rewards
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-sm font-semibold tabular-nums">
                                {selected.month.pools.length}
                              </div>
                              <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                                Pools
                              </div>
                            </div>
                            <div className="text-right">
                              <div
                                className={`text-sm font-semibold tabular-nums ${
                                  selected.month.coarse ? "text-accent-40" : "text-foreground"
                                }`}
                              >
                                {fmtPower6(selected.month.idlePower)}
                              </div>
                              <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                                Idle Voting Power
                              </div>
                            </div>
                            <div className="text-right">
                              <div
                                className={`text-sm font-semibold tabular-nums ${
                                  selected.month.coarse ? "text-accent-40" : "text-foreground"
                                }`}
                              >
                                {fmtPower6(selected.month.assignedAvg)}
                              </div>
                              <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                                Assigned Avg
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="mt-5 grid gap-5 md:grid-cols-[auto_1fr]">
                          <div className="flex items-center gap-4">
                            <Donut segments={selectedChains} />
                            <div className="space-y-2 text-[11px]">
                              {selectedChains.map((seg) => (
                                <div key={seg.chain}>
                                  <div className="inline-flex items-center gap-1.5 text-accent-50">
                                    <span
                                      className="h-2 w-2 rounded-full"
                                      style={{ backgroundColor: chainColor(seg.chain) }}
                                    />
                                    {seg.chain}
                                  </div>
                                  <div className="mt-0.5 font-semibold tabular-nums">
                                    {fmtUsdc(seg.value)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center justify-between">
                              <h4 className="text-xs font-semibold">Pool Reward Ranking</h4>
                              <span className="text-[10px] text-accent-50">Sorted by rewards</span>
                            </div>
                            <div className="mt-3">
                              <PoolBars pools={selected.month.pools} />
                            </div>
                          </div>
                        </div>

                        <div className="mt-5">
                          <h4 className="text-xs font-semibold">Token Composition</h4>
                          <div className="mt-2">
                            <TokenTotals totals={selected.month.totals} />
                          </div>
                        </div>

                        <div className="mt-5">
                          <h4 className="text-xs font-semibold">Pool Details</h4>
                          <div className="mt-2">
                            <PoolTable pools={selected.month.pools} />
                          </div>
                        </div>

                        <div className="mt-5">
                          <h4 className="text-xs font-semibold">
                            Contract Total Unclaimed
                          </h4>
                          <div className="mt-2">
                            <TokenTotals
                              totals={selected.nft.contractTotalUnclaimed.map(
                                (item) => ({
                                  ...item,
                                  usdc: null,
                                }),
                              )}
                            />
                          </div>
                        </div>

                        <div className="mt-5">
                          <h4 className="text-xs font-semibold">Year Totals</h4>
                          <div className="mt-2">
                            <YearTotals items={selected.nft.yearTotals} />
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              <aside className="min-w-0">
                <div className="sticky top-20 rounded-2xl bg-accent-5 p-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold">Months</h2>
                    <span className="text-[10px] text-accent-50">{ledger.year}</span>
                  </div>
                  <nav className="mt-3 grid grid-cols-2 gap-1.5">
                    {months.map((m) => {
                      const active = m.key === monthKey;
                      const has = ledger.nfts.some((nft) => nft.months[m.key]);
                      const total = ledger.nfts.reduce(
                        (s, nft) => s + (nft.months[m.key]?.totalUsdc ?? 0),
                        0,
                      );
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => setMonthKey(m.key)}
                          className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                            active
                              ? "bg-brand-40 text-white"
                              : "text-accent-50 hover:bg-accent-10 hover:text-foreground"
                          }`}
                        >
                          <span className="font-medium">{m.label}</span>
                          <span
                            className={`tabular-nums text-[10px] ${
                              active
                                ? "text-white/80"
                                : has
                                  ? "text-accent-50"
                                  : "text-accent-30"
                            }`}
                          >
                            {has ? fmtUsdc(total) : "—"}
                          </span>
                        </button>
                      );
                    })}
                  </nav>

                  {selected && (
                    <div className="mt-4 border-t border-accent-10 pt-3">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-accent-50">
                          #{selected.nft.tokenId} Full Year
                        </span>
                        <span className="tabular-nums">
                          {fmtUsdc(
                            selected.nft.yearTotals.reduce(
                              (s, t) => s + (t.usdc ?? 0),
                              0,
                            ),
                          )}
                        </span>
                      </div>
                      <div className="mt-2">
                        <Sparkline values={nftSpark} color="var(--brand-50)" />
                      </div>
                    </div>
                  )}

                  <div className="mt-4 border-t border-accent-10 pt-3 text-[11px] text-accent-50">
                    <div className="flex justify-between">
                      <span>Full Year</span>
                      <span className="tabular-nums text-foreground">
                        {fmtUsdc(ledger.yearTotalUsdc)}
                      </span>
                    </div>
                    <div className="mt-1 flex justify-between">
                      <span>NFT</span>
                      <span className="tabular-nums text-foreground">
                        {ledger.nfts.length}
                      </span>
                    </div>
                  </div>
                </div>
              </aside>
            </section>
          </>
        )}
      </div>

      <SupportModal
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
      />
    </div>
  );
}
