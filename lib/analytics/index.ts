import type {
  LedgerFile,
  MonthOut,
  NftOut,
  PoolOut,
  TokenAmount,
} from "../ledger/engine";

export const ANALYTICS_SCHEMA_VERSION = 1 as const;
export const LAUNCH_TS = Math.floor(Date.UTC(2026, 9, 21) / 1000); // 1792540800 (2026-10-21T00:00:00Z)
export const DAY_SECS = 86_400;
export const HOLDING_TOLERANCE_SECS = 60;

export type MonthStatus = "pre_launch" | "inactive" | "partial" | "full";
export type PartialReason =
  | "protocol_launch"
  | "sync_cutoff"
  | "nft_partial_holding";
export type PrincipalSource = "ve_archive" | "vrm_fallback" | "none";

export interface UnpricedTokenItem {
  tokenKey: string;
  chain: string;
  token: string;
  symbol: string;
  amount: string;
  decimals: number | null;
  reason: "missing_price" | "missing_decimals" | "missing_both";
  sourceKinds: ("fee" | "incentive")[];
  months: string[];
  poolUids: string[];
}

export interface RewardAmountSummary {
  pricedUsdc: number;
  pricedFeesUsdc: number;
  pricedIncentivesUsdc: number;
  pricedFeeShare: number | null;
  pricedIncentiveShare: number | null;
  valuationComplete: boolean;
  hasUnpriced: boolean;
  unpricedTokenCount: number;
  unpricedByKind: {
    fee: number;
    incentive: number;
  };
}

export interface MonthlyPerformanceRow {
  month: string;
  status: MonthStatus;
  partialReasons: PartialReason[];
  windowStart: number;
  windowEnd: number;
  windowSecs: number;
  elapsedSecs: number;
  calendarSecs: number;
  activeDays: number;
  elapsedDays: number;
  calendarDays: number;
  observationCoverageRatio: number;
  holdingCoverageRatio: number;
  lowSample: boolean;
  coarse: boolean;
  principalSource: PrincipalSource;
  lockedFallback: boolean;
  lockedAvg: string;
  principalUsd: number | null;
  rewards: RewardAmountSummary;
  dailyUsdc: number | null;
  apr: number | null;
  mom: {
    prevMonth: string | null;
    prevMonthStatus: MonthStatus | null;
    totalUsdcDiff: number | null;
    dailyUsdcDiff: number | null;
    dailyUsdcPct: number | null;
    aprDiffPp: number | null;
  };
  unpricedTokenKeys: string[];
}

export interface MonthlyAllocationRow {
  month: string;
  status: MonthStatus;
  coarse: boolean;
  assignedAvg: string;
  idlePower: string;
  lockedAvg: string;
  utilizationReliable: boolean;
  utilizationRate: number | null;
  poolCount: number;
  rewardingPoolCount: number;
  zeroRewardPoolCount: number;
  chains: {
    chain: string;
    poolCount: number;
    weight: string;
    allocationShare: number | null;
  }[];
}

export interface PoolRef {
  poolUid: string;
  chain: string;
  gauge: string;
  pool: string;
  symbol: string;
  weight?: string;
  allocationShare?: number | null;
}

export interface MonthTransition {
  fromMonth: string;
  toMonth: string;
  prevPoolCount: number;
  currPoolCount: number;
  retainedPools: PoolRef[];
  enteredPools: PoolRef[];
  exitedPools: PoolRef[];
  persistenceRate: number | null;
  turnover?: number | null;
  enteredChains: string[];
  exitedChains: string[];
}

export interface ChainAttributionRow {
  chain: string;
  activeMonths: string[];
  uniquePoolCount: number;
  rewards: RewardAmountSummary;
  rewardShare: number | null;
  yearAllocationShare: number | null;
  shareGapPp: number | null;
  shareGapIncomplete: boolean;
}

export interface PoolAttributionRow {
  poolUid: string;
  chain: string;
  chainId: number;
  gauge: string;
  pool: string;
  symbol: string;
  activeMonths: string[];
  persistenceRatio: number | null;
  rewards: RewardAmountSummary;
  rewardShare: number | null;
  yearAllocationShare: number | null;
  shareGapPp: number | null;
  shareGapIncomplete: boolean;
  monthlyBreakdown: {
    month: string;
    weight: string;
    allocationShare: number | null;
    pricedUsdc: number;
    pricedFeesUsdc: number;
    pricedIncentivesUsdc: number;
    rewardShare: number | null;
    hasUnpriced: boolean;
    unpricedSymbols: string[];
  }[];
}

export interface TokenAttributionRow {
  tokenKey: string;
  chain: string;
  token: string;
  symbol: string;
  amount: string;
  decimals: number | null;
  price: number | null;
  priceTs: number;
  usdc: number | null;
  rewardShare: number | null;
  isUnpriced: boolean;
}

export interface ConcentrationMetrics {
  pricedPoolCount: number;
  totalPoolCount: number;
  top1Share: number | null;
  top3Share: number | null;
  top5Share: number | null;
  effectiveK: { top1: number; top3: number; top5: number };
  topPools: {
    poolUid: string;
    symbol: string;
    chain: string;
    pricedUsdc: number;
    rewardShare: number;
  }[];
}

export type InsightType =
  | "best_performing_month"
  | "top_reward_pool"
  | "chain_concentration"
  | "pool_concentration"
  | "allocation_shift"
  | "reward_decline"
  | "unpriced_rewards"
  | "data_quality_notice"
  | "reward_composition_shift";

export type InsightSeverity = "info" | "warning" | "highlight";

export interface AnalyticsInsight {
  id: string;
  type: InsightType;
  severity: InsightSeverity;
  title: string;
  description: string;
  period: string;
  metrics: Record<string, number | string | boolean | null>;
  evidence: {
    sourceFields: string[];
    refs?: string[];
    caveats?: string[];
  };
}

export interface NftAnalyticsReport {
  analyticsVersion: typeof ANALYTICS_SCHEMA_VERSION;
  source: {
    ledgerVersion: number;
    year: number;
    tokenId: string;
    held: boolean | null;
    generatedAt: string;
    syncTs: number | null;
    effectiveSyncTs: number;
    launchTs: number;
    aeroPrice: number | null;
    aeroPriceTs: number;
    valuationBasis: "current_spot_price";
    caveats: string[];
    coverage: {
      totalChains: number;
      okChains: number;
      failedChains: { chain: string; error?: string }[];
    };
  };
  overview: {
    activeMonthsCount: number;
    fullMonthsCount: number;
    partialMonthsCount: number;
    preLaunchMonthsCount: number;
    totalActiveDays: number;
    rewards: RewardAmountSummary;
    yearApr: number | null;
    yearAprUnavailableReason:
      | "missing_aero_price"
      | "no_active_months"
      | "insufficient_active_days"
      | null;
    avgDailyUsdc: number | null;
    latestActiveMonth: string | null;
    latestPrincipalUsd: number | null;
    latestLockedAero: string | null;
    latestPrincipalSource: PrincipalSource;
    principalSourcesUsed: PrincipalSource[];
    hasFallbackPrincipal: boolean;
    hasCoarseMonths: boolean;
    uniqueChainsCount: number;
    uniquePoolsCount: number;
    unpricedTokens: UnpricedTokenItem[];
  };
  rewardPerformance: {
    monthly: MonthlyPerformanceRow[];
    stability: {
      status: "ok" | "insufficient_months";
      eligibleMonths: string[];
      meanDailyUsdc: number | null;
      stdDailyUsdc: number | null;
      cv: number | null;
      minDailyUsdc: number | null;
      maxDailyUsdc: number | null;
      minMaxRatio: number | null;
    };
  };
  allocationHistory: {
    monthly: MonthlyAllocationRow[];
    transitions: MonthTransition[];
  };
  rewardAttribution: {
    byChain: ChainAttributionRow[];
    byPool: PoolAttributionRow[];
    byToken: TokenAttributionRow[];
    concentration: {
      year: ConcentrationMetrics;
      monthly: Record<string, ConcentrationMetrics>;
    };
  };
  insights: AnalyticsInsight[];
}

// ---------- 纯数值与标识工具 ----------

export function bigIntRatio(
  num: bigint,
  den: bigint,
  scale = 1_000_000n,
): number | null {
  if (den <= 0n) return null;
  return Number((num * scale) / den) / Number(scale);
}

export function poolUid(chain: string, gauge: string): string {
  return `${chain}:${gauge.toLowerCase()}`;
}

export function tokenKey(chain: string, token: string): string {
  return `${chain}:${token.toLowerCase()}`;
}

function toBigInt(raw: string | undefined | null): bigint {
  if (!raw) return 0n;
  try {
    return BigInt(raw);
  } catch {
    return 0n;
  }
}

function sumPriced(items: TokenAmount[]): number {
  let sum = 0;
  for (const t of items) {
    if (t.usdc != null && Number.isFinite(t.usdc)) sum += t.usdc;
  }
  return sum;
}

function unpricedReason(
  t: TokenAmount,
): "missing_price" | "missing_decimals" | "missing_both" {
  if (t.price == null && t.decimals == null) return "missing_both";
  if (t.price == null) return "missing_price";
  return "missing_decimals";
}

function makeRewardSummary(
  pricedFeesUsdc: number,
  pricedIncentivesUsdc: number,
  unpricedFeeKeys: Set<string>,
  unpricedIncKeys: Set<string>,
): RewardAmountSummary {
  const pricedUsdc = pricedFeesUsdc + pricedIncentivesUsdc;
  const allUnpriced = new Set<string>([...unpricedFeeKeys, ...unpricedIncKeys]);
  const unpricedTokenCount = allUnpriced.size;
  const hasUnpriced = unpricedTokenCount > 0;
  return {
    pricedUsdc,
    pricedFeesUsdc,
    pricedIncentivesUsdc,
    pricedFeeShare: pricedUsdc > 0 ? pricedFeesUsdc / pricedUsdc : null,
    pricedIncentiveShare:
      pricedUsdc > 0 ? pricedIncentivesUsdc / pricedUsdc : null,
    valuationComplete: !hasUnpriced,
    hasUnpriced,
    unpricedTokenCount,
    unpricedByKind: {
      fee: unpricedFeeKeys.size,
      incentive: unpricedIncKeys.size,
    },
  };
}

function monthBounds(year: number, monthIndex0: number) {
  const start = Math.floor(Date.UTC(year, monthIndex0, 1) / 1000);
  const end = Math.floor(Date.UTC(year, monthIndex0 + 1, 1) / 1000);
  return { start, end, calendarSecs: end - start };
}

function resolveEffectiveSyncTs(ledger: LedgerFile): {
  effectiveSyncTs: number;
  missingSyncTs: boolean;
} {
  if (typeof ledger.syncTs === "number" && Number.isFinite(ledger.syncTs)) {
    return { effectiveSyncTs: ledger.syncTs, missingSyncTs: false };
  }
  const parsed = Date.parse(ledger.generatedAt);
  if (Number.isFinite(parsed)) {
    return {
      effectiveSyncTs: Math.floor(parsed / 1000),
      missingSyncTs: true,
    };
  }
  return {
    effectiveSyncTs: Math.floor(Date.UTC(ledger.year + 1, 0, 1) / 1000),
    missingSyncTs: true,
  };
}

function emptyMonth(): MonthOut {
  return {
    coarse: false,
    idlePower: "0",
    assignedAvg: "0",
    apr: 0,
    lockedAvg: "0",
    lockedFallback: false,
    poolCount: 0,
    pools: [],
    totals: [],
    totalUsdc: 0,
    windowStart: 0,
    windowEnd: 0,
    windowSecs: 0,
    principalUsd: 0,
    principalSource: "none",
  };
}

export function classifyMonth(
  year: number,
  monthKey: string,
  mo: MonthOut,
  effectiveSyncTs: number,
) {
  const monthNum = Number(monthKey.slice(5, 7));
  const { start, end, calendarSecs } = monthBounds(year, monthNum - 1);
  const effStart = Math.max(start, LAUNCH_TS);
  const effEnd = Math.min(end, effectiveSyncTs);
  const elapsedSecs = Math.max(0, effEnd - effStart);
  const windowSecs = mo.windowSecs ?? 0;

  const observationCoverageRatio =
    calendarSecs > 0 ? elapsedSecs / calendarSecs : 0;
  const holdingCoverageRatio = elapsedSecs > 0 ? windowSecs / elapsedSecs : 0;

  if (end <= LAUNCH_TS) {
    return {
      status: "pre_launch" as MonthStatus,
      partialReasons: [] as PartialReason[],
      calendarSecs,
      elapsedSecs,
      windowSecs,
      observationCoverageRatio,
      holdingCoverageRatio,
    };
  }

  if (windowSecs === 0 && mo.poolCount === 0 && mo.totalUsdc === 0) {
    return {
      status: "inactive" as MonthStatus,
      partialReasons: [] as PartialReason[],
      calendarSecs,
      elapsedSecs,
      windowSecs,
      observationCoverageRatio,
      holdingCoverageRatio,
    };
  }

  const partialReasons: PartialReason[] = [];
  if (start < LAUNCH_TS && end > LAUNCH_TS) {
    partialReasons.push("protocol_launch");
  }
  if (effectiveSyncTs < end && start < effectiveSyncTs) {
    partialReasons.push("sync_cutoff");
  }
  if (
    elapsedSecs > 0 &&
    windowSecs > 0 &&
    elapsedSecs - windowSecs > HOLDING_TOLERANCE_SECS
  ) {
    partialReasons.push("nft_partial_holding");
  }

  const status: MonthStatus = partialReasons.length > 0 ? "partial" : "full";
  return {
    status,
    partialReasons,
    calendarSecs,
    elapsedSecs,
    windowSecs,
    observationCoverageRatio,
    holdingCoverageRatio,
  };
}

function buildConcentration(
  poolEntries: {
    poolUid: string;
    symbol: string;
    chain: string;
    pricedUsdc: number;
  }[],
  totalPoolCount: number,
): ConcentrationMetrics {
  const priced = poolEntries
    .filter((p) => p.pricedUsdc > 0)
    .sort((a, b) => b.pricedUsdc - a.pricedUsdc);
  const pricedPoolCount = priced.length;
  const totalPriced = priced.reduce((s, p) => s + p.pricedUsdc, 0);

  if (pricedPoolCount === 0 || totalPriced <= 0) {
    return {
      pricedPoolCount: 0,
      totalPoolCount,
      top1Share: null,
      top3Share: null,
      top5Share: null,
      effectiveK: { top1: 0, top3: 0, top5: 0 },
      topPools: [],
    };
  }

  const shareAt = (k: number) => {
    const n = Math.min(k, pricedPoolCount);
    const sum = priced.slice(0, n).reduce((s, p) => s + p.pricedUsdc, 0);
    return sum / totalPriced;
  };

  return {
    pricedPoolCount,
    totalPoolCount,
    top1Share: shareAt(1),
    top3Share: shareAt(3),
    top5Share: shareAt(5),
    effectiveK: {
      top1: Math.min(1, pricedPoolCount),
      top3: Math.min(3, pricedPoolCount),
      top5: Math.min(5, pricedPoolCount),
    },
    topPools: priced.slice(0, 5).map((p) => ({
      poolUid: p.poolUid,
      symbol: p.symbol,
      chain: p.chain,
      pricedUsdc: p.pricedUsdc,
      rewardShare: p.pricedUsdc / totalPriced,
    })),
  };
}

// ---------- Insights 规则引擎 ----------

function buildInsights(report: Omit<NftAnalyticsReport, "insights">): AnalyticsInsight[] {
  const insights: AnalyticsInsight[] = [];
  const tid = report.source.tokenId;
  const nftPath = `nfts[tokenId=${tid}]`;
  const activePerf = report.rewardPerformance.monthly.filter(
    (m) => m.status === "partial" || m.status === "full",
  );
  const activeAlloc = report.allocationHistory.monthly.filter(
    (m) => m.status === "partial" || m.status === "full",
  );

  // 1. best_performing_month
  const pricedActive = activePerf.filter((m) => m.rewards.pricedUsdc > 0);
  if (pricedActive.length > 0) {
    const bestTotal = [...pricedActive].sort(
      (a, b) => b.rewards.pricedUsdc - a.rewards.pricedUsdc,
    )[0]!;
    const withDaily = pricedActive.filter((m) => m.dailyUsdc != null);
    const bestDaily =
      withDaily.length > 0
        ? [...withDaily].sort((a, b) => (b.dailyUsdc ?? 0) - (a.dailyUsdc ?? 0))[0]!
        : bestTotal;

    const sameMonth = bestTotal.month === bestDaily.month;
    const caveats: string[] = [];
    if (bestDaily.status === "partial") {
      caveats.push(
        `${bestDaily.month} is a partial month (${bestDaily.activeDays.toFixed(2)} active days: ${bestDaily.partialReasons.join(", ")})`,
      );
    }
    if (bestTotal.status === "partial") {
      caveats.push(
        `${bestTotal.month} is a partial month (${bestTotal.activeDays.toFixed(2)} active days)`,
      );
    }

    insights.push({
      id: `best_performing_month:${report.source.year}`,
      type: "best_performing_month",
      severity: "highlight",
      title: sameMonth
        ? `Best Performing Month: ${bestTotal.month}`
        : `Highest Total (${bestTotal.month}) vs Highest Daily Rate (${bestDaily.month})`,
      description: sameMonth
        ? `${bestTotal.month} led in both total priced rewards ($${bestTotal.rewards.pricedUsdc.toFixed(2)}) and daily rate ($${(bestDaily.dailyUsdc ?? 0).toFixed(2)}/day over ${bestTotal.activeDays.toFixed(1)} active days).`
        : `${bestTotal.month} recorded the highest total priced rewards ($${bestTotal.rewards.pricedUsdc.toFixed(2)} over ${bestTotal.activeDays.toFixed(1)} days), while ${bestDaily.month} had the highest daily rate ($${(bestDaily.dailyUsdc ?? 0).toFixed(2)}/day over ${bestDaily.activeDays.toFixed(1)} days).`,
      period: String(report.source.year),
      metrics: {
        bestTotalMonth: bestTotal.month,
        bestTotalUsdc: bestTotal.rewards.pricedUsdc,
        bestTotalActiveDays: bestTotal.activeDays,
        bestDailyMonth: bestDaily.month,
        bestDailyUsdc: bestDaily.dailyUsdc,
        bestDailyActiveDays: bestDaily.activeDays,
      },
      evidence: {
        sourceFields: [
          `${nftPath}.months['${bestTotal.month}'].totalUsdc`,
          `${nftPath}.months['${bestDaily.month}'].totalUsdc`,
          `${nftPath}.months['${bestDaily.month}'].windowSecs`,
        ],
        caveats: caveats.length ? caveats : undefined,
      },
    });
  }

  // 2. top_reward_pool
  const topPool = report.rewardAttribution.byPool.find(
    (p) => p.rewards.pricedUsdc > 0,
  );
  if (topPool) {
    const sharePct = ((topPool.rewardShare ?? 0) * 100).toFixed(2);
    const allocPct =
      topPool.yearAllocationShare != null
        ? `${(topPool.yearAllocationShare * 100).toFixed(2)}%`
        : "N/A";
    insights.push({
      id: `top_reward_pool:${report.source.year}`,
      type: "top_reward_pool",
      severity: "highlight",
      title: `Top Reward Pool: ${topPool.symbol} (${topPool.chain.toUpperCase()})`,
      description: `${topPool.symbol} on ${topPool.chain.toUpperCase()} generated $${topPool.rewards.pricedUsdc.toFixed(2)} (${sharePct}% of priced rewards) across ${topPool.activeMonths.length} active month(s), with ${allocPct} time-weighted allocation share.`,
      period: String(report.source.year),
      metrics: {
        poolUid: topPool.poolUid,
        pricedUsdc: topPool.rewards.pricedUsdc,
        rewardShare: topPool.rewardShare,
        yearAllocationShare: topPool.yearAllocationShare,
        activeMonthsCount: topPool.activeMonths.length,
      },
      evidence: {
        sourceFields: [
          `${nftPath}.months[*].pools[uid=${topPool.poolUid}].accruedFees`,
          `${nftPath}.months[*].pools[uid=${topPool.poolUid}].accruedIncentives`,
        ],
        refs: [topPool.poolUid],
        caveats: topPool.shareGapIncomplete
          ? ["Contains or co-exists with unpriced tokens; priced USD only."]
          : undefined,
      },
    });
  }

  // 3. chain_concentration (check latest active month first, then full year)
  const latestAlloc = activeAlloc[activeAlloc.length - 1];
  const latestMonthChain = latestAlloc
    ? [...latestAlloc.chains].sort(
        (a, b) => (b.allocationShare ?? 0) - (a.allocationShare ?? 0),
      )[0]
    : undefined;
  const topYearChain = [...report.rewardAttribution.byChain].sort(
    (a, b) =>
      Math.max(b.yearAllocationShare ?? 0, b.rewardShare ?? 0) -
      Math.max(a.yearAllocationShare ?? 0, a.rewardShare ?? 0),
  )[0];

  if (latestAlloc && latestMonthChain && (latestMonthChain.allocationShare ?? 0) >= 0.7) {
    const share = latestMonthChain.allocationShare!;
    insights.push({
      id: `chain_concentration:${latestAlloc.month}`,
      type: "chain_concentration",
      severity: share >= 0.9 ? "warning" : "info",
      title: `High Chain Concentration in ${latestAlloc.month}: ${latestMonthChain.chain.toUpperCase()}`,
      description: `In ${latestAlloc.month}, ${(share * 100).toFixed(2)}% of assigned voting power was allocated on ${latestMonthChain.chain.toUpperCase()} (${latestMonthChain.poolCount} pools).`,
      period: latestAlloc.month,
      metrics: {
        chain: latestMonthChain.chain,
        allocationShare: share,
        poolCount: latestMonthChain.poolCount,
      },
      evidence: {
        sourceFields: [`${nftPath}.months['${latestAlloc.month}'].pools[*].weight`],
        refs: [latestMonthChain.chain],
      },
    });
  } else if (
    topYearChain &&
    Math.max(topYearChain.yearAllocationShare ?? 0, topYearChain.rewardShare ?? 0) >= 0.7
  ) {
    const maxShare = Math.max(
      topYearChain.yearAllocationShare ?? 0,
      topYearChain.rewardShare ?? 0,
    );
    insights.push({
      id: `chain_concentration:${report.source.year}`,
      type: "chain_concentration",
      severity: maxShare >= 0.9 ? "warning" : "info",
      title: `Annual Chain Concentration: ${topYearChain.chain.toUpperCase()}`,
      description: `Across ${report.source.year}, ${topYearChain.chain.toUpperCase()} accounted for ${((topYearChain.yearAllocationShare ?? 0) * 100).toFixed(2)}% of time-weighted allocation and ${((topYearChain.rewardShare ?? 0) * 100).toFixed(2)}% of priced rewards.`,
      period: String(report.source.year),
      metrics: {
        chain: topYearChain.chain,
        yearAllocationShare: topYearChain.yearAllocationShare,
        rewardShare: topYearChain.rewardShare,
      },
      evidence: {
        sourceFields: [`${nftPath}.months[*].pools[*].weight`],
        refs: [topYearChain.chain],
      },
    });
  }

  // 4. pool_concentration
  const checkConc = (period: string, c: ConcentrationMetrics) => {
    if (c.pricedPoolCount < 4) return;
    const top1 = c.top1Share ?? 0;
    const top3 = c.top3Share ?? 0;
    if (top1 >= 0.35 || top3 >= 0.65) {
      insights.push({
        id: `pool_concentration:${period}`,
        type: "pool_concentration",
        severity: top1 >= 0.5 ? "warning" : "info",
        title: `Concentrated Pool Rewards (${period})`,
        description: `Top 1 pool generated ${(top1 * 100).toFixed(2)}% and Top 3 pools generated ${(top3 * 100).toFixed(2)}% of priced rewards across ${c.pricedPoolCount} rewarding pools.`,
        period,
        metrics: {
          top1Share: c.top1Share,
          top3Share: c.top3Share,
          top5Share: c.top5Share,
          pricedPoolCount: c.pricedPoolCount,
        },
        evidence: {
          sourceFields: [`${nftPath}.months[*].pools[*].accruedFees`],
          refs: c.topPools.slice(0, 3).map((p) => p.poolUid),
        },
      });
    }
  };
  if (latestAlloc) {
    const latestConc = report.rewardAttribution.concentration.monthly[latestAlloc.month];
    if (latestConc) checkConc(latestAlloc.month, latestConc);
  }
  if (!insights.some((i) => i.type === "pool_concentration")) {
    checkConc(String(report.source.year), report.rewardAttribution.concentration.year);
  }

  // 5. allocation_shift (merged pool_entry_exit + allocation_changes)
  const latestTransition =
    report.allocationHistory.transitions[
      report.allocationHistory.transitions.length - 1
    ];
  if (
    latestTransition &&
    (latestTransition.enteredPools.length > 0 ||
      latestTransition.exitedPools.length > 0 ||
      latestTransition.enteredChains.length > 0 ||
      latestTransition.exitedChains.length > 0)
  ) {
    const chainNote =
      latestTransition.exitedChains.length > 0 || latestTransition.enteredChains.length > 0
        ? ` Chains entered: ${latestTransition.enteredChains.join(", ") || "none"}; exited: ${latestTransition.exitedChains.join(", ") || "none"}.`
        : "";
    insights.push({
      id: `allocation_shift:${latestTransition.fromMonth}..${latestTransition.toMonth}`,
      type: "allocation_shift",
      severity: "info",
      title: `Allocation Shift: ${latestTransition.fromMonth} → ${latestTransition.toMonth}`,
      description: `Between monthly snapshots ${latestTransition.fromMonth} and ${latestTransition.toMonth}, ${latestTransition.enteredPools.length} pool(s) entered, ${latestTransition.exitedPools.length} exited, and ${latestTransition.retainedPools.length} remained.${chainNote}`,
      period: `${latestTransition.fromMonth}..${latestTransition.toMonth}`,
      metrics: {
        enteredPoolCount: latestTransition.enteredPools.length,
        exitedPoolCount: latestTransition.exitedPools.length,
        retainedPoolCount: latestTransition.retainedPools.length,
        persistenceRate: latestTransition.persistenceRate,
        turnover: latestTransition.turnover ?? null,
      },
      evidence: {
        sourceFields: [
          `${nftPath}.months['${latestTransition.fromMonth}'].pools`,
          `${nftPath}.months['${latestTransition.toMonth}'].pools`,
        ],
        refs: [
          ...latestTransition.enteredChains,
          ...latestTransition.exitedChains,
        ],
        caveats: [
          "Derived from monthly snapshot sets; exact intra-month rebalancing timestamps are unknown.",
        ],
      },
    });
  }

  // 6. reward_decline (check latest active transition)
  const latestPerf = activePerf[activePerf.length - 1];
  if (latestPerf && latestPerf.mom.prevMonth) {
    const prevPerf = activePerf.find((m) => m.month === latestPerf.mom.prevMonth);
    const dailyPct = latestPerf.mom.dailyUsdcPct;
    const aprDiff = latestPerf.mom.aprDiffPp;
    const declined =
      (dailyPct != null && dailyPct <= -0.2) ||
      (aprDiff != null && aprDiff <= -5);

    if (declined && prevPerf) {
      const reliableWindow =
        latestPerf.activeDays >= 5 && prevPerf.activeDays >= 5;
      insights.push({
        id: `reward_decline:${latestPerf.month}`,
        type: "reward_decline",
        severity: reliableWindow ? "warning" : "info",
        title: `Reward Rate Decline in ${latestPerf.month}`,
        description: `From ${prevPerf.month} to ${latestPerf.month}, daily priced rewards changed from $${(prevPerf.dailyUsdc ?? 0).toFixed(2)}/day to $${(latestPerf.dailyUsdc ?? 0).toFixed(2)}/day (${dailyPct != null ? `${(dailyPct * 100).toFixed(1)}%` : "N/A"}), and monthly APR moved from ${prevPerf.apr != null ? `${prevPerf.apr.toFixed(2)}%` : "N/A"} to ${latestPerf.apr != null ? `${latestPerf.apr.toFixed(2)}%` : "N/A"} (${aprDiff != null ? `${aprDiff.toFixed(2)}pp` : "N/A"}).`,
        period: `${prevPerf.month}..${latestPerf.month}`,
        metrics: {
          prevDailyUsdc: prevPerf.dailyUsdc,
          currDailyUsdc: latestPerf.dailyUsdc,
          dailyUsdcPct: dailyPct,
          prevApr: prevPerf.apr,
          currApr: latestPerf.apr,
          aprDiffPp: aprDiff,
        },
        evidence: {
          sourceFields: [
            `${nftPath}.months['${prevPerf.month}'].totalUsdc`,
            `${nftPath}.months['${latestPerf.month}'].totalUsdc`,
            `${nftPath}.months['${prevPerf.month}'].apr`,
            `${nftPath}.months['${latestPerf.month}'].apr`,
          ],
          caveats: reliableWindow
            ? undefined
            : ["low_sample_window: at least one compared month has fewer than 5 active days."],
        },
      });
    }
  }

  // 7. unpriced_rewards
  if (report.overview.unpricedTokens.length > 0) {
    const items = report.overview.unpricedTokens;
    const summary = items
      .map((u) => `${u.amount} ${u.symbol} (${u.chain.toUpperCase()})`)
      .join(", ");
    insights.push({
      id: `unpriced_rewards:${report.source.year}`,
      type: "unpriced_rewards",
      severity: "warning",
      title: `${items.length} Unpriced Reward Token(s) Excluded from USD Totals`,
      description: `Unpriced token(s) detected: ${summary}. These amounts are excluded from USD reward totals and APR calculations.`,
      period: String(report.source.year),
      metrics: {
        unpricedTokenCount: items.length,
      },
      evidence: {
        sourceFields: [
          `${nftPath}.yearTotals`,
          ...items.flatMap((u) =>
            u.months.map((m) => `${nftPath}.months['${m}'].totals`),
          ),
        ],
        refs: items.map((u) => u.tokenKey),
      },
    });
  }

  // 8. data_quality_notice (only real data quality / observation cutoff issues)
  const failedChains = report.source.coverage.failedChains;
  const fallbackMonths = activePerf.filter(
    (m) => m.principalSource === "vrm_fallback",
  );
  const coarseMonths = activePerf.filter((m) => m.coarse);
  const syncCutoffMonths = activePerf.filter((m) =>
    m.partialReasons.includes("sync_cutoff"),
  );

  if (failedChains.length > 0) {
    insights.push({
      id: `data_quality_notice:coverage:${report.source.year}`,
      type: "data_quality_notice",
      severity: "warning",
      title: `Incomplete Chain Coverage (${failedChains.length} Chain(s) Failed)`,
      description: `Failed to scan ${failedChains.map((c) => c.chain.toUpperCase()).join(", ")}. Rewards and allocations on those chains are missing from this snapshot.`,
      period: String(report.source.year),
      metrics: {
        failedChainCount: failedChains.length,
        okChains: report.source.coverage.okChains,
        totalChains: report.source.coverage.totalChains,
      },
      evidence: {
        sourceFields: ["coverage"],
        refs: failedChains.map((c) => c.chain),
      },
    });
  }

  if (fallbackMonths.length > 0) {
    insights.push({
      id: `data_quality_notice:principal_fallback:${report.source.year}`,
      type: "data_quality_notice",
      severity: "warning",
      title: `Fallback Principal Used in ${fallbackMonths.length} Month(s)`,
      description: `Principal was estimated via VRM fallback (excluding idle power) in ${fallbackMonths.map((m) => m.month).join(", ")}, which may overstate monthly APR.`,
      period: fallbackMonths.map((m) => m.month).join(","),
      metrics: { fallbackMonthCount: fallbackMonths.length },
      evidence: {
        sourceFields: fallbackMonths.map(
          (m) => `${nftPath}.months['${m.month}'].principalSource`,
        ),
      },
    });
  }

  if (coarseMonths.length > 0 || syncCutoffMonths.length > 0) {
    const parts: string[] = [];
    if (coarseMonths.length > 0) {
      parts.push(
        `low checkpoint resolution (coarse) in ${coarseMonths.map((m) => m.month).join(", ")}`,
      );
    }
    if (syncCutoffMonths.length > 0) {
      parts.push(
        `sync timestamp cutoff in ${syncCutoffMonths.map((m) => `${m.month} (${(m.observationCoverageRatio * 100).toFixed(2)}% observed)`).join(", ")}`,
      );
    }
    insights.push({
      id: `data_quality_notice:resolution:${report.source.year}`,
      type: "data_quality_notice",
      severity: "info",
      title: "Observation & Resolution Boundaries",
      description: `Note: ${parts.join("; ")}.`,
      period: String(report.source.year),
      metrics: {
        coarseMonthCount: coarseMonths.length,
        syncCutoffMonthCount: syncCutoffMonths.length,
      },
      evidence: {
        sourceFields: [
          ...coarseMonths.map((m) => `${nftPath}.months['${m.month}'].coarse`),
          ...(syncCutoffMonths.length > 0 ? ["syncTs"] : []),
        ],
      },
    });
  }

  const order: Record<InsightSeverity, number> = {
    warning: 0,
    highlight: 1,
    info: 2,
  };
  return insights.sort((a, b) => order[a.severity] - order[b.severity]);
}

// ---------- 主入口 ----------

export function buildNftAnalytics(
  ledger: LedgerFile,
  tokenId: string,
): NftAnalyticsReport {
  const nft: NftOut | undefined = ledger.nfts.find(
    (n) => n.tokenId === tokenId,
  );
  if (!nft) {
    throw new Error(`NFT #${tokenId} not found in ledger snapshot (${ledger.year})`);
  }

  const { effectiveSyncTs, missingSyncTs } = resolveEffectiveSyncTs(ledger);
  const sourceCaveats: string[] = [];
  if (missingSyncTs) sourceCaveats.push("missing_sync_ts");
  if (ledger.aeroPrice == null) sourceCaveats.push("missing_aero_price");

  const monthKeys = Array.from(
    { length: 12 },
    (_, i) => `${ledger.year}-${String(i + 1).padStart(2, "0")}`,
  );

  // 1. 先从 pools 收集未估值代币的元数据（sourceKinds, months, poolUids），绝不累加 amount
  const unpricedMeta = new Map<
    string,
    {
      sourceKinds: Set<"fee" | "incentive">;
      months: Set<string>;
      poolUids: Set<string>;
    }
  >();
  const ensureUnpricedMeta = (k: string) => {
    let entry = unpricedMeta.get(k);
    if (!entry) {
      entry = {
        sourceKinds: new Set(),
        months: new Set(),
        poolUids: new Set(),
      };
      unpricedMeta.set(k, entry);
    }
    return entry;
  };

  for (const mKey of monthKeys) {
    const mo = nft.months[mKey];
    if (!mo) continue;
    for (const p of mo.pools) {
      const uid = poolUid(p.chain, p.gauge);
      for (const f of p.accruedFees) {
        if (f.usdc === null) {
          const m = ensureUnpricedMeta(tokenKey(f.chain, f.token));
          m.sourceKinds.add("fee");
          m.months.add(mKey);
          m.poolUids.add(uid);
        }
      }
      for (const inc of p.accruedIncentives) {
        if (inc.usdc === null) {
          const m = ensureUnpricedMeta(tokenKey(inc.chain, inc.token));
          m.sourceKinds.add("incentive");
          m.months.add(mKey);
          m.poolUids.add(uid);
        }
      }
    }
  }

  // 全年未估值代币主列表：数量唯一取自 nft.yearTotals
  const yearUnpricedTokens: UnpricedTokenItem[] = nft.yearTotals
    .filter((t) => t.usdc === null)
    .map((t) => {
      const k = tokenKey(t.chain, t.token);
      const meta = unpricedMeta.get(k);
      return {
        tokenKey: k,
        chain: t.chain,
        token: t.token,
        symbol: t.symbol,
        amount: t.amount,
        decimals: t.decimals,
        reason: unpricedReason(t),
        sourceKinds: meta ? [...meta.sourceKinds].sort() : [],
        months: meta ? [...meta.months].sort() : [],
        poolUids: meta ? [...meta.poolUids].sort() : [],
      };
    });

  // 2. 逐月计算 Performance / Allocation / 聚合中间态
  const monthlyPerf: MonthlyPerformanceRow[] = [];
  const monthlyAlloc: MonthlyAllocationRow[] = [];
  const monthlyConcentration: Record<string, ConcentrationMetrics> = {};

  let yearFeesUsdc = 0;
  let yearIncUsdc = 0;
  const yearUnpricedFeeKeys = new Set<string>();
  const yearUnpricedIncKeys = new Set<string>();

  let totalActiveSecs = 0;
  let eligibleAprUsdc = 0;
  let eligibleDollarDays = 0;
  let activeMonthsCount = 0;
  let fullMonthsCount = 0;
  let partialMonthsCount = 0;
  let preLaunchMonthsCount = 0;
  let hasFallbackPrincipal = false;
  let hasCoarseMonths = false;
  const principalSourcesSet = new Set<PrincipalSource>();

  // 跨月聚合容器
  const chainAgg = new Map<
    string,
    {
      activeMonths: Set<string>;
      pools: Set<string>;
      feesUsdc: number;
      incUsdc: number;
      unpricedFeeKeys: Set<string>;
      unpricedIncKeys: Set<string>;
      powerSecs: bigint;
    }
  >();

  const poolAgg = new Map<
    string,
    {
      chain: string;
      chainId: number;
      gauge: string;
      pool: string;
      symbol: string;
      activeMonths: string[];
      feesUsdc: number;
      incUsdc: number;
      unpricedFeeKeys: Set<string>;
      unpricedIncKeys: Set<string>;
      powerSecs: bigint;
      monthlyBreakdown: PoolAttributionRow["monthlyBreakdown"];
    }
  >();

  let totalYearPowerSecs = 0n;
  let prevActivePerf: MonthlyPerformanceRow | null = null;
  let prevActiveMonthKey: string | null = null;
  let prevActivePoolRefs: Map<string, PoolRef> | null = null;
  let prevActiveChains: Set<string> | null = null;
  const transitions: MonthTransition[] = [];

  for (const mKey of monthKeys) {
    const mo = nft.months[mKey] ?? emptyMonth();
    const cls = classifyMonth(ledger.year, mKey, mo, effectiveSyncTs);
    const isActive = cls.status === "partial" || cls.status === "full";

    if (cls.status === "pre_launch") preLaunchMonthsCount++;
    if (isActive) activeMonthsCount++;
    if (cls.status === "full") fullMonthsCount++;
    if (cls.status === "partial") partialMonthsCount++;

    const principalSource: PrincipalSource = mo.principalSource ?? "none";
    if (isActive) {
      totalActiveSecs += cls.windowSecs;
      principalSourcesSet.add(principalSource);
      if (principalSource === "vrm_fallback" || mo.lockedFallback) {
        hasFallbackPrincipal = true;
      }
      if (mo.coarse) hasCoarseMonths = true;
    }

    let monthFees = 0;
    let monthInc = 0;
    const monthUnpricedFeeKeys = new Set<string>();
    const monthUnpricedIncKeys = new Set<string>();

    const totalMonthWeight = mo.pools.reduce(
      (s, p) => s + toBigInt(p.weight),
      0n,
    );
    const monthChainMap = new Map<
      string,
      { poolCount: number; weight: bigint }
    >();
    const monthPoolConcEntries: {
      poolUid: string;
      symbol: string;
      chain: string;
      pricedUsdc: number;
    }[] = [];

    let rewardingPoolCount = 0;
    const currPoolRefs = new Map<string, PoolRef>();
    const currChains = new Set<string>();

    // 先算月总已估值收益（用于池子月度 rewardShare）
    let monthPricedSumFromPools = 0;
    for (const p of mo.pools) {
      monthPricedSumFromPools +=
        sumPriced(p.accruedFees) + sumPriced(p.accruedIncentives);
    }

    const elapsedBig = BigInt(cls.elapsedSecs);

    for (const p of mo.pools) {
      const uid = poolUid(p.chain, p.gauge);
      const wBig = toBigInt(p.weight);
      const allocShare = bigIntRatio(wBig, totalMonthWeight);
      const pFees = sumPriced(p.accruedFees);
      const pInc = sumPriced(p.accruedIncentives);
      const pPriced = pFees + pInc;

      monthFees += pFees;
      monthInc += pInc;

      const pUnpricedFeeKeys = new Set<string>();
      const pUnpricedIncKeys = new Set<string>();
      const pUnpricedSymbols = new Set<string>();
      for (const f of p.accruedFees) {
        if (f.usdc === null) {
          const k = tokenKey(f.chain, f.token);
          pUnpricedFeeKeys.add(k);
          monthUnpricedFeeKeys.add(k);
          yearUnpricedFeeKeys.add(k);
          pUnpricedSymbols.add(f.symbol);
        }
      }
      for (const inc of p.accruedIncentives) {
        if (inc.usdc === null) {
          const k = tokenKey(inc.chain, inc.token);
          pUnpricedIncKeys.add(k);
          monthUnpricedIncKeys.add(k);
          yearUnpricedIncKeys.add(k);
          pUnpricedSymbols.add(inc.symbol);
        }
      }

      const pHasUnpriced = pUnpricedFeeKeys.size > 0 || pUnpricedIncKeys.size > 0;
      if (pPriced > 0 || pHasUnpriced) rewardingPoolCount++;

      // 月度链配置
      const mc = monthChainMap.get(p.chain) ?? { poolCount: 0, weight: 0n };
      mc.poolCount++;
      mc.weight += wBig;
      monthChainMap.set(p.chain, mc);
      currChains.add(p.chain);

      currPoolRefs.set(uid, {
        poolUid: uid,
        chain: p.chain,
        gauge: p.gauge,
        pool: p.pool,
        symbol: p.symbol,
        weight: p.weight,
        allocationShare: allocShare,
      });

      monthPoolConcEntries.push({
        poolUid: uid,
        symbol: p.symbol,
        chain: p.chain,
        pricedUsdc: pPriced,
      });

      // 全年聚合（仅活跃月）
      if (isActive) {
        const ps = wBig * elapsedBig;
        totalYearPowerSecs += ps;

        let ca = chainAgg.get(p.chain);
        if (!ca) {
          ca = {
            activeMonths: new Set(),
            pools: new Set(),
            feesUsdc: 0,
            incUsdc: 0,
            unpricedFeeKeys: new Set(),
            unpricedIncKeys: new Set(),
            powerSecs: 0n,
          };
          chainAgg.set(p.chain, ca);
        }
        ca.activeMonths.add(mKey);
        ca.pools.add(uid);
        ca.feesUsdc += pFees;
        ca.incUsdc += pInc;
        for (const k of pUnpricedFeeKeys) ca.unpricedFeeKeys.add(k);
        for (const k of pUnpricedIncKeys) ca.unpricedIncKeys.add(k);
        ca.powerSecs += ps;

        let pa = poolAgg.get(uid);
        if (!pa) {
          pa = {
            chain: p.chain,
            chainId: p.chainId,
            gauge: p.gauge,
            pool: p.pool,
            symbol: p.symbol,
            activeMonths: [],
            feesUsdc: 0,
            incUsdc: 0,
            unpricedFeeKeys: new Set(),
            unpricedIncKeys: new Set(),
            powerSecs: 0n,
            monthlyBreakdown: [],
          };
          poolAgg.set(uid, pa);
        }
        pa.activeMonths.push(mKey);
        pa.feesUsdc += pFees;
        pa.incUsdc += pInc;
        for (const k of pUnpricedFeeKeys) pa.unpricedFeeKeys.add(k);
        for (const k of pUnpricedIncKeys) pa.unpricedIncKeys.add(k);
        pa.powerSecs += ps;
        pa.monthlyBreakdown.push({
          month: mKey,
          weight: p.weight,
          allocationShare: allocShare,
          pricedUsdc: pPriced,
          pricedFeesUsdc: pFees,
          pricedIncentivesUsdc: pInc,
          rewardShare:
            monthPricedSumFromPools > 0
              ? pPriced / monthPricedSumFromPools
              : null,
          hasUnpriced: pHasUnpriced,
          unpricedSymbols: [...pUnpricedSymbols].sort(),
        });
      }
    }

    yearFeesUsdc += monthFees;
    yearIncUsdc += monthInc;

    const monthRewards = makeRewardSummary(
      monthFees,
      monthInc,
      monthUnpricedFeeKeys,
      monthUnpricedIncKeys,
    );

    const activeDays = cls.windowSecs / DAY_SECS;
    const elapsedDays = cls.elapsedSecs / DAY_SECS;
    const calendarDays = cls.calendarSecs / DAY_SECS;
    const principalUsd =
      ledger.aeroPrice == null ? null : (mo.principalUsd ?? 0);

    if (
      isActive &&
      ledger.aeroPrice != null &&
      cls.windowSecs >= DAY_SECS &&
      principalUsd != null &&
      principalUsd > 0
    ) {
      eligibleAprUsdc += mo.totalUsdc;
      eligibleDollarDays += principalUsd * activeDays;
    }

    const dailyUsdc =
      isActive && cls.windowSecs > 0 ? mo.totalUsdc / activeDays : null;
    const apr =
      cls.status === "pre_launch" || cls.status === "inactive"
        ? null
        : mo.apr;

    const mom: MonthlyPerformanceRow["mom"] =
      isActive && prevActivePerf
        ? {
            prevMonth: prevActivePerf.month,
            prevMonthStatus: prevActivePerf.status,
            totalUsdcDiff: mo.totalUsdc - prevActivePerf.rewards.pricedUsdc,
            dailyUsdcDiff:
              dailyUsdc != null && prevActivePerf.dailyUsdc != null
                ? dailyUsdc - prevActivePerf.dailyUsdc
                : null,
            dailyUsdcPct:
              dailyUsdc != null &&
              prevActivePerf.dailyUsdc != null &&
              prevActivePerf.dailyUsdc > 0
                ? (dailyUsdc - prevActivePerf.dailyUsdc) /
                  prevActivePerf.dailyUsdc
                : null,
            aprDiffPp:
              apr != null && prevActivePerf.apr != null
                ? apr - prevActivePerf.apr
                : null,
          }
        : {
            prevMonth: null,
            prevMonthStatus: null,
            totalUsdcDiff: null,
            dailyUsdcDiff: null,
            dailyUsdcPct: null,
            aprDiffPp: null,
          };

    const unpricedTokenKeys = mo.totals
      .filter((t) => t.usdc === null)
      .map((t) => tokenKey(t.chain, t.token));

    const perfRow: MonthlyPerformanceRow = {
      month: mKey,
      status: cls.status,
      partialReasons: cls.partialReasons,
      windowStart: mo.windowStart ?? 0,
      windowEnd: mo.windowEnd ?? 0,
      windowSecs: cls.windowSecs,
      elapsedSecs: cls.elapsedSecs,
      calendarSecs: cls.calendarSecs,
      activeDays,
      elapsedDays,
      calendarDays,
      observationCoverageRatio: cls.observationCoverageRatio,
      holdingCoverageRatio: cls.holdingCoverageRatio,
      lowSample: cls.windowSecs > 0 && cls.windowSecs < DAY_SECS,
      coarse: mo.coarse,
      principalSource,
      lockedFallback: mo.lockedFallback,
      lockedAvg: mo.lockedAvg,
      principalUsd,
      rewards: monthRewards,
      dailyUsdc,
      apr,
      mom,
      unpricedTokenKeys,
    };
    monthlyPerf.push(perfRow);

    const utilizationReliable = cls.status === "full" && !mo.coarse;
    const assignedBig = toBigInt(mo.assignedAvg);
    const idleBig = toBigInt(mo.idlePower);
    const utilizationRate = utilizationReliable
      ? bigIntRatio(assignedBig, assignedBig + idleBig)
      : null;

    monthlyAlloc.push({
      month: mKey,
      status: cls.status,
      coarse: mo.coarse,
      assignedAvg: mo.assignedAvg,
      idlePower: mo.idlePower,
      lockedAvg: mo.lockedAvg,
      utilizationReliable,
      utilizationRate,
      poolCount: mo.poolCount,
      rewardingPoolCount,
      zeroRewardPoolCount: Math.max(0, mo.poolCount - rewardingPoolCount),
      chains: [...monthChainMap.entries()]
        .map(([chain, v]) => ({
          chain,
          poolCount: v.poolCount,
          weight: v.weight.toString(),
          allocationShare: bigIntRatio(v.weight, totalMonthWeight),
        }))
        .sort((a, b) => (b.allocationShare ?? 0) - (a.allocationShare ?? 0)),
    });

    monthlyConcentration[mKey] = buildConcentration(
      monthPoolConcEntries,
      mo.poolCount,
    );

    if (isActive) {
      if (prevActiveMonthKey && prevActivePoolRefs && prevActiveChains) {
        const retainedPools: PoolRef[] = [];
        const enteredPools: PoolRef[] = [];
        const exitedPools: PoolRef[] = [];

        for (const [uid, ref] of currPoolRefs) {
          if (prevActivePoolRefs.has(uid)) retainedPools.push(ref);
          else enteredPools.push(ref);
        }
        for (const [uid, ref] of prevActivePoolRefs) {
          if (!currPoolRefs.has(uid)) exitedPools.push(ref);
        }

        const unionUids = new Set<string>([
          ...prevActivePoolRefs.keys(),
          ...currPoolRefs.keys(),
        ]);
        let turnover: number | null = null;
        if (prevActivePoolRefs.size > 0 && currPoolRefs.size > 0) {
          let l1 = 0;
          for (const uid of unionUids) {
            const wPrev = prevActivePoolRefs.get(uid)?.allocationShare ?? 0;
            const wCurr = currPoolRefs.get(uid)?.allocationShare ?? 0;
            l1 += Math.abs(wCurr - wPrev);
          }
          turnover = 0.5 * l1;
        }

        transitions.push({
          fromMonth: prevActiveMonthKey,
          toMonth: mKey,
          prevPoolCount: prevActivePoolRefs.size,
          currPoolCount: currPoolRefs.size,
          retainedPools,
          enteredPools,
          exitedPools,
          persistenceRate:
            prevActivePoolRefs.size > 0
              ? retainedPools.length / prevActivePoolRefs.size
              : null,
          turnover,
          enteredChains: [...currChains].filter((c) => !prevActiveChains!.has(c)).sort(),
          exitedChains: [...prevActiveChains].filter((c) => !currChains.has(c)).sort(),
        });
      }

      prevActivePerf = perfRow;
      prevActiveMonthKey = mKey;
      prevActivePoolRefs = currPoolRefs;
      prevActiveChains = currChains;
    }
  }

  // 3. 年度汇总指标
  const yearRewards = makeRewardSummary(
    yearFeesUsdc,
    yearIncUsdc,
    yearUnpricedFeeKeys,
    yearUnpricedIncKeys,
  );
  const totalActiveDays = totalActiveSecs / DAY_SECS;

  let yearApr: number | null = null;
  let yearAprUnavailableReason: NftAnalyticsReport["overview"]["yearAprUnavailableReason"] =
    null;
  if (ledger.aeroPrice == null) {
    yearAprUnavailableReason = "missing_aero_price";
  } else if (activeMonthsCount === 0) {
    yearAprUnavailableReason = "no_active_months";
  } else if (eligibleDollarDays <= 0) {
    yearAprUnavailableReason = "insufficient_active_days";
  } else {
    yearApr = (eligibleAprUsdc / eligibleDollarDays) * 365 * 100;
  }

  const latestActiveRow = [...monthlyPerf]
    .reverse()
    .find((m) => m.status === "partial" || m.status === "full");

  // 4. Stability（仅 full 月份，样本标准差 N-1）
  const fullWithDaily = monthlyPerf.filter(
    (m) => m.status === "full" && m.dailyUsdc != null,
  );
  let stability: NftAnalyticsReport["rewardPerformance"]["stability"];
  if (fullWithDaily.length < 3) {
    stability = {
      status: "insufficient_months",
      eligibleMonths: fullWithDaily.map((m) => m.month),
      meanDailyUsdc: null,
      stdDailyUsdc: null,
      cv: null,
      minDailyUsdc: null,
      maxDailyUsdc: null,
      minMaxRatio: null,
    };
  } else {
    const vals = fullWithDaily.map((m) => m.dailyUsdc!);
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    const variance =
      vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (vals.length - 1);
    const std = Math.sqrt(variance);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    stability = {
      status: "ok",
      eligibleMonths: fullWithDaily.map((m) => m.month),
      meanDailyUsdc: mean,
      stdDailyUsdc: std,
      cv: mean > 0 ? std / mean : null,
      minDailyUsdc: min,
      maxDailyUsdc: max,
      minMaxRatio: max > 0 ? min / max : null,
    };
  }

  // 5. Reward Attribution（byChain, byPool, byToken, year concentration）
  const byChain: ChainAttributionRow[] = [...chainAgg.entries()]
    .map(([chain, ca]) => {
      const rewards = makeRewardSummary(
        ca.feesUsdc,
        ca.incUsdc,
        ca.unpricedFeeKeys,
        ca.unpricedIncKeys,
      );
      const rewardShare =
        yearRewards.pricedUsdc > 0
          ? rewards.pricedUsdc / yearRewards.pricedUsdc
          : null;
      const yearAllocationShare = bigIntRatio(ca.powerSecs, totalYearPowerSecs);
      const shareGapPp =
        rewardShare != null && yearAllocationShare != null
          ? (rewardShare - yearAllocationShare) * 100
          : null;
      return {
        chain,
        activeMonths: [...ca.activeMonths].sort(),
        uniquePoolCount: ca.pools.size,
        rewards,
        rewardShare,
        yearAllocationShare,
        shareGapPp,
        shareGapIncomplete: rewards.hasUnpriced || yearRewards.hasUnpriced,
      };
    })
    .sort((a, b) => b.rewards.pricedUsdc - a.rewards.pricedUsdc);

  const byPool: PoolAttributionRow[] = [...poolAgg.entries()]
    .map(([uid, pa]) => {
      const rewards = makeRewardSummary(
        pa.feesUsdc,
        pa.incUsdc,
        pa.unpricedFeeKeys,
        pa.unpricedIncKeys,
      );
      const rewardShare =
        yearRewards.pricedUsdc > 0
          ? rewards.pricedUsdc / yearRewards.pricedUsdc
          : null;
      const yearAllocationShare = bigIntRatio(pa.powerSecs, totalYearPowerSecs);
      const shareGapPp =
        rewardShare != null && yearAllocationShare != null
          ? (rewardShare - yearAllocationShare) * 100
          : null;
      return {
        poolUid: uid,
        chain: pa.chain,
        chainId: pa.chainId,
        gauge: pa.gauge,
        pool: pa.pool,
        symbol: pa.symbol,
        activeMonths: pa.activeMonths,
        persistenceRatio:
          activeMonthsCount > 0
            ? pa.activeMonths.length / activeMonthsCount
            : null,
        rewards,
        rewardShare,
        yearAllocationShare,
        shareGapPp,
        shareGapIncomplete: rewards.hasUnpriced || yearRewards.hasUnpriced,
        monthlyBreakdown: pa.monthlyBreakdown,
      };
    })
    .sort((a, b) => b.rewards.pricedUsdc - a.rewards.pricedUsdc);

  const byToken: TokenAttributionRow[] = nft.yearTotals
    .map((t) => ({
      tokenKey: tokenKey(t.chain, t.token),
      chain: t.chain,
      token: t.token,
      symbol: t.symbol,
      amount: t.amount,
      decimals: t.decimals,
      price: t.price,
      priceTs: t.priceTs,
      usdc: t.usdc,
      rewardShare:
        t.usdc != null && yearRewards.pricedUsdc > 0
          ? t.usdc / yearRewards.pricedUsdc
          : null,
      isUnpriced: t.usdc === null,
    }))
    .sort((a, b) => (b.usdc ?? -1) - (a.usdc ?? -1));

  const yearConcentration = buildConcentration(
    byPool.map((p) => ({
      poolUid: p.poolUid,
      symbol: p.symbol,
      chain: p.chain,
      pricedUsdc: p.rewards.pricedUsdc,
    })),
    byPool.length,
  );

  const failedChains = (ledger.coverage ?? [])
    .filter((c) => !c.ok)
    .map((c) => ({ chain: c.chain, ...(c.error ? { error: c.error } : {}) }));

  const partialReport: Omit<NftAnalyticsReport, "insights"> = {
    analyticsVersion: ANALYTICS_SCHEMA_VERSION,
    source: {
      ledgerVersion: ledger.version,
      year: ledger.year,
      tokenId: nft.tokenId,
      held: nft.held,
      generatedAt: ledger.generatedAt,
      syncTs: ledger.syncTs ?? null,
      effectiveSyncTs,
      launchTs: LAUNCH_TS,
      aeroPrice: ledger.aeroPrice,
      aeroPriceTs: ledger.aeroPriceTs,
      valuationBasis: "current_spot_price",
      caveats: sourceCaveats,
      coverage: {
        totalChains: (ledger.coverage ?? []).length,
        okChains: (ledger.coverage ?? []).filter((c) => c.ok).length,
        failedChains,
      },
    },
    overview: {
      activeMonthsCount,
      fullMonthsCount,
      partialMonthsCount,
      preLaunchMonthsCount,
      totalActiveDays,
      rewards: yearRewards,
      yearApr,
      yearAprUnavailableReason,
      avgDailyUsdc:
        totalActiveDays > 0 ? yearRewards.pricedUsdc / totalActiveDays : null,
      latestActiveMonth: latestActiveRow?.month ?? null,
      latestPrincipalUsd: latestActiveRow?.principalUsd ?? null,
      latestLockedAero: latestActiveRow?.lockedAvg ?? null,
      latestPrincipalSource: latestActiveRow?.principalSource ?? "none",
      principalSourcesUsed: [...principalSourcesSet],
      hasFallbackPrincipal,
      hasCoarseMonths,
      uniqueChainsCount: chainAgg.size,
      uniquePoolsCount: poolAgg.size,
      unpricedTokens: yearUnpricedTokens,
    },
    rewardPerformance: {
      monthly: monthlyPerf,
      stability,
    },
    allocationHistory: {
      monthly: monthlyAlloc,
      transitions,
    },
    rewardAttribution: {
      byChain,
      byPool,
      byToken,
      concentration: {
        year: yearConcentration,
        monthly: monthlyConcentration,
      },
    },
  };

  return {
    ...partialReport,
    insights: buildInsights(partialReport),
  };
}
