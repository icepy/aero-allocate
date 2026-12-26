"use client";

import type { ReactNode } from "react";
import { fmtUsdc, type TokenAmount } from "@/lib/format";

export type Pool = {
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

export type MonthData = {
  coarse: boolean;
  idlePower: string;
  assignedAvg: string;
  pools: Pool[];
  totals: TokenAmount[];
  totalUsdc: number;
};

export type NftData = {
  tokenId: string;
  held: boolean | null;
  claimed: boolean;
  verified: boolean;
  suspect: boolean;
  contractTotalUnclaimed: { token: string; symbol: string; amount: string; chain?: string }[];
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
