"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { getAddress, getSnapshot, resetAll } from "../../../lib/store";
import { LEDGER_VERSION } from "../../../lib/ledger/engine";
import { fmtUsdc, type TokenAmount } from "../../../lib/format";
import { useT } from "../../../lib/i18n";
import { SupportModal } from "../../support-modal";
import { Modal } from "../../_components/modal";
import { VersionWarning } from "../../_components/version-warning";
import {
  Badge,
  NftCard,
  fmtPower6,
  type MonthData,
  type NftData,
  type Pool,
} from "../../_components/nft-card";

type Ledger = {
  version?: number;
  address?: string;
  year: number;
  generatedAt: string;
  coverage?: { chain: string; pools: number; ok: boolean; error?: string }[];
  nfts: NftData[];
  portfolio?: Record<string, { apr?: number | null }>;
  yearAccruedUsdc: number;
  yearApr?: number | null;
  aeroPrice?: number | null;
  aeroPriceToken?: string | null;
  aeroPriceTs?: number;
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
  base: "#0232ff",
  op: "#ff0000",
  arb: "#203147",
  eth: "#637eea",
  ink: "#7132f5",
  robinhood: "#cdff00",
  arc: "#392d60",
  elysium: "#34869d",
  bnb: "#f1b90a",
  linea: "#000000",
  mode: "#d7ff01",
  hyperevm: "#6ddab2",
  unichain: "#f50db4",
  avalanche: "#e84142",
  sonic: "#000000",
  hyperliquid: "#6ddab2",
  celo: "#fdff42",
  worldchain: "#14110c",
  bob: "#ed440d",
  monad: "#836ef9",
  zksync: "#000000",
  gnosis: "#07795b",
  scroll: "#ffebd2",
  polygon: "#8247e5",
  zora: "#6972c1",
  soneium: "#0d0c00",
  fraxtal: "#000000",
  manta: "#72b5ed",
  plasma: "#12241f",
  opinion: "#fe5917",
  mantle: "#000000",
  berachain: "#96532c",
};

const FEE_COLOR = "var(--brand-40)";
const INC_LIGHT_COLOR = "color-mix(in srgb, var(--brand-40) 55%, var(--accent-5))";

const OTHER_COLOR = "#a4a4a4";

const USDC_COLOR = "#60a5fa";

const TOKEN_PALETTE = [
  "#fdba74",
  "#86efac",
  "#d8b4fe",
  "#fca5a5",
  "#fde047",
  "#67e8f9",
  "#f9a8d4",
  "#bef264",
];

function tokenColor(item: TokenAmount, index: number) {
  if (item.symbol.toUpperCase() === "USDC") return USDC_COLOR;
  return TOKEN_PALETTE[index % TOKEN_PALETTE.length];
}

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

function fmtApr(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(2)}%`;
}

function fmtAprAxis(value: number) {
  if (value === 0) return "0%";
  if (value >= 10) return `${value.toFixed(0)}%`;
  if (value >= 1) return `${value.toFixed(1)}%`;
  return `${value.toFixed(2)}%`;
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

function Donut({
  segments,
  size = "md",
}: {
  segments: {
    chain?: string;
    key?: string;
    label?: string;
    value: number;
    color?: string;
  }[];
  size?: "sm" | "md";
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = 54;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const box = size === "sm" ? "h-28 w-28" : "h-36 w-36";
  const valueText = size === "sm" ? "text-sm" : "text-base";
  const t = useT();
  return (
    <div className="flex shrink-0 flex-col items-center gap-1.5">
      <div className={`relative ${box}`}>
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
                  key={seg.key ?? seg.chain}
                  cx="70"
                  cy="70"
                  r={r}
                  fill="none"
                  stroke={seg.color ?? chainColor(seg.chain ?? "")}
                  strokeWidth="14"
                  strokeDasharray={dash}
                  strokeDashoffset={dashOffset}
                />
              );
            })}
        </svg>
      </div>
      <div className="flex flex-col items-center leading-tight">
        <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
          {t("Total", "合计")}
        </div>
        <div className={`${valueText} font-semibold tabular-nums`}>{fmtUsdc(total)}</div>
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
  const t = useT();
  const [tip, setTip] = useState<{ x: number; y: number; i: number } | null>(null);
  const max = Math.max(...months.map((m) => m.fees + m.inc), 0);
  const top = niceMax(max);
  const plotH = 150;
  const padT = 18;
  const padB = 26;
  const height = padT + plotH + padB;
  const width = 560;
  const axisPad = 44;
  const slot = (width - axisPad) / months.length;
  const barW = Math.min(26, slot * 0.5);
  const ticks = [0, 0.5, 1];

  return (
    <div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full min-w-[420px]">
          {ticks.map((tk) => {
            const y = padT + plotH * (1 - tk);
            return (
              <g key={tk}>
                <line
                  x1={axisPad}
                  x2={width}
                  y1={y}
                  y2={y}
                  stroke="var(--accent-10)"
                  strokeDasharray={tk === 0 ? undefined : "3 4"}
                />
                <text
                  x={axisPad - 6}
                  y={y + 3}
                  fontSize="9"
                  textAnchor="end"
                  fill="var(--accent-50)"
                >
                  {fmtAxis(top * tk)}
                </text>
              </g>
            );
          })}
          {months.map((m, i) => {
            const x = axisPad + i * slot + (slot - barW) / 2;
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
                  x={axisPad + i * slot}
                  y={padT}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                />
                {segments}
                <text
                  x={axisPad + i * slot + slot / 2}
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
                    x={axisPad + i * slot + slot / 2 - 8}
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
                      {t("Fees", "手续费")}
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
                      {t("Incentives", "激励")}
                    </span>
                    <span className="tabular-nums text-foreground">
                      {fmtUsdc(m.inc)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-accent-10 pt-1 font-semibold text-foreground">
                    <span>{t("Total", "合计")}</span>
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

function AprTrend({
  months,
  selectedKey,
  onSelect,
}: {
  months: { key: string; label: string; apr: number | null }[];
  selectedKey: string;
  onSelect: (key: string) => void;
}) {
  const t = useT();
  const [tip, setTip] = useState<{ x: number; y: number; i: number } | null>(null);
  const values = months.map((m) => m.apr).filter((v): v is number => v != null && Number.isFinite(v));
  const max = Math.max(...values, 0);
  const top = niceMax(max);
  const plotH = 150;
  const padT = 18;
  const padB = 26;
  const height = padT + plotH + padB;
  const width = 560;
  const axisPad = 44;
  const slot = (width - axisPad) / months.length;
  const ticks = [0, 0.5, 1];
  const points = months.map((m, i) => {
    const x = axisPad + i * slot + slot / 2;
    const y = m.apr == null || !Number.isFinite(m.apr)
      ? null
      : padT + plotH * (1 - Math.max(0, m.apr) / top);
    return { x, y };
  });
  const segments: { x1: number; y1: number; x2: number; y2: number }[] = [];
  let prev: { x: number; y: number } | null = null;
  for (const p of points) {
    if (p.y == null) {
      prev = null;
      continue;
    }
    if (prev) segments.push({ x1: prev.x, y1: prev.y, x2: p.x, y2: p.y });
    prev = { x: p.x, y: p.y };
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full min-w-[420px]">
          {ticks.map((tk) => {
            const y = padT + plotH * (1 - tk);
            return (
              <g key={tk}>
                <line
                  x1={axisPad}
                  x2={width}
                  y1={y}
                  y2={y}
                  stroke="var(--accent-10)"
                  strokeDasharray={tk === 0 ? undefined : "3 4"}
                />
                <text
                  x={axisPad - 6}
                  y={y + 3}
                  fontSize="9"
                  textAnchor="end"
                  fill="var(--accent-50)"
                >
                  {fmtAprAxis(top * tk)}
                </text>
              </g>
            );
          })}
          {segments.map((s, i) => (
            <line
              key={`seg-${i}`}
              x1={s.x1}
              y1={s.y1}
              x2={s.x2}
              y2={s.y2}
              stroke="var(--brand-40)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ))}
          {months.map((m, i) => {
            const p = points[i]!;
            const active = m.key === selectedKey;
            const baseY = padT + plotH;
            return (
              <g
                key={m.key}
                className="cursor-pointer"
                onClick={() => onSelect(m.key)}
                onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, i })}
                onMouseLeave={() => setTip(null)}
              >
                <rect
                  x={axisPad + i * slot}
                  y={padT}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                />
                {p.y != null && (
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={active ? 4 : 3}
                    fill="var(--brand-40)"
                    stroke="var(--bg)"
                    strokeWidth="1.5"
                  />
                )}
                <text
                  x={p.x}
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
                    x={p.x - 8}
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
            const tipW = 180;
            const tipH = 72;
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
                className="pointer-events-none fixed z-50 w-44 rounded-xl border border-accent-20 bg-background px-3 py-2 shadow-lg"
                style={{ left, top: topPos }}
              >
                <div className="text-xs font-medium">{m.label}</div>
                <div className="mt-1.5 flex items-center justify-between gap-4 text-[11px] text-accent-50">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: "var(--brand-40)" }}
                    />
                    {t("APR", "年化收益率")}
                  </span>
                  <span className="tabular-nums text-foreground">
                    {fmtApr(m.apr)}
                  </span>
                </div>
              </div>
            );
          })(),
          document.body,
        )}
    </div>
  );
}

function TokenComposition({
  totals,
  title,
  emptyText,
}: {
  totals: TokenAmount[];
  title?: string;
  emptyText?: string;
}) {
  const t = useT();
  title = title ?? t("Token Composition", "代币构成");
  emptyText = emptyText ?? t("No rewards this month", "本月无奖励");
  const [modalOpen, setModalOpen] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const scrollTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (scrollTimer.current) window.clearTimeout(scrollTimer.current);
    };
  }, []);

  const onModalScroll = () => {
    setScrolling(true);
    if (scrollTimer.current) window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => setScrolling(false), 800);
  };

  if (!totals.length) {
    return <div className="py-6 text-center text-xs text-accent-50">{t("No token data", "暂无代币数据")}</div>;
  }

  const sorted = [...totals].sort((a, b) => (b.usdc ?? 0) - (a.usdc ?? 0));
  const totalUsdc = sorted.reduce((s, t) => s + (t.usdc ?? 0), 0);
  const maxUsdc = Math.max(...sorted.map((t) => t.usdc ?? 0), 0);

  const colorFor = (item: TokenAmount, index: number) => tokenColor(item, index);

  const priced = sorted.filter((t) => t.usdc != null);
  const unpriced = sorted.filter((t) => t.usdc == null);

  const visibleRows = sorted.slice(0, 8);
  const hiddenCount = sorted.length - 8;
  const rowColor = (item: TokenAmount) => {
    const pricedIndex = priced.indexOf(item);
    if (pricedIndex >= 0 && pricedIndex < 8) return colorFor(item, pricedIndex);
    if (pricedIndex >= 8) return OTHER_COLOR;
    return colorFor(item, priced.length + unpriced.indexOf(item));
  };

  const renderRow = (t: TokenAmount, i: number) => {
    const usdc = t.usdc ?? null;
    const barPct = maxUsdc > 0 ? ((usdc ?? 0) / maxUsdc) * 100 : 0;
    const color = rowColor(t);
    return (
      <div key={`${t.chain}:${t.token}:${i}`}>
        <div className="flex items-center justify-between gap-3 text-[11px]">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: color }}
            />
            <span className="truncate font-medium">{t.symbol}</span>
            <span className="shrink-0 rounded bg-accent-10 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-accent-50">
              {(t.chain ?? "").toUpperCase()}
            </span>
            <span className="shrink-0 tabular-nums text-accent-50">
              {fmtAmount(t.amount)}
            </span>
          </span>
          <span className="shrink-0 tabular-nums text-accent-50">
            {usdc == null ? "—" : fmtUsdc(usdc)}
          </span>
        </div>
        <div className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-accent-10">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{ width: `${barPct}%`, backgroundColor: color }}
          />
        </div>
      </div>
    );
  };

  return (
    <div>
      {totalUsdc <= 0 ? (
        <div className="py-6 text-center text-xs text-accent-50">{emptyText}</div>
      ) : (
        <div>
          <div className="space-y-2.5">
            {visibleRows.map((t, i) => renderRow(t, i))}
          </div>
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="mt-3 w-full rounded-lg py-1.5 text-center text-[11px] text-accent-50 transition-colors hover:bg-accent-10 hover:text-foreground"
            >
              {t(`Show ${hiddenCount} more`, `再显示 ${hiddenCount} 项`)}
            </button>
          )}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={title}
        onClose={() => {
          setModalOpen(false);
          setScrolling(false);
        }}
      >
        <div
          onScroll={onModalScroll}
          className={`max-h-[60vh] space-y-2.5 overflow-y-auto overscroll-contain pr-1 ${
            scrolling ? "" : "scrollbar-idle"
          }`}
        >
          {sorted.map((t, i) => renderRow(t, i))}
        </div>
      </Modal>
    </div>
  );
}

function PoolBars({ pools }: { pools: Pool[] }) {
  const t = useT();
  const rows = pools
    .map((p, index) => ({
      key: poolKey(p, index),
      symbol: p.symbol,
      chain: p.chain,
      fees: usdOf(p.accruedFees),
      inc: usdOf(p.accruedIncentives),
    }))
    .map((r) => ({ ...r, total: r.fees + r.inc }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);
  const max = Math.max(...rows.map((r) => r.total), 0);

  if (!rows.length) {
    return <div className="py-8 text-center text-xs text-accent-50">{t("No pool data", "暂无池子数据")}</div>;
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
              className="h-full transition-all duration-500"
              style={{
                width: `${max > 0 ? (r.total / max) * 100 : 0}%`,
                backgroundColor: chainColor(r.chain),
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function PoolTable({ pools }: { pools: Pool[] }) {
  const t = useT();
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const rows = pools
    .map((p, index) => {
      const fees = usdOf(p.accruedFees);
      const inc = usdOf(p.accruedIncentives);
      return { key: poolKey(p, index), pool: p, fees, inc, total: fees + inc };
    })
    .sort((a, b) => (sortDir === "desc" ? b.total - a.total : a.total - b.total));
  const grand = rows.reduce((s, r) => s + r.total, 0);

  if (!rows.length) {
    return <div className="py-6 text-center text-xs text-accent-50">{t("No pool data", "暂无池子数据")}</div>;
  }

  const toggle = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-accent-10 text-[10px] font-medium uppercase tracking-wide text-accent-50">
            <th className="py-2 pr-3 font-medium">{t("Pool", "池子")}</th>
            <th className="py-2 pr-3 font-medium">{t("Chain", "链")}</th>
            <th className="py-2 pr-3 font-medium">{t("Fees", "手续费")}</th>
            <th className="py-2 pr-3 font-medium">{t("Incentives", "激励")}</th>
            <th className="py-2 pr-3 text-right font-medium">
              <button
                type="button"
                onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
                className="inline-flex items-center gap-1 font-medium uppercase tracking-wide transition-colors hover:text-foreground"
              >
                {t("Total", "合计")}
                <span className="text-[9px]">{sortDir === "desc" ? "▼" : "▲"}</span>
              </button>
            </th>
            <th className="py-2 text-right font-medium">{t("Share", "占比")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, pool, fees, inc, total }) => {
            const open = expanded.has(key);
            const feeKind = t("Fee", "手续费");
            const incentiveKind = t("Incentive", "激励");
            const tokens = [
              ...pool.accruedFees.map((t) => ({ ...t, kind: feeKind })),
              ...pool.accruedIncentives.map((t) => ({ ...t, kind: incentiveKind })),
            ];
            return (
              <Fragment key={key}>
                <tr className="border-b border-accent-10 align-top">
                  <td className="py-2.5 pr-3">
                    <button
                      type="button"
                      onClick={() => toggle(key)}
                      className="inline-flex items-center gap-1.5 text-left font-medium transition-colors hover:text-brand-40"
                    >
                      <span className="text-[9px] text-accent-50">{open ? "▾" : "▸"}</span>
                      <span>{pool.symbol}</span>
                    </button>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className="inline-flex items-center gap-1.5 text-accent-50">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: chainColor(pool.chain) }}
                      />
                      {pool.chain.toUpperCase()}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 tabular-nums">{fmtUsdc(fees)}</td>
                  <td className="py-2.5 pr-3 tabular-nums">{fmtUsdc(inc)}</td>
                  <td className="py-2.5 pr-3 text-right font-medium tabular-nums">
                    {fmtUsdc(total)}
                  </td>
                  <td className="py-2.5 text-right tabular-nums text-accent-50">
                    {grand > 0 ? `${((total / grand) * 100).toFixed(1)}%` : "0%"}
                  </td>
                </tr>
                {open && (
                  <tr className="border-b border-accent-10 bg-accent-5/50">
                    <td colSpan={6} className="px-3 py-2">
                      {tokens.length === 0 ? (
                        <div className="text-[10px] text-accent-50">{t("No token data", "暂无代币数据")}</div>
                      ) : (
                        <div className="space-y-1">
                          {tokens.map((t, i) => (
                            <div
                              key={`${t.kind}:${t.token}:${i}`}
                              className="flex items-center justify-between gap-4 text-[11px]"
                            >
                              <span className="inline-flex min-w-0 items-center gap-1.5">
                                <span className="rounded bg-accent-10 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-accent-50">
                                  {t.kind}
                                </span>
                                <span className="truncate font-medium">{t.symbol}</span>
                              </span>
                              <span className="flex shrink-0 items-center gap-4 tabular-nums">
                                <span className="text-accent-50">{fmtAmount(t.amount)}</span>
                                <span className="w-20 text-right">
                                  {t.usdc == null ? "—" : fmtUsdc(t.usdc)}
                                </span>
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SummaryTable({
  month,
  apr,
}: {
  month: MonthData;
  apr: number | null;
}) {
  const t = useT();
  const rows = [
    { label: t("Monthly Rewards", "月度奖励"), value: fmtUsdc(month.totalUsdc), muted: false },
    { label: t("APR", "年化收益率"), value: fmtApr(apr), muted: false },
    {
      label: t("Pools", "池子"),
      value: String(month.poolCount ?? month.pools.length),
      muted: false,
    },
    {
      label: t("Idle Voting Power", "闲置投票权"),
      value: fmtPower6(month.idlePower),
      muted: month.coarse,
    },
    {
      label: t("Assigned Avg", "平均已分配"),
      value: fmtPower6(month.assignedAvg),
      muted: month.coarse,
    },
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-accent-10 text-[10px] font-medium uppercase tracking-wide text-accent-50">
            <th className="py-2 pr-3 font-medium">{t("Metric", "指标")}</th>
            <th className="py-2 text-right font-medium">{t("Value", "数值")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-b border-accent-10">
              <td className="py-2 pr-3 text-accent-50">{row.label}</td>
              <td
                className={`py-2 text-right font-medium tabular-nums ${
                  row.muted ? "text-accent-40" : ""
                }`}
              >
                {row.value}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LedgerView({ year }: { year: string }) {
  const t = useT();
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [versionMismatch, setVersionMismatch] = useState(false);
  const [monthKey, setMonthKey] = useState("");
  const [nftId, setNftId] = useState("");
  const [otherOpen, setOtherOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const current = await getAddress();
        if (cancelled) return;
        setAddress(current);
        const snapshot = current ? await getSnapshot(Number(year)) : null;
        if (cancelled) return;
        const data = (snapshot?.data as Ledger | undefined) ?? null;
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
        (item): item is { nft: NftData; month: MonthData } =>
          Boolean(item.month) &&
          ((item.month?.poolCount ?? item.month?.pools.length ?? 0) > 0 ||
            (item.month?.totalUsdc ?? 0) > 0),
      );
  }, [ledger, monthKey]);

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
          const f = usdOf(p.accruedFees);
          const i = usdOf(p.accruedIncentives);
          fees += f;
          inc += i;
          const cur = chainMap.get(p.chain) ?? { chain: p.chain, fees: 0, inc: 0 };
          cur.fees += f;
          cur.inc += i;
          chainMap.set(p.chain, cur);
        }
      }
      const chains = [...chainMap.values()].sort(
        (a, b) => b.fees + b.inc - (a.fees + a.inc),
      );
      return { key: m.key, label: m.label, fees, inc, chains };
    });
  }, [ledger, months]);

  const monthAprSeries = useMemo(() => {
    if (!ledger) return [];
    return months.map((m) => {
      const apr = ledger.portfolio?.[m.key]?.apr;
      return {
        key: m.key,
        label: m.label,
        apr: apr != null && Number.isFinite(apr) ? apr : null,
      };
    });
  }, [ledger, months]);

  const yearChains = useMemo(() => {
    if (!ledger) return [];
    const map = new Map<string, { chain: string; pools: number; rewards: number }>();
    for (const c of ledger.coverage ?? []) {
      const cur = map.get(c.chain) ?? { chain: c.chain, pools: 0, rewards: 0 };
      cur.pools += c.pools;
      map.set(c.chain, cur);
    }
    for (const nft of ledger.nfts) {
      for (const t of nft.yearTotals) {
        const chain = t.chain ?? "unknown";
        const cur = map.get(chain) ?? { chain, pools: 0, rewards: 0 };
        cur.rewards += t.usdc ?? 0;
        map.set(chain, cur);
      }
    }
    return [...map.values()].sort((a, b) => b.rewards - a.rewards);
  }, [ledger]);

  const yearTokens = useMemo(() => {
    if (!ledger) return [];
    const map = new Map<string, TokenAmount>();
    for (const nft of ledger.nfts) {
      for (const t of nft.yearTotals) {
        const key = t.symbol.toUpperCase();
        const cur = map.get(key);
        if (cur) {
          cur.amount = String(Number(cur.amount) + Number(t.amount));
          cur.usdc = (cur.usdc ?? 0) + (t.usdc ?? 0);
        } else {
          map.set(key, { ...t });
        }
      }
    }
    return [...map.values()];
  }, [ledger]);

  const yearPricedTokens = useMemo(() => {
    return [...yearTokens]
      .filter((t) => (t.usdc ?? 0) > 0)
      .sort((a, b) => (b.usdc ?? 0) - (a.usdc ?? 0));
  }, [yearTokens]);

  const yearTokenSegments = useMemo(() => {
    const sorted = yearPricedTokens;
    const top = sorted.slice(0, 8);
    const rest = sorted.slice(8);
    const segs: {
      key: string;
      label: string;
      amount: string;
      value: number;
      color: string;
    }[] = top.map((t, i) => {
      return {
        key: `${t.symbol}:${i}`,
        label: t.symbol,
        amount: t.amount,
        value: t.usdc ?? 0,
        color: tokenColor(t, i),
      };
    });
    if (rest.length > 0) {
      segs.push({
        key: "other",
        label: t(`Other ${rest.length}`, `其他 ${rest.length}`),
        amount: "",
        value: rest.reduce((s, t) => s + (t.usdc ?? 0), 0),
        color: OTHER_COLOR,
      });
    }
    return segs;
  }, [yearPricedTokens, t]);

  const yearSummary = useMemo(() => {
    const fees = monthSeries.reduce((s, m) => s + m.fees, 0);
    const inc = monthSeries.reduce((s, m) => s + m.inc, 0);
    const active = monthSeries.filter((m) => m.fees + m.inc > 0);
    const best = [...active].sort(
      (a, b) => b.fees + b.inc - (a.fees + a.inc),
    )[0];
    const totalPools = yearChains.reduce((s, c) => s + c.pools, 0);
    const topToken = [...yearTokens].sort(
      (a, b) => (b.usdc ?? 0) - (a.usdc ?? 0),
    )[0];
    return {
      fees,
      inc,
      activeMonths: active.length,
      bestMonth: best,
      avgPerMonth: active.length > 0 ? (fees + inc) / active.length : 0,
      totalPools,
      topChain: yearChains[0],
      topToken,
    };
  }, [monthSeries, yearChains, yearTokens]);

  const activeMonthLabel = months.find((m) => m.key === monthKey)?.label ?? monthKey;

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
              {t("sAERO Allocation Ledger", "sAERO 分配账本")} · {ledger?.year ?? year}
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
              {t("← Years", "← 年份")}
            </Link>
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="rounded-full bg-accent-5 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent-10"
            >
              {t("♥ Support", "♥ 支持")}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
        {error && (
          <div className="rounded-xl bg-red-50/10 px-4 py-3 text-sm text-red-50">
            {t("Failed to load: ", "加载失败：")}{error}
          </div>
        )}
        {!loaded && (
          <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
            <div className="skeleton h-56 rounded-2xl" />
            <div className="skeleton h-56 rounded-2xl" />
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
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-40 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-50"
            >
              {t("Back to home", "返回首页")}
              <ArrowIcon className="h-4 w-4" />
            </Link>
          </div>
        )}

        {ledger && (
          <>
            <section className="rise-in grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
              <div className="rounded-2xl bg-accent-5 p-5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-accent-50">
                  <span className="h-1.5 w-1.5 rounded-full bg-green-50" />
                  <span>{t(`Data as of ${fmtDate(ledger.generatedAt)}`, `数据截至 ${fmtDate(ledger.generatedAt)}`)}</span>
                  <span className="text-accent-40">
                    · {ledger.nfts.length} NFT{ledger.nfts.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="mt-3 text-[11px] font-medium uppercase tracking-wide text-accent-50">
                  {t(`${ledger.year} Yearly Rewards`, `${ledger.year} 年度奖励`)}
                </div>
                <div className="mt-1 text-4xl font-semibold tracking-tight tabular-nums text-brand-40 sm:text-5xl">
                  {fmtUsdc(ledger.yearAccruedUsdc)}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                      {t("Fees", "手续费")}
                    </div>
                    <div className="text-base font-semibold tabular-nums">
                      {fmtUsdc(yearSummary.fees)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                      {t("Incentives", "激励")}
                    </div>
                    <div className="text-base font-semibold tabular-nums">
                      {fmtUsdc(yearSummary.inc)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                      {t("Active Months", "活跃月份")}
                    </div>
                    <div className="text-base font-semibold tabular-nums">
                      {yearSummary.activeMonths}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                      {t("Avg / Month", "月均")}
                    </div>
                    <div className="text-base font-semibold tabular-nums">
                      {fmtUsdc(yearSummary.avgPerMonth)}
                    </div>
                  </div>
                </div>
                <div className="mt-4 grid gap-2 border-t border-accent-10 pt-3 text-[11px] sm:grid-cols-3">
                  <div className="flex items-center justify-between gap-2 sm:block">
                    <span className="text-accent-50">{t("Best Month", "最佳月份")}</span>
                    <div className="font-semibold tabular-nums">
                      {yearSummary.bestMonth
                        ? `${yearSummary.bestMonth.label} · ${fmtUsdc(
                            yearSummary.bestMonth.fees + yearSummary.bestMonth.inc,
                          )}`
                        : "—"}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:block">
                    <span className="text-accent-50">{t("Top Chain", "首位链")}</span>
                    <div className="font-semibold tabular-nums">
                      {yearSummary.topChain
                        ? `${yearSummary.topChain.chain.toUpperCase()} · ${fmtUsdc(
                            yearSummary.topChain.rewards,
                          )}`
                        : "—"}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:block">
                    <span className="text-accent-50">{t("Top Token", "首位代币")}</span>
                    <div className="font-semibold tabular-nums">
                      {yearSummary.topToken
                        ? `${yearSummary.topToken.symbol} · ${fmtUsdc(
                            yearSummary.topToken.usdc ?? 0,
                          )}`
                        : "—"}
                    </div>
                  </div>
                </div>
                <div className="mt-4 border-t border-accent-10 pt-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-xs font-semibold">{t("Top tokens received this year", "本年收到的主要代币")}</h3>
                    <span className="text-[10px] text-accent-50">{t("Sorted by rewards", "按奖励排序")}</span>
                  </div>
                  <div className="mt-3 flex items-center gap-4">
                    <Donut segments={yearTokenSegments} size="sm" />
                    <div className="min-w-0 flex-1 space-y-2 text-[11px]">
                      {yearTokenSegments.map((seg) => {
                        const isOther = seg.key === "other";
                        const content = (
                          <>
                            <span className="inline-flex min-w-0 items-center gap-1.5 text-accent-50">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: seg.color }}
                              />
                              <span className="truncate">{seg.label}</span>
                              {seg.amount && (
                                <span className="shrink-0 tabular-nums text-accent-40">
                                  {fmtAmount(seg.amount)}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums">
                              {fmtUsdc(seg.value)}
                            </span>
                          </>
                        );
                        return isOther ? (
                          <button
                            key={seg.key}
                            type="button"
                            onClick={() => setOtherOpen(true)}
                            className="flex w-full items-center justify-between gap-3 rounded-lg text-left transition-colors hover:bg-accent-10"
                          >
                            {content}
                          </button>
                        ) : (
                          <div key={seg.key} className="flex items-center justify-between gap-3">
                            {content}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-4">
                <div className="flex-1 rounded-2xl bg-accent-5 p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold">{t("Monthly Reward Trend", "月度奖励趋势")}</h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-accent-50">
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: FEE_COLOR }}
                        />
                        {t("Fees", "手续费")}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: INC_LIGHT_COLOR }}
                        />
                        {t("Incentives", "激励")}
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

                <div className="flex-1 rounded-2xl bg-accent-5 p-5">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold">{t("Monthly APR Trend", "月度 APR 趋势")}</h2>
                    <span className="text-[10px] text-accent-50">
                      {ledger.yearApr != null ? t(`Year ${fmtApr(ledger.yearApr)}`, `全年 ${fmtApr(ledger.yearApr)}`) : t("APR", "年化收益率")}
                    </span>
                  </div>
                  <div className="mt-3">
                    <AprTrend
                      months={monthAprSeries}
                      selectedKey={monthKey}
                      onSelect={setMonthKey}
                    />
                  </div>
                </div>
              </div>
            </section>

            <section className="mt-6 grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold tracking-tight">
                      {t(`${activeMonthLabel} Allocation Details`, `${activeMonthLabel} 分配详情`)}
                    </h2>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-accent-50">
                      <span>{monthKey} · {t("Click a month bar to switch", "点击月份柱状图切换")}</span>
                      {selected?.month.coarse && (
                        <span
                          title={t(
                            "Fewer than 3 global checkpoints in this month; weight attribution is imprecise",
                            "本月全局检查点少于 3 个；权重归属不够精确",
                          )}
                          className="rounded bg-accent-10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-accent-50"
                        >
                          {t("Low precision", "精度较低")}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {monthNfts.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-accent-20 py-16 text-center text-sm text-accent-50">
                    {t(`${monthKey} No data`, `${monthKey} 无数据`)}
                  </div>
                ) : (
                  <>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {monthNfts.map(({ nft }) => (
                        <NftCard
                          key={nft.tokenId}
                          nft={nft}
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
                              {t(`#${selected.nft.tokenId} Allocation Details`, `#${selected.nft.tokenId} 分配详情`)}
                            </h3>
                            {selected.nft.held === true && <Badge tone="muted">{t("Held", "持有中")}</Badge>}
                          </div>
                        </div>

                        <div className="mt-5">
                          <h4 className="text-xs font-semibold">{t("Summary", "汇总")}</h4>
                          <div className="mt-2">
                            <SummaryTable
                              month={selected.month}
                              apr={selected.month.apr ?? null}
                            />
                          </div>
                        </div>

                        <div className="mt-5">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-semibold">{t("Pool Reward Ranking", "池子奖励排名")}</h4>
                            <span className="text-[10px] text-accent-50">{t("Sorted by rewards", "按奖励排序")}</span>
                          </div>
                          <div className="mt-3">
                            <PoolBars pools={selected.month.pools} />
                          </div>
                        </div>

                        <div className="mt-5">
                          <h4 className="text-xs font-semibold">{t("Pools", "池子")}</h4>
                          <div className="mt-2">
                            <PoolTable pools={selected.month.pools} />
                          </div>
                        </div>

                        <div className="mt-5">
                          <div className="flex items-center justify-between gap-3">
                            <h4 className="text-xs font-semibold">{t("Token Composition", "代币构成")}</h4>
                            {(() => {
                              const unpriced = selected.month.totals.filter(
                                (t) => t.usdc == null,
                              ).length;
                              const allUnpriced =
                                selected.month.totals.length > 0 &&
                                unpriced === selected.month.totals.length;
                              const total = selected.month.totals.reduce(
                                (s, t) => s + (t.usdc ?? 0),
                                0,
                              );
                              return (
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-semibold tabular-nums">
                                    {selected.month.totals.length === 0 || allUnpriced
                                      ? "—"
                                      : fmtUsdc(total)}
                                  </span>
                                  {unpriced > 0 && (
                                    <span className="rounded-full bg-amber-50/15 px-2 py-0.5 text-[10px] font-medium text-amber-50">
                                      {t(`${unpriced} unpriced`, `${unpriced} 未定价`)}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                          <div className="mt-2">
                            <TokenComposition totals={selected.month.totals} />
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
                    <h2 className="text-sm font-semibold">{t("Months", "月份")}</h2>
                    <span className="text-[10px] text-accent-50">{ledger.year}</span>
                  </div>
                  <nav className="mt-3 grid grid-cols-2 gap-1.5">
                    {months.map((m) => {
                      const active = m.key === monthKey;
                      const has = ledger.nfts.some((nft) => {
                        const rec = nft.months[m.key];
                        return Boolean(
                          rec &&
                            ((rec.poolCount ?? rec.pools.length) > 0 ||
                              rec.totalUsdc > 0),
                        );
                      });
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
                </div>
              </aside>
            </section>
          </>
        )}
      </div>

      <Modal
        open={otherOpen}
        title={t("Other tokens", "其他代币")}
        onClose={() => setOtherOpen(false)}
      >
        <div className="max-h-[60vh] space-y-2.5 overflow-y-auto overscroll-contain pr-1">
          {yearPricedTokens.slice(8).map((t, i) => (
            <div key={`${t.symbol}:${i}`}>
              <div className="flex items-center justify-between gap-3 text-[11px]">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: OTHER_COLOR }}
                  />
                  <span className="truncate font-medium">{t.symbol}</span>
                  <span className="shrink-0 rounded bg-accent-10 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-accent-50">
                    {(t.chain ?? "").toUpperCase()}
                  </span>
                  <span className="shrink-0 tabular-nums text-accent-50">
                    {fmtAmount(t.amount)}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums text-accent-50">
                  {t.usdc == null ? "—" : fmtUsdc(t.usdc)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </Modal>

      <SupportModal
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
      />
    </div>
  );
}
