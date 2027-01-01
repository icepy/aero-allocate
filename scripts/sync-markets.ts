import fs from "node:fs/promises";
import path from "node:path";
import {
  createPublicClient,
  formatUnits,
  http,
  isAddress,
  parseAbi,
  type Abi,
  type Address,
} from "viem";
import { base } from "viem/chains";
import gaugeAbiJson from "../lib/abis/gauge.json";
import leafVoterAbiJson from "../lib/abis/leafVoter.json";
import vrmAbiJson from "../lib/abis/votingRewardsManager.json";

export type PoolType = "stable" | "volatile" | "CL";
export type MarketTag = "core" | "under-allocated" | "crowded" | "mover";

export interface PoolSeed {
  address: Address;
  chainId: number;
  symbol: string;
  type: PoolType;
  gauge?: Address;
  leaf?: Address;
}

interface PoolSeedFile {
  chainId: number;
  LeafVoter?: Address;
  pools: PoolSeed[];
}

export interface PoolMetrics48h {
  fees48hUsd: number | null;
  incentives48hUsd: number | null;
  rewards48hUsd: number | null;
  lpUnstakedFees48hUsd: number | null;
  poolTotalFees48hUsd: number | null;
  unstakedShareRatio: number | null;
  stakeAprPct: number | null;
  degradedReasons: string[];
}

interface FeeSegmentRaw {
  token0Raw: bigint;
  token1Raw: bigint;
  stakedRatio: number | null;
}

interface Raw48hOnchainData {
  fees: {
    token0Raw: bigint;
    token1Raw: bigint;
    segments: FeeSegmentRaw[];
    unstakedFeeRate: number | null;
  } | null;
  incentives: Map<string, { token: TokenInfo; raw: bigint }> | null;
  reasons: string[];
}

export interface Metrics48hContext {
  blockNumber: bigint;
  blockTimestamp: number;
  token0: TokenInfo | null;
  token1: TokenInfo | null;
  allocationPower: number | null;
  aeroPriceUsd: number | null;
  prices: Map<string, number>;
  raw: Raw48hOnchainData;
}

export interface Metrics48hAdapter {
  readonly name: string;
  fetchPoolMetrics(
    pool: PoolSeed,
    ctx: Metrics48hContext,
  ): Promise<PoolMetrics48h>;
}

interface TokenInfo {
  address: Address;
  symbol: string | null;
  decimals: number | null;
}

export interface Delta7d {
  rewardsPct: number | null;
  allocationPct: number | null;
}

export interface PoolBreakdown48hUsd {
  fees: {
    sAero: number | null;
    lpUnstakedEstimate: number | null;
    poolTotalEstimate: number | null;
    unstakedShareRatio: number | null;
  };
  incentives: {
    sAero: number | null;
    lp: number;
    total: number | null;
  };
  rewards: {
    sAero: number | null;
    lpEstimate: number | null;
  };
}

export interface MarketPoolSnapshot {
  address: Address;
  chainId: number;
  symbol: string;
  type: PoolType;
  gauge: Address | null;
  leaf: Address | null;
  vrm: Address | null;
  token0: TokenInfo | null;
  token1: TokenInfo | null;
  tickSpacing: number | null;
  isGaugeActive: boolean | null;
  allocationPower: number | null;
  allocationPowerRaw: string | null;
  fees48hUsd: number | null;
  incentives48hUsd: number | null;
  rewards48hUsd: number | null;
  breakdown48hUsd: PoolBreakdown48hUsd;
  windows: PoolWindows;
  stakeAprPct: number | null;
  feeSharePct: number | null;
  delta7d: Delta7d | null;
  tags: MarketTag[];
  degraded: boolean;
  degradedReasons: string[];
}

export interface MarketsLatestSnapshot {
  updatedAt: string;
  chainId: number;
  blockNumber: string;
  blockTimestamp: number;
  window: "48h";
  summary: {
    totalPools: number;
    degradedPools: number;
    totalAllocationPower: number | null;
    totalFees48hUsd: number | null;
    totalIncentives48hUsd: number | null;
    totalRewards48hUsd: number | null;
  };
  pools: MarketPoolSnapshot[];
}

export interface PoolWindows {
  fees: "prev_48h";
  incentives: "prev_48h";
}

interface HistoryPoolSlice {
  allocationPower: number | null;
  fees48hUsd: number | null;
  incentives48hUsd: number | null;
  rewards48hUsd: number | null;
  stakeAprPct: number | null;
  breakdown48hUsd?: PoolBreakdown48hUsd;
  windows?: PoolWindows;
}

interface HistorySlice {
  date: string;
  updatedAt: string;
  blockNumber: string;
  pools: Record<string, HistoryPoolSlice>;
}

const CHAIN_ID = 8453;
const CONCURRENCY = 3;
const MAX_HISTORY_DAYS = 30;
const DEFAULT_POOL_WINDOWS: PoolWindows = {
  fees: "prev_48h",
  incentives: "prev_48h",
};
const WINDOW_48H_SECS = 48 * 60 * 60;
const FEE_INTEGRATION_SEGMENTS = 8;
const FEE_PRECISION = 10n ** 24n;
const RATE_PRECISION = 10n ** 18n;
const AERO_TOKEN = "0x3f5bF3EdAc59d650D8fDf9657a71F2f904A3a4Ee" as Address;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_SEVEN_DAY_HISTORY_MS = 6 * 24 * 60 * 60 * 1000;
const MAX_SEVEN_DAY_DRIFT_MS = 36 * 60 * 60 * 1000;
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const SEED_PATH = path.resolve(process.cwd(), "public/data/pools-seed.json");
const DATA_DIR = path.resolve(process.cwd(), "public/data");
const LATEST_PATH = path.join(DATA_DIR, "markets-latest.json");
const HISTORY_PATH = path.join(DATA_DIR, "markets-history.json");

const gaugeAbi = gaugeAbiJson as Abi;
const leafVoterAbi = leafVoterAbiJson as Abi;
const vrmAbi = vrmAbiJson as Abi;

const poolMetaAbi = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function tickSpacing() view returns (int24)",
  "function liquidity() view returns (uint128)",
  "function stakedLiquidity() view returns (uint128)",
  "function unstakedFee() view returns (uint24)",
]);

const erc20MetaAbi = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

function toUsd(
  raw: bigint,
  token: TokenInfo | null,
  prices: Map<string, number>,
): { usd: number | null; missingReason?: string } {
  if (raw <= 0n) return { usd: 0 };
  if (!token || token.decimals == null) {
    return { usd: null, missingReason: "token_decimals_missing" };
  }
  const price = prices.get(token.address.toLowerCase());
  if (price == null || !Number.isFinite(price)) {
    return {
      usd: null,
      missingReason: `price_missing:${token.symbol ?? token.address.toLowerCase()}`,
    };
  }
  const human = Number(formatUnits(raw, token.decimals));
  if (!Number.isFinite(human)) {
    return { usd: null, missingReason: "token_amount_overflow" };
  }
  return { usd: human * price };
}

/**
 * On-chain 48H metrics adapter backed by VotingRewardsManager dual-block diff
 * (with prior-checkpoint fallback) + exact incentive overlap integral + DefiLlama USD prices.
 */
const defaultMetrics48hAdapter: Metrics48hAdapter = {
  name: "vrm-onchain-48h",
  async fetchPoolMetrics(_pool, ctx): Promise<PoolMetrics48h> {
    const reasons = [...ctx.raw.reasons];

    let fees48hUsd: number | null = null;
    let lpUnstakedFees48hUsd: number | null = null;
    let poolTotalFees48hUsd: number | null = null;
    let unstakedShareRatio: number | null = null;

    if (ctx.raw.fees) {
      const f0 = toUsd(ctx.raw.fees.token0Raw, ctx.token0, ctx.prices);
      const f1 = toUsd(ctx.raw.fees.token1Raw, ctx.token1, ctx.prices);
      if (f0.usd != null && f1.usd != null) {
        fees48hUsd = roundTo(f0.usd + f1.usd, 2);

        const ru = ctx.raw.fees.unstakedFeeRate ?? 0;
        const allHaveRatio =
          ctx.raw.fees.segments.length > 0 &&
          ctx.raw.fees.segments.every((seg) => seg.stakedRatio != null);

        if (allHaveRatio) {
          let poolTotalAcc = 0;
          let lpUnstakedAcc = 0;
          let validSegs = true;

          for (const seg of ctx.raw.fees.segments) {
            const s0 = toUsd(seg.token0Raw, ctx.token0, ctx.prices);
            const s1 = toUsd(seg.token1Raw, ctx.token1, ctx.prices);
            if (s0.usd == null || s1.usd == null || seg.stakedRatio == null) {
              validSegs = false;
              break;
            }
            const segSAero = s0.usd + s1.usd;
            const sRatio = Math.min(1, Math.max(0.01, seg.stakedRatio));
            const uRatio = 1 - sRatio;
            const alpha = sRatio + ru * uRatio;
            const segPoolTotal = alpha > 0 ? segSAero / alpha : segSAero;
            const segLpUnstaked = segPoolTotal * uRatio * (1 - ru);
            poolTotalAcc += segPoolTotal;
            lpUnstakedAcc += segLpUnstaked;
          }

          if (validSegs) {
            lpUnstakedFees48hUsd = roundTo(lpUnstakedAcc, 2);
            poolTotalFees48hUsd = roundTo(poolTotalAcc, 2);
            unstakedShareRatio =
              poolTotalAcc > 0 ? roundTo(lpUnstakedAcc / poolTotalAcc, 4) : 0;
          }
        }
      } else {
        if (f0.missingReason) reasons.push(`fees_${f0.missingReason}`);
        if (f1.missingReason) reasons.push(`fees_${f1.missingReason}`);
      }
    }

    let incentives48hUsd: number | null = null;
    if (ctx.raw.incentives) {
      let total = 0;
      let missing = false;
      for (const entry of ctx.raw.incentives.values()) {
        const res = toUsd(entry.raw, entry.token, ctx.prices);
        if (res.usd == null) {
          missing = true;
          if (res.missingReason) reasons.push(`incentives_${res.missingReason}`);
        } else {
          total += res.usd;
        }
      }
      if (!missing) {
        incentives48hUsd = roundTo(total, 2);
      }
    }

    let rewards48hUsd: number | null = null;
    if (fees48hUsd != null && incentives48hUsd != null) {
      rewards48hUsd = roundTo(fees48hUsd + incentives48hUsd, 2);
    } else if (fees48hUsd != null) {
      rewards48hUsd = fees48hUsd;
      reasons.push("rewards_48h_partial_no_incentives");
    } else if (incentives48hUsd != null) {
      rewards48hUsd = incentives48hUsd;
      reasons.push("rewards_48h_partial_no_fees");
    }

    let stakeAprPct: number | null = null;
    if (
      rewards48hUsd != null &&
      ctx.allocationPower != null &&
      ctx.allocationPower > 0 &&
      ctx.aeroPriceUsd != null &&
      ctx.aeroPriceUsd > 0
    ) {
      stakeAprPct = roundTo(
        ((rewards48hUsd * (365 / 2)) / (ctx.allocationPower * ctx.aeroPriceUsd)) * 100,
        2,
      );
    } else if (ctx.aeroPriceUsd == null || ctx.aeroPriceUsd <= 0) {
      reasons.push("aero_price_unavailable");
    }

    return {
      fees48hUsd,
      incentives48hUsd,
      rewards48hUsd,
      lpUnstakedFees48hUsd,
      poolTotalFees48hUsd,
      unstakedShareRatio,
      stakeAprPct,
      degradedReasons: reasons,
    };
  },
};

async function fetchBaseTokenPrices(
  addresses: Address[],
): Promise<Map<string, number>> {
  const prices = new Map<string, number>();
  const unique = Array.from(
    new Set(addresses.map((a) => a.toLowerCase())),
  );
  if (unique.length === 0) return prices;

  const CHUNK_SIZE = 50;
  for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
    const chunk = unique.slice(i, i + CHUNK_SIZE);
    const coinsParam = chunk.map((a) => `base:${a}`).join(",");
    try {
      const res = await fetch(
        `https://coins.llama.fi/prices/current/${coinsParam}`,
        { signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) {
        console.warn(`[sync-markets] WARN DefiLlama price HTTP ${res.status}`);
        continue;
      }
      const json = (await res.json()) as {
        coins?: Record<string, { price?: number }>;
      };
      const coins = json.coins ?? {};
      for (const [coinKey, val] of Object.entries(coins)) {
        if (typeof val?.price === "number" && Number.isFinite(val.price)) {
          const addr = coinKey.replace(/^base:/i, "").toLowerCase();
          prices.set(addr, val.price);
        }
      }
    } catch (err) {
      console.warn(
        `[sync-markets] WARN DefiLlama price fetch failed: ${sanitizeMessage(err)}`,
      );
    }
  }
  return prices;
}

function roundTo(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

let activeApiKey = "";

function sanitizeMessage(err: unknown, secret = activeApiKey): string {
  let msg = err instanceof Error ? err.message : String(err);
  if (secret) {
    msg = msg.split(secret).join("[REDACTED]");
  }
  return msg.replace(/(alchemy\.com\/v2\/)[^\s"'/]+/gi, "$1[REDACTED]");
}

async function loadLocalEnvFallback(): Promise<Record<string, string>> {
  const envPath = path.resolve(process.cwd(), ".env");
  try {
    const text = await fs.readFile(envPath, "utf8");
    const out: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
    return out;
  } catch {
    return {};
  }
}

async function resolveAlchemyKey(): Promise<string> {
  if (process.env.ALCHEMY_KEY?.trim()) {
    return process.env.ALCHEMY_KEY.trim();
  }
  const localEnv = await loadLocalEnvFallback();
  const key = localEnv.ALCHEMY_KEY?.trim();
  if (!key) {
    throw new Error("Missing ALCHEMY_KEY environment variable.");
  }
  return key;
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function runWorker(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, Math.max(1, items.length)) },
    () => runWorker(),
  );
  await Promise.all(workers);
  return results;
}

async function readHistory(): Promise<HistorySlice[]> {
  try {
    const raw = await fs.readFile(HISTORY_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistorySlice[]) : [];
  } catch {
    return [];
  }
}

function findSevenDaySlice(
  history: HistorySlice[],
  nowMs: number,
): HistorySlice | null {
  if (history.length === 0) return null;
  const targetMs = nowMs - SEVEN_DAYS_MS;

  let oldestMs = Infinity;
  let best: HistorySlice | null = null;
  let bestDiff = Infinity;

  for (const slice of history) {
    const ts = Date.parse(slice.updatedAt);
    if (!Number.isFinite(ts)) continue;
    if (ts < oldestMs) oldestMs = ts;
    const diff = Math.abs(ts - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = slice;
    }
  }

  if (!best) return null;
  if (nowMs - oldestMs < MIN_SEVEN_DAY_HISTORY_MS) return null;
  if (bestDiff > MAX_SEVEN_DAY_DRIFT_MS) return null;
  return best;
}

function computePctChange(
  current: number | null,
  previous: number | null,
): number | null {
  if (current == null || previous == null || previous <= 0) return null;
  return roundTo(((current - previous) / previous) * 100, 2);
}

function computeDelta7d(
  current: { allocationPower: number | null; rewards48hUsd: number | null },
  slice7d: HistorySlice | null,
  poolAddress: Address,
): Delta7d | null {
  if (!slice7d) return null;
  const prev = slice7d.pools[poolAddress.toLowerCase()];
  if (!prev) return null;
  const rewardsPct = computePctChange(current.rewards48hUsd, prev.rewards48hUsd);
  const allocationPct = computePctChange(
    current.allocationPower,
    prev.allocationPower,
  );
  if (rewardsPct == null && allocationPct == null) return null;
  return { rewardsPct, allocationPct };
}

function computeFeeSharePct(
  fees48hUsd: number | null,
  rewards48hUsd: number | null,
): number | null {
  if (fees48hUsd == null || rewards48hUsd == null || rewards48hUsd <= 0) {
    return null;
  }
  return roundTo((fees48hUsd / rewards48hUsd) * 100, 2);
}

function computeDecayedPower(
  point: {
    bias: bigint;
    slope: bigint;
    ts: number | bigint;
    permanentStakeBalance: bigint;
  },
  atTs: number,
): bigint {
  const pointTs = Number(point.ts);
  let decayedBias = point.bias;
  if (atTs > pointTs && point.slope > 0n) {
    const decay = point.slope * BigInt(atTs - pointTs);
    decayedBias = point.bias > decay ? point.bias - decay : 0n;
  }
  const nonNegBias = decayedBias > 0n ? decayedBias : 0n;
  const perm = point.permanentStakeBalance > 0n ? point.permanentStakeBalance : 0n;
  return nonNegBias + perm;
}

function assignTags(
  pools: MarketPoolSnapshot[],
  totalAllocationPower: number | null,
  totalRewards48hUsd: number | null,
): void {
  for (const pool of pools) {
    const tags: MarketTag[] = [];

    if (
      pool.feeSharePct != null &&
      pool.feeSharePct >= 50 &&
      pool.allocationPower != null &&
      pool.allocationPower > 0
    ) {
      tags.push("core");
    }

    if (
      pool.rewards48hUsd != null &&
      pool.rewards48hUsd > 0 &&
      pool.allocationPower != null &&
      totalRewards48hUsd != null &&
      totalRewards48hUsd > 0 &&
      totalAllocationPower != null &&
      totalAllocationPower > 0
    ) {
      const rewardShare = pool.rewards48hUsd / totalRewards48hUsd;
      const allocShare = pool.allocationPower / totalAllocationPower;
      if (allocShare === 0 || rewardShare / allocShare >= 1.25) {
        tags.push("under-allocated");
      } else if (rewardShare > 0 && allocShare / rewardShare >= 1.25) {
        tags.push("crowded");
      }
    }

    if (
      pool.delta7d != null &&
      ((pool.delta7d.rewardsPct != null && Math.abs(pool.delta7d.rewardsPct) >= 20) ||
        (pool.delta7d.allocationPct != null &&
          Math.abs(pool.delta7d.allocationPct) >= 20))
    ) {
      tags.push("mover");
    }

    pool.tags = tags;
  }
}

function sumNullable(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (valid.length === 0) return null;
  return roundTo(
    valid.reduce((acc, v) => acc + v, 0),
    2,
  );
}

function pruneAndUpsertHistory(
  existing: HistorySlice[],
  nextSlice: HistorySlice,
  nowMs: number,
): HistorySlice[] {
  const cutoffMs = nowMs - MAX_HISTORY_DAYS * 24 * 60 * 60 * 1000;
  const byDate = new Map<string, HistorySlice>();

  for (const item of existing) {
    const ts = Date.parse(item.updatedAt);
    if (Number.isFinite(ts) && ts >= cutoffMs) {
      byDate.set(item.date, item);
    }
  }
  byDate.set(nextSlice.date, nextSlice);

  return Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_HISTORY_DAYS);
}

async function main(): Promise<void> {
  const startedAtMs = Date.now();
  const apiKey = await resolveAlchemyKey();
  activeApiKey = apiKey;
  const rpcUrl = `https://base-mainnet.g.alchemy.com/v2/${apiKey}`;

  const seedRaw = await fs.readFile(SEED_PATH, "utf8");
  const seedFile = JSON.parse(seedRaw) as PoolSeedFile;
  if (!Array.isArray(seedFile.pools) || seedFile.pools.length === 0) {
    throw new Error("public/data/pools-seed.json must contain a non-empty pools array.");
  }

  let rpcRequests = 0;
  const client = createPublicClient({
    chain: base,
    batch: {
      multicall: {
        batchSize: 1024,
        wait: 16,
      },
    },
    transport: http(rpcUrl, {
      timeout: 20_000,
      retryCount: 2,
      onFetchRequest() {
        rpcRequests++;
      },
    }),
  });

  const blockNumber = await client.getBlockNumber();
  const block = await client.getBlock({ blockNumber });
  const blockTimestamp = Number(block.timestamp);
  const now = new Date();
  const nowMs = now.getTime();
  const updatedAt = now.toISOString();
  const dateKey = updatedAt.slice(0, 10);

  const history = await readHistory();
  const slice7d = findSevenDaySlice(history, nowMs);

  const tokenMetaCache = new Map<string, Promise<TokenInfo>>();
  function readTokenMeta(tokenAddress: Address): Promise<TokenInfo> {
    const key = tokenAddress.toLowerCase();
    const cached = tokenMetaCache.get(key);
    if (cached) return cached;
    const req = (async (): Promise<TokenInfo> => {
      const [symRes, decRes] = await Promise.allSettled([
        client.readContract({
          address: tokenAddress,
          abi: erc20MetaAbi,
          functionName: "symbol",
          blockNumber,
        }),
        client.readContract({
          address: tokenAddress,
          abi: erc20MetaAbi,
          functionName: "decimals",
          blockNumber,
        }),
      ]);
      return {
        address: tokenAddress,
        symbol: symRes.status === "fulfilled" ? String(symRes.value) : null,
        decimals: decRes.status === "fulfilled" ? Number(decRes.value) : null,
      };
    })();
    tokenMetaCache.set(key, req);
    return req;
  }

  const tStart = Math.max(0, blockTimestamp - WINDOW_48H_SECS);

  // Calibrate Base block speed dynamically for historical pool liquidity sampling
  const probeOffset = blockNumber > 10_000n ? 10_000n : 0n;
  let blocksPerSec = 5; // Base ~0.2s/block default
  if (probeOffset > 0n) {
    try {
      const probeBlock = await client.getBlock({ blockNumber: blockNumber - probeOffset });
      const dt = blockTimestamp - Number(probeBlock.timestamp);
      if (dt > 0) {
        blocksPerSec = Number(probeOffset) / dt;
      }
    } catch {
      // keep default 5 blocks/sec
    }
  }
  const stepSecsGlobal = Math.floor((blockTimestamp - tStart) / FEE_INTEGRATION_SEGMENTS);
  const stepBlocksGlobal = BigInt(Math.max(1, Math.round(stepSecsGlobal * blocksPerSec)));
  const segmentBoundaryBlocks: bigint[] = Array.from(
    { length: FEE_INTEGRATION_SEGMENTS + 1 },
    (_, k) => {
      const offset = BigInt(FEE_INTEGRATION_SEGMENTS - k) * stepBlocksGlobal;
      return blockNumber > offset ? blockNumber - offset : 0n;
    },
  );

  async function readPoolStakedRatios(
    poolAddress: Address,
  ): Promise<{ ratios: number[]; unstakedFeeRate: number } | null> {
    try {
      const [unstakedFeeRaw, samples] = await Promise.all([
        client
          .readContract({
            address: poolAddress,
            abi: poolMetaAbi,
            functionName: "unstakedFee",
            blockNumber,
          })
          .catch(() => 0),
        Promise.all(
          segmentBoundaryBlocks.map(async (bn) => {
            const [liq, stakedLiq] = await Promise.all([
              client.readContract({
                address: poolAddress,
                abi: poolMetaAbi,
                functionName: "liquidity",
                blockNumber: bn,
              }),
              client.readContract({
                address: poolAddress,
                abi: poolMetaAbi,
                functionName: "stakedLiquidity",
                blockNumber: bn,
              }),
            ]);
            return liq > 0n ? Math.min(1, Number(stakedLiq) / Number(liq)) : 1;
          }),
        ),
      ]);
      return {
        ratios: samples,
        unstakedFeeRate: Number(unstakedFeeRaw) / 1_000_000,
      };
    } catch {
      return null;
    }
  }

  async function readVrmRaw48h(
    vrmAddress: Address,
    supplyNow: bigint | null,
    poolAddress: Address,
  ): Promise<Raw48hOnchainData> {
    const reasons: string[] = [];

    let fees: Raw48hOnchainData["fees"] = null;
    try {
      if (supplyNow == null) {
        throw new Error("supplyNow unavailable");
      }

      const stepSecs = Math.floor((blockTimestamp - tStart) / FEE_INTEGRATION_SEGMENTS);
      const sampleTimestamps: number[] = [];
      for (let k = 0; k < FEE_INTEGRATION_SEGMENTS; k++) {
        sampleTimestamps.push(tStart + k * stepSecs);
      }

      const [accNow, priorIndices, sampleSupplies, stakedInfo] = await Promise.all([
        client.readContract({
          address: vrmAddress,
          abi: vrmAbi,
          functionName: "feeRewardPerVotingPower",
          blockNumber,
        }) as Promise<readonly [bigint, bigint, bigint, bigint]>,
        Promise.all(
          sampleTimestamps.map(
            (ts) =>
              client.readContract({
                address: vrmAddress,
                abi: vrmAbi,
                functionName: "getPriorSupplyIndex",
                args: [BigInt(ts)],
                blockNumber,
              }) as Promise<bigint>,
          ),
        ),
        Promise.all(
          sampleTimestamps.map(
            (ts) =>
              client.readContract({
                address: vrmAddress,
                abi: vrmAbi,
                functionName: "supplyAt",
                args: [BigInt(ts)],
                blockNumber,
              }) as Promise<bigint>,
          ),
        ),
        readPoolStakedRatios(poolAddress),
      ]);

      const uniqueIndices = Array.from(
        new Set(priorIndices.map((idx) => idx.toString())),
      ).map((s) => BigInt(s));

      const uniqueAccValues = await Promise.all(
        uniqueIndices.map(
          (idx) =>
            client.readContract({
              address: vrmAddress,
              abi: vrmAbi,
              functionName: "feeRewardPerVotingPowerAt",
              args: [idx],
              blockNumber,
            }) as Promise<readonly [bigint, bigint, bigint, bigint]>,
        ),
      );

      const accByIndex = new Map<string, readonly [bigint, bigint, bigint, bigint]>();
      for (let i = 0; i < uniqueIndices.length; i++) {
        accByIndex.set(uniqueIndices[i]!.toString(), uniqueAccValues[i]!);
      }

      const supplies = [...sampleSupplies, supplyNow];
      let token0Raw = 0n;
      let token1Raw = 0n;
      const segments: FeeSegmentRaw[] = [];

      for (let k = 0; k < FEE_INTEGRATION_SEGMENTS; k++) {
        const startAcc = accByIndex.get(priorIndices[k]!.toString());
        const endAcc =
          k === FEE_INTEGRATION_SEGMENTS - 1
            ? accNow
            : accByIndex.get(priorIndices[k + 1]!.toString());
        if (!startAcc || !endAcc) {
          throw new Error(`missing checkpoint accumulator for segment ${k}`);
        }
        const dAcc0 = endAcc[0] > startAcc[0] ? endAcc[0] - startAcc[0] : 0n;
        const dAcc1 = endAcc[1] > startAcc[1] ? endAcc[1] - startAcc[1] : 0n;
        const segSupply = (supplies[k]! + supplies[k + 1]!) / 2n;
        const seg0 = (dAcc0 * segSupply) / FEE_PRECISION;
        const seg1 = (dAcc1 * segSupply) / FEE_PRECISION;
        token0Raw += seg0;
        token1Raw += seg1;

        const segStakedRatio =
          stakedInfo != null
            ? (stakedInfo.ratios[k]! + stakedInfo.ratios[k + 1]!) / 2
            : null;
        segments.push({
          token0Raw: seg0,
          token1Raw: seg1,
          stakedRatio: segStakedRatio,
        });
      }

      fees = {
        token0Raw,
        token1Raw,
        segments,
        unstakedFeeRate: stakedInfo?.unstakedFeeRate ?? null,
      };
    } catch (err) {
      reasons.push("vrm_fees_48h_read_failed");
      console.warn(
        `[sync-markets] WARN pool=${poolAddress} fees48h failed: ${sanitizeMessage(err)}`,
      );
    }

    let incentives: Raw48hOnchainData["incentives"] = null;
    try {
      const count = Number(
        (await client.readContract({
          address: vrmAddress,
          abi: vrmAbi,
          functionName: "incentiveCount",
          blockNumber,
        })) as bigint,
      );
      const byToken = new Map<string, { token: TokenInfo; raw: bigint }>();

      if (count > 0) {
        const ids = Array.from({ length: count }, (_, idx) => BigInt(idx + 1));
        const PROG_CHUNK = 50;
        const allProgs: Array<{
          token: Address;
          rate: bigint;
          start: number | bigint;
          end: number | bigint;
        }> = [];
        for (let i = 0; i < ids.length; i += PROG_CHUNK) {
          const chunk = ids.slice(i, i + PROG_CHUNK);
          const batch = (await client.readContract({
            address: vrmAddress,
            abi: vrmAbi,
            functionName: "incentives",
            args: [chunk],
            blockNumber,
          })) as ReadonlyArray<{
            token: Address;
            rate: bigint;
            start: number | bigint;
            end: number | bigint;
          }>;
          allProgs.push(...batch);
        }

        for (const prog of allProgs) {
          if (!prog?.token || !isAddress(prog.token)) continue;
          const pa = Math.max(tStart, Number(prog.start));
          const pb = Math.min(blockTimestamp, Number(prog.end));
          if (pb <= pa || prog.rate <= 0n) continue;
          const emitted = (prog.rate * BigInt(pb - pa)) / RATE_PRECISION;
          if (emitted <= 0n) continue;
          const key = prog.token.toLowerCase();
          const existing = byToken.get(key);
          if (existing) {
            existing.raw += emitted;
          } else {
            const meta = await readTokenMeta(prog.token);
            byToken.set(key, { token: meta, raw: emitted });
          }
        }
      }

      incentives = byToken;
    } catch (err) {
      reasons.push("vrm_incentives_48h_read_failed");
      console.warn(
        `[sync-markets] WARN pool=${poolAddress} incentives48h failed: ${sanitizeMessage(err)}`,
      );
    }

    return { fees, incentives, reasons };
  }

  interface StagedPool {
    seed: PoolSeed;
    symbol: string;
    gauge: Address | null;
    leaf: Address | null;
    vrm: Address | null;
    token0: TokenInfo | null;
    token1: TokenInfo | null;
    tickSpacing: number | null;
    isGaugeActive: boolean | null;
    allocationPowerRaw: bigint | null;
    raw48h: Raw48hOnchainData;
    degradedReasons: string[];
  }

  const leafVoter = seedFile.LeafVoter ?? null;

  const stagedPools = await mapWithConcurrency(
    seedFile.pools,
    CONCURRENCY,
    async (seed): Promise<StagedPool> => {
      const degradedReasons: string[] = [];
      const leaf = seed.leaf ?? null;
      const gauge = seed.gauge ?? null;

      let token0: TokenInfo | null = null;
      let token1: TokenInfo | null = null;
      let tickSpacing: number | null = null;
      let vrm: Address | null = null;
      let isGaugeActive: boolean | null = null;
      let allocationPowerRaw: bigint | null = null;
      let symbol = seed.symbol;
      let raw48h: Raw48hOnchainData = {
        fees: null,
        incentives: null,
        reasons: [],
      };

      try {
        if (!isAddress(seed.address)) {
          throw new Error(`Invalid pool address: ${seed.address}`);
        }

        const [t0Res, t1Res, tsRes] = await Promise.allSettled([
          client.readContract({
            address: seed.address,
            abi: poolMetaAbi,
            functionName: "token0",
            blockNumber,
          }),
          client.readContract({
            address: seed.address,
            abi: poolMetaAbi,
            functionName: "token1",
            blockNumber,
          }),
          client.readContract({
            address: seed.address,
            abi: poolMetaAbi,
            functionName: "tickSpacing",
            blockNumber,
          }),
        ]);

        if (t0Res.status === "fulfilled" && isAddress(String(t0Res.value))) {
          token0 = await readTokenMeta(t0Res.value as Address);
        } else {
          degradedReasons.push("token0_read_failed");
        }

        if (t1Res.status === "fulfilled" && isAddress(String(t1Res.value))) {
          token1 = await readTokenMeta(t1Res.value as Address);
        } else {
          degradedReasons.push("token1_read_failed");
        }

        if (token0?.symbol && token1?.symbol) {
          symbol = `${token0.symbol}/${token1.symbol}`;
        }

        if (tsRes.status === "fulfilled") {
          tickSpacing = Number(tsRes.value);
        }

        if (gauge && isAddress(gauge)) {
          const [vrmRes, gaugeStateRes] = await Promise.allSettled([
            client.readContract({
              address: gauge,
              abi: gaugeAbi,
              functionName: "votingRewardsManager",
              blockNumber,
            }),
            leafVoter && isAddress(leafVoter)
              ? client.readContract({
                  address: leafVoter,
                  abi: leafVoterAbi,
                  functionName: "gaugeStates",
                  args: [gauge],
                  blockNumber,
                })
              : Promise.reject(new Error("no_leaf_voter_configured")),
          ]);

          if (
            vrmRes.status === "fulfilled" &&
            isAddress(String(vrmRes.value)) &&
            String(vrmRes.value).toLowerCase() !== ZERO_ADDRESS
          ) {
            vrm = vrmRes.value as Address;
            try {
              const supply = (await client.readContract({
                address: vrm,
                abi: vrmAbi,
                functionName: "supplyAt",
                args: [BigInt(blockTimestamp)],
                blockNumber,
              })) as bigint;
              allocationPowerRaw = supply;
            } catch (err) {
              degradedReasons.push("vrm_supplyAt_failed");
              console.warn(
                `[sync-markets] WARN pool=${seed.address} supplyAt failed: ${sanitizeMessage(err, apiKey)}`,
              );
            }
            raw48h = await readVrmRaw48h(vrm, allocationPowerRaw, seed.address);
          } else {
            degradedReasons.push("vrm_lookup_failed");
          }

          if (gaugeStateRes.status === "fulfilled") {
            const state = gaugeStateRes.value as readonly unknown[];
            const isRegistered = Boolean(state[3]);
            const isActivated = Boolean(state[4]);
            isGaugeActive = isRegistered && isActivated;

            if (allocationPowerRaw == null && state[8] && typeof state[8] === "object") {
              const pt = state[8] as {
                bias: bigint;
                slope: bigint;
                ts: number | bigint;
                permanentStakeBalance: bigint;
              };
              allocationPowerRaw = computeDecayedPower(pt, blockTimestamp);
            }
          } else if (leafVoter) {
            degradedReasons.push("gauge_state_read_failed");
          }
        } else {
          degradedReasons.push("gauge_not_configured");
        }
      } catch (err) {
        degradedReasons.push("onchain_fetch_failed");
        console.warn(
          `[sync-markets] WARN pool=${seed.address} failed: ${sanitizeMessage(err, apiKey)}`,
        );
      }

      return {
        seed,
        symbol,
        gauge,
        leaf,
        vrm,
        token0,
        token1,
        tickSpacing,
        isGaugeActive,
        allocationPowerRaw,
        raw48h,
        degradedReasons,
      };
    },
  );

  const priceTokenAddresses: Address[] = [AERO_TOKEN];
  for (const staged of stagedPools) {
    if (staged.token0?.address) priceTokenAddresses.push(staged.token0.address);
    if (staged.token1?.address) priceTokenAddresses.push(staged.token1.address);
    if (staged.raw48h.incentives) {
      for (const entry of staged.raw48h.incentives.values()) {
        priceTokenAddresses.push(entry.token.address);
      }
    }
  }

  const prices = await fetchBaseTokenPrices(priceTokenAddresses);
  const aeroPriceUsd = prices.get(AERO_TOKEN.toLowerCase()) ?? null;

  const pools: MarketPoolSnapshot[] = await Promise.all(
    stagedPools.map(async (staged): Promise<MarketPoolSnapshot> => {
      const {
        seed,
        symbol,
        gauge,
        leaf,
        vrm,
        token0,
        token1,
        tickSpacing,
        isGaugeActive,
        allocationPowerRaw,
        raw48h,
      } = staged;
      const degradedReasons = [...staged.degradedReasons];

      const allocationPower =
        allocationPowerRaw != null
          ? roundTo(Number(formatUnits(allocationPowerRaw, 18)), 2)
          : null;

      let metrics: PoolMetrics48h = {
        fees48hUsd: null,
        incentives48hUsd: null,
        rewards48hUsd: null,
        lpUnstakedFees48hUsd: null,
        poolTotalFees48hUsd: null,
        unstakedShareRatio: null,
        stakeAprPct: null,
        degradedReasons: [],
      };
      try {
        metrics = await defaultMetrics48hAdapter.fetchPoolMetrics(seed, {
          blockNumber,
          blockTimestamp,
          token0,
          token1,
          allocationPower,
          aeroPriceUsd,
          prices,
          raw: raw48h,
        });
        degradedReasons.push(...metrics.degradedReasons);
      } catch (err) {
        degradedReasons.push("metrics_48h_fetch_failed");
        console.warn(
          `[sync-markets] WARN pool=${seed.address} 48h metrics failed: ${sanitizeMessage(err, apiKey)}`,
        );
      }

      const feeSharePct = computeFeeSharePct(
        metrics.fees48hUsd,
        metrics.rewards48hUsd,
      );

      const delta7d = computeDelta7d(
        {
          allocationPower,
          rewards48hUsd: metrics.rewards48hUsd,
        },
        slice7d,
        seed.address,
      );

      const breakdown48hUsd: PoolBreakdown48hUsd = {
        fees: {
          sAero: metrics.fees48hUsd,
          lpUnstakedEstimate: metrics.lpUnstakedFees48hUsd,
          poolTotalEstimate: metrics.poolTotalFees48hUsd,
          unstakedShareRatio: metrics.unstakedShareRatio,
        },
        incentives: {
          sAero: metrics.incentives48hUsd,
          lp: 0,
          total: metrics.incentives48hUsd,
        },
        rewards: {
          sAero: metrics.rewards48hUsd,
          lpEstimate: metrics.lpUnstakedFees48hUsd,
        },
      };

      const uniqueReasons = Array.from(new Set(degradedReasons));

      return {
        address: seed.address,
        chainId: seed.chainId || CHAIN_ID,
        symbol,
        type: seed.type,
        gauge,
        leaf,
        vrm,
        token0,
        token1,
        tickSpacing,
        isGaugeActive,
        allocationPower,
        allocationPowerRaw: allocationPowerRaw != null ? allocationPowerRaw.toString() : null,
        fees48hUsd: metrics.fees48hUsd,
        incentives48hUsd: metrics.incentives48hUsd,
        rewards48hUsd: metrics.rewards48hUsd,
        breakdown48hUsd,
        windows: DEFAULT_POOL_WINDOWS,
        stakeAprPct: metrics.stakeAprPct,
        feeSharePct,
        delta7d,
        tags: [],
        degraded: uniqueReasons.length > 0,
        degradedReasons: uniqueReasons,
      };
    }),
  );

  const totalAllocationPower = sumNullable(pools.map((p) => p.allocationPower));
  const totalFees48hUsd = sumNullable(pools.map((p) => p.fees48hUsd));
  const totalIncentives48hUsd = sumNullable(pools.map((p) => p.incentives48hUsd));
  const totalRewards48hUsd = sumNullable(pools.map((p) => p.rewards48hUsd));

  assignTags(pools, totalAllocationPower, totalRewards48hUsd);

  const latest: MarketsLatestSnapshot = {
    updatedAt,
    chainId: seedFile.chainId || CHAIN_ID,
    blockNumber: blockNumber.toString(),
    blockTimestamp,
    window: "48h",
    summary: {
      totalPools: pools.length,
      degradedPools: pools.filter((p) => p.degraded).length,
      totalAllocationPower,
      totalFees48hUsd,
      totalIncentives48hUsd,
      totalRewards48hUsd,
    },
    pools,
  };

  const todaySlice: HistorySlice = {
    date: dateKey,
    updatedAt,
    blockNumber: blockNumber.toString(),
    pools: Object.fromEntries(
      pools.map((p) => [
        p.address.toLowerCase(),
        {
          allocationPower: p.allocationPower,
          fees48hUsd: p.fees48hUsd,
          incentives48hUsd: p.incentives48hUsd,
          rewards48hUsd: p.rewards48hUsd,
          stakeAprPct: p.stakeAprPct,
          breakdown48hUsd: p.breakdown48hUsd,
          windows: DEFAULT_POOL_WINDOWS,
        },
      ]),
    ),
  };

  const nextHistory = pruneAndUpsertHistory(history, todaySlice, nowMs);

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(LATEST_PATH, `${JSON.stringify(latest, null, 2)}\n`, "utf8");
  await fs.writeFile(
    HISTORY_PATH,
    `${JSON.stringify(nextHistory, null, 2)}\n`,
    "utf8",
  );

  const elapsedSec = ((Date.now() - startedAtMs) / 1000).toFixed(2);
  console.log(
    `[sync-markets] Done. block=${blockNumber.toString()} pools=${pools.length} degraded=${latest.summary.degradedPools} historyDays=${nextHistory.length} rpcRequests=${rpcRequests} elapsed=${elapsedSec}s`,
  );
}

main().catch((err) => {
  console.error(`[sync-markets] Fatal: ${sanitizeMessage(err)}`);
  process.exit(1);
});
