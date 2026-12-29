"use client";

import type { ReactNode } from "react";
import type { TokenAmount } from "@/lib/format";
import { useT } from "@/lib/i18n";

export type Pool = {
  chain: string;
  chainId: number;
  gauge: string;
  pool: string;
  symbol: string;
  vrm: string;
  weight: string;
  shareOfMonth: number;
  accruedFees: TokenAmount[];
  accruedIncentives: TokenAmount[];
};

export type MonthData = {
  coarse: boolean;
  idlePower: string;
  assignedAvg: string;
  apr: number | null;
  lockedAvg: string;
  lockedFallback: boolean;
  poolCount: number;
  pools: Pool[];
  totals: TokenAmount[];
  totalUsdc: number;
};

export type NftData = {
  tokenId: string;
  held: boolean | null;
  yearTotals: TokenAmount[];
  months: Record<string, MonthData>;
};

export function powerNum(raw: string | undefined) {
  try {
    return Number(BigInt(raw || "0")) / 1e18;
  } catch {
    return 0;
  }
}

export function truncate6(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.trunc(value * 1e6) / 1e6;
}

export function fmtPower6(raw: string | undefined) {
  return truncate6(powerNum(raw)).toLocaleString("en-US", {
    maximumFractionDigits: 6,
  });
}

export function fmtNum6(value: number) {
  return truncate6(value).toLocaleString("en-US", {
    maximumFractionDigits: 6,
  });
}

export function Badge({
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

export function NftCard({
  nft,
  active,
  onSelect,
}: {
  nft: NftData;
  active: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-left text-sm font-semibold transition-colors ${
        active ? "bg-brand-5 ring-1 ring-brand-40" : "bg-accent-5 hover:bg-accent-10"
      }`}
    >
      <span>#{nft.tokenId}</span>
      {nft.held === true && <Badge tone="muted">{t("Held", "持有")}</Badge>}
    </button>
  );
}
