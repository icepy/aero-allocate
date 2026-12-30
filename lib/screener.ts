import {
  decodeFunctionResult,
  encodeFunctionData,
  formatUnits,
  isAddress,
  parseAbi,
  type Address,
} from "viem";
import { AERO_TOKEN } from "./ledger/engine";

export type ChainKey =
  | "base"
  | "op"
  | "arb"
  | "eth"
  | "ink"
  | "robinhood"
  | "arc"
  | "elysium";

export interface NetworkConfig {
  key: ChainKey;
  label: string;
  host: string;
  registry: Address;
}

export const SCREENER_NETWORKS: readonly NetworkConfig[] = [
  {
    key: "base",
    label: "Base",
    host: "base-mainnet",
    registry: "0x7b2A2c12dC5Ea2a31455952a05031C3E4BB28F3E",
  },
  {
    key: "op",
    label: "OP",
    host: "opt-mainnet",
    registry: "0xb6F9705A631CC1C0E8570FFde48882C95E2Df408",
  },
  {
    key: "arb",
    label: "Arbitrum",
    host: "arb-mainnet",
    registry: "0x9E635b2c689fC52201DF7eF1C9FA607c2F58f666",
  },
  {
    key: "eth",
    label: "Ethereum",
    host: "eth-mainnet",
    registry: "0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239",
  },
  {
    key: "ink",
    label: "Ink",
    host: "ink-mainnet",
    registry: "0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239",
  },
  {
    key: "robinhood",
    label: "Robinhood",
    host: "robinhood-mainnet",
    registry: "0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239",
  },
  {
    key: "arc",
    label: "Arc",
    host: "arc-mainnet",
    registry: "0xCe44907DC45D3BFa3f5f6035B0e6E8B22D780A42",
  },
  {
    key: "elysium",
    label: "Elysium",
    host: "elysium-mainnet",
    registry: "0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239",
  },
];

const LLAMA_CHAIN: Record<ChainKey, string> = {
  base: "base",
  op: "optimism",
  arb: "arbitrum",
  eth: "ethereum",
  ink: "ink",
  robinhood: "robinhood",
  arc: "arc",
  elysium: "elysium",
};

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const MULTICALL3_ADDRESS =
  "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;
const WINDOW_48H_SECS = 48 * 60 * 60;
const FEE_INTEGRATION_SEGMENTS = 8;
const COARSE_FILTER_MIN_USD = 60;
const FEE_PRECISION = 10n ** 24n;
const RATE_PRECISION = 10n ** 18n;
const BATCH_SIZE = 10;
const MULTICALL_BATCH_SIZE = 25;
const RPC_CONCURRENCY = 1;
const POOL_CONCURRENCY = 6;
const DEFAULT_CU_PER_SEC = 240;

const multicall3Abi = parseAbi([
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])",
]);

const screenerAbi = parseAbi([
  "function gaugeFactories() view returns (address[])",
  "function factoryToGauges(address) view returns (address[])",
  "function gaugeToRewards(address) view returns (address)",
  "function gaugeToTarget(address) view returns (address)",
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function supplyAt(uint256) view returns (uint256)",
  "function feeRewardPerVotingPower() view returns (uint256,uint256,uint256,uint256)",
  "function getPriorSupplyIndex(uint256) view returns (uint256)",
  "function feeRewardPerVotingPowerAt(uint256) view returns (uint256,uint256,uint256,uint256)",
  "function globalRewardPointHistory(uint256) view returns (int128 bias, int128 slope, uint48 ts, uint128 permanentStakeBalance, uint48 zeroSupplySeconds)",
  "function incentiveCount() view returns (uint256)",
  "function incentives(uint256[]) view returns ((address token, uint256 amount, uint256 rate, uint48 start, uint48 end, address creator)[])",
]);

export interface TokenInfo {
  address: Address;
  symbol: string | null;
  decimals: number | null;
}

export interface ScreenedPool {
  chain: ChainKey;
  chainId: number;
  address: Address;
  gauge: Address;
  vrm: Address | null;
  symbol: string;
  token0: TokenInfo | null;
  token1: TokenInfo | null;
  allocationPower: number | null;
  fees48hUsd: number | null;
  incentives48hUsd: number | null;
  rewards48hUsd: number | null;
  stakeAprPct: number | null;
  feeSharePct: number | null;
  degraded: boolean;
  degradedReasons: string[];
}

export interface ChainCoverage {
  chain: ChainKey;
  ok: boolean;
  gauges: number;
  error?: string;
}

export type ScreenerPhase = "init" | "discover" | "scan" | "done";

export interface ScreenerProgress {
  phase: ScreenerPhase;
  currentChain: ChainKey | null;
  scanned: number;
  total: number;
  passed: number;
  degraded: number;
  aeroPriceUsd: number | null;
  coverage: ChainCoverage[];
  message: string;
}

export interface RunScreenerOptions {
  key: string;
  minRewardsUsd: number;
  signal?: AbortSignal;
  cuPerSec?: number;
  onProgress?: (progress: ScreenerProgress) => void;
  onPool?: (pool: ScreenedPool) => void;
}

export interface ScreenerResult {
  aeroPriceUsd: number | null;
  totalScanned: number;
  degradedCount: number;
  coverage: ChainCoverage[];
  pools: ScreenedPool[];
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function roundTo(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function llamaCoinId(chain: ChainKey, addr: string): string {
  return `${LLAMA_CHAIN[chain]}:${addr.toLowerCase()}`;
}

export function sanitizeRpcError(err: unknown, key?: string): string {
  let msg = err instanceof Error ? err.message : String(err);
  if (key) {
    msg = msg.split(key).join("[REDACTED]");
    const encoded = encodeURIComponent(key);
    if (encoded && encoded !== key) {
      msg = msg.split(encoded).join("[REDACTED]");
    }
  }
  return msg.replace(/(alchemy\.com\/v2\/)[^\s"'/]+/gi, "$1[REDACTED]");
}

function isRateLimitError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  const msg = String(
    (err as { message?: unknown } | null)?.message ?? err ?? "",
  ).toLowerCase();
  return (
    code === 429 ||
    msg.includes("compute units") ||
    msg.includes("rate limit") ||
    msg.includes("too many requests")
  );
}

function assertLive(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException("cancelled", "AbortError");
  }
}

interface PendingCall {
  to: Address;
  data: `0x${string}`;
  functionName: string;
  blockTag: string;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
}

/**
 * Alchemy throttles by account (CU/s), not by chain, so all chains share one pacer.
 */
class CuPacer {
  private nextSendAt = 0;
  private readonly cuPerSec: number;

  constructor(cuPerSec?: number) {
    this.cuPerSec = Math.max(26, cuPerSec ?? DEFAULT_CU_PER_SEC);
  }

  reserve(cuCost: number): number {
    const now = Date.now();
    const startAt = Math.max(now, this.nextSendAt);
    this.nextSendAt = startAt + Math.ceil((cuCost / this.cuPerSec) * 1000);
    return startAt - now;
  }

  backoff(waitMs: number) {
    this.nextSendAt = Math.max(this.nextSendAt, Date.now() + waitMs);
  }
}

class ChainScreenerRpc {
  readonly cfg: NetworkConfig;
  private readonly rpc: string;
  private readonly signal?: AbortSignal;
  private readonly pacer: CuPacer;
  private pending: PendingCall[] = [];
  private inflight = 0;
  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private cache = new Map<string, Promise<unknown>>();
  hasMulticall3 = false;
  chainId = 0;
  blockTag: string = "latest";
  blockNumber = 0;
  blockTimestamp = 0;

  constructor(
    cfg: NetworkConfig,
    key: string,
    opts: { signal?: AbortSignal; pacer: CuPacer },
  ) {
    this.cfg = cfg;
    this.rpc = `https://${cfg.host}.g.alchemy.com/v2/${key}`;
    this.signal = opts.signal;
    this.pacer = opts.pacer;
  }

  private sweepAborted() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const rest = this.pending.splice(0);
    for (const item of rest) {
      item.reject(new DOMException("cancelled", "AbortError"));
    }
    this.cache.clear();
  }

  private assertLiveSwept() {
    if (this.signal?.aborted) {
      this.sweepAborted();
      throw new DOMException("cancelled", "AbortError");
    }
  }

  private async pace(cuCost: number) {
    const waitMs = this.pacer.reserve(cuCost);
    if (waitMs > 0) {
      this.assertLiveSwept();
      await sleep(waitMs);
      this.assertLiveSwept();
    }
  }

  private rateBackoffMs(res: Response | null, attempt: number): number {
    const retryAfterSec = res ? Number(res.headers.get("retry-after")) : NaN;
    if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
      return Math.ceil(retryAfterSec * 1000);
    }
    return 800 * 2 ** attempt + Math.floor(Math.random() * 400);
  }

  async raw(method: string, params: unknown[]): Promise<unknown> {
    this.assertLiveSwept();
    const cuCost = method === "eth_getBlockByNumber" ? 16 : 26;
    for (let attempt = 0; attempt < 6; attempt++) {
      this.assertLiveSwept();
      await this.pace(cuCost);
      let res: Response;
      try {
        res = await fetch(this.rpc, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: this.nextId++,
            method,
            params,
          }),
          signal: this.signal,
        });
      } catch (e: unknown) {
        if ((e as { name?: string })?.name === "AbortError") {
          this.sweepAborted();
        }
        throw e;
      }
      if (res.ok) {
        const json = (await res.json()) as {
          result?: unknown;
          error?: { code?: number; message?: string };
        };
        if (json.error) {
          if (isRateLimitError(json.error)) {
            const wait = this.rateBackoffMs(res, attempt);
            this.pacer.backoff(wait);
            await sleep(wait);
            continue;
          }
          throw new Error(`${method}: ${json.error.message ?? "RPC error"}`);
        }
        return json.result;
      }
      if (res.status === 429 || res.status >= 500) {
        const wait = this.rateBackoffMs(res, attempt);
        this.pacer.backoff(wait);
        await sleep(wait);
        continue;
      }
      throw new Error(`${method}: HTTP ${res.status}`);
    }
    throw new Error(`${method}: retries exhausted`);
  }

  async init() {
    this.assertLiveSwept();
    this.chainId = Number(await this.raw("eth_chainId", []));
    const [code, mcCode] = await Promise.all([
      this.raw("eth_getCode", [this.cfg.registry, "latest"]),
      this.raw("eth_getCode", [MULTICALL3_ADDRESS, "latest"]).catch(() => "0x"),
    ]);
    if (!code || code === "0x") {
      throw new Error("registry has no code");
    }
    this.hasMulticall3 = typeof mcCode === "string" && mcCode.length > 2;
    const blockHex = String(await this.raw("eth_blockNumber", []));
    this.blockTag = blockHex;
    this.blockNumber = Number(blockHex);
    const blk = (await this.raw("eth_getBlockByNumber", [blockHex, false])) as {
      timestamp?: string;
    } | null;
    this.blockTimestamp = Number(blk?.timestamp ?? 0);
  }

  private enqueue(
    to: Address,
    functionName: string,
    args: readonly unknown[] = [],
  ): Promise<unknown> {
    const data = encodeFunctionData({
      abi: screenerAbi,
      functionName: functionName as never,
      args: args as never,
    });
    const tag = this.blockTag;
    return new Promise((resolve, reject) => {
      if (this.signal?.aborted) {
        this.sweepAborted();
        reject(new DOMException("cancelled", "AbortError"));
        return;
      }
      this.pending.push({
        to,
        data,
        functionName,
        blockTag: tag,
        resolve,
        reject,
      });
      const maxBatch = this.hasMulticall3 ? MULTICALL_BATCH_SIZE : BATCH_SIZE;
      if (this.pending.length >= maxBatch) {
        void this.flush().catch(() => {});
      } else if (!this.timer) {
        this.timer = setTimeout(() => void this.flush().catch(() => {}), 8);
      }
    });
  }

  private async flush() {
    try {
      this.assertLiveSwept();
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      if (this.inflight >= RPC_CONCURRENCY || !this.pending.length) {
        if (this.pending.length) {
          this.timer = setTimeout(() => void this.flush().catch(() => {}), 20);
        }
        return;
      }
      const maxBatch = this.hasMulticall3 ? MULTICALL_BATCH_SIZE : BATCH_SIZE;
      const batch = this.pending.splice(0, maxBatch);
      this.inflight++;
      try {
        if (this.hasMulticall3 && batch.length > 1) {
          const mcHandled = await this.tryFlushMulticall3(batch);
          if (mcHandled) return;
          this.hasMulticall3 = false;
        }
        await this.flushJsonRpcBatch(batch);
      } catch (e: unknown) {
        for (const item of batch) item.reject(e);
        if ((e as { name?: string })?.name === "AbortError") throw e;
      } finally {
        this.inflight--;
        if (this.pending.length) {
          void this.flush().catch(() => {});
        }
      }
    } catch (e: unknown) {
      if ((e as { name?: string })?.name === "AbortError") {
        this.sweepAborted();
      }
      throw e;
    }
  }

  private async tryFlushMulticall3(batch: PendingCall[]): Promise<boolean> {
    const calls = batch.map((it) => ({
      target: it.to,
      allowFailure: true,
      callData: it.data,
    }));
    const mcData = encodeFunctionData({
      abi: multicall3Abi,
      functionName: "aggregate3",
      args: [calls],
    });
    const tag = batch[0]!.blockTag;
    let rawResult: `0x${string}` | null = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      this.assertLiveSwept();
      await this.pace(26);
      const res = await fetch(this.rpc, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: this.nextId++,
          method: "eth_call",
          params: [{ to: MULTICALL3_ADDRESS, data: mcData }, tag],
        }),
        signal: this.signal,
      });
      if (res.ok) {
        const json = (await res.json()) as {
          result?: `0x${string}`;
          error?: { code?: number; message?: string };
        };
        if (json.error) {
          if (isRateLimitError(json.error)) {
            const wait = this.rateBackoffMs(res, attempt);
            this.pacer.backoff(wait);
            await sleep(wait);
            continue;
          }
          return false;
        }
        if (!json.result || json.result === "0x") return false;
        rawResult = json.result;
        break;
      }
      if (res.status === 429 || res.status >= 500) {
        const wait = this.rateBackoffMs(res, attempt);
        this.pacer.backoff(wait);
        await sleep(wait);
        continue;
      }
      return false;
    }
    if (!rawResult) return false;
    let decodedList: ReadonlyArray<{
      success: boolean;
      returnData: `0x${string}`;
    }>;
    try {
      decodedList = decodeFunctionResult({
        abi: multicall3Abi,
        functionName: "aggregate3",
        data: rawResult,
      });
    } catch {
      return false;
    }
    if (decodedList.length !== batch.length) return false;
    for (let i = 0; i < batch.length; i++) {
      const item = batch[i]!;
      const entry = decodedList[i]!;
      if (!entry.success || !entry.returnData || entry.returnData === "0x") {
        item.reject(new Error("multicall3 subcall failed"));
        continue;
      }
      try {
        const decoded = decodeFunctionResult({
          abi: screenerAbi,
          functionName: item.functionName as never,
          data: entry.returnData,
        });
        item.resolve(decoded);
      } catch (e) {
        item.reject(e);
      }
    }
    return true;
  }

  private async flushJsonRpcBatch(batch: PendingCall[]) {
    const payload = batch.map((it, idx) => ({
      jsonrpc: "2.0",
      id: idx,
      method: "eth_call",
      params: [{ to: it.to, data: it.data }, it.blockTag],
    }));
    const batchCu = batch.length * 26;
    let list: Array<{
      id: number;
      result?: `0x${string}`;
      error?: { code?: number; message?: string };
    }> | null = null;
    let lastErr: unknown = null;

    for (let attempt = 0; attempt < 6; attempt++) {
      this.assertLiveSwept();
      await this.pace(batchCu);
      const res = await fetch(this.rpc, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: this.signal,
      });
      if (res.ok) {
        const parsed = await res.json();
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        if (!arr.some((x) => x?.error && isRateLimitError(x.error))) {
          list = arr;
          break;
        }
        lastErr = new Error("batch item rate-limited (429)");
      } else {
        lastErr = new Error(`HTTP ${res.status}`);
        if (res.status !== 429 && res.status < 500) throw lastErr;
      }
      const wait = this.rateBackoffMs(res, attempt);
      this.pacer.backoff(wait);
      await sleep(wait);
    }

    if (list == null) {
      throw lastErr ?? new Error("batch eth_call failed");
    }

    const byId = new Map(list.map((x) => [x.id, x]));
    for (let i = 0; i < batch.length; i++) {
      const item = batch[i]!;
      const res = byId.get(i);
      if (!res) {
        item.reject(new Error("no response"));
        continue;
      }
      if (res.error) {
        item.reject(new Error(res.error.message ?? "eth_call error"));
        continue;
      }
      if (!res.result || res.result === "0x") {
        item.reject(new Error("empty return data"));
        continue;
      }
      try {
        const decoded = decodeFunctionResult({
          abi: screenerAbi,
          functionName: item.functionName as never,
          data: res.result,
        });
        item.resolve(decoded);
      } catch (e) {
        item.reject(e);
      }
    }
  }

  read(
    to: Address,
    functionName: string,
    args: readonly unknown[] = [],
  ): Promise<unknown> {
    const argsKey = JSON.stringify(args, (_, v) =>
      typeof v === "bigint" ? v.toString() : v,
    );
    const cacheKey = `${to.toLowerCase()}:${functionName}:${argsKey}@${this.blockTag}`;
    const hit = this.cache.get(cacheKey);
    if (hit) return hit;
    const promise = this.enqueue(to, functionName, args).catch((e: unknown) => {
      if ((e as { name?: string })?.name === "AbortError") throw e;
      if (this.cache.get(cacheKey) === promise) this.cache.delete(cacheKey);
      return null;
    });
    this.cache.set(cacheKey, promise);
    return promise;
  }

  async readStrict(
    to: Address,
    functionName: string,
    args: readonly unknown[] = [],
  ): Promise<unknown> {
    for (let attempt = 0; attempt < 5; attempt++) {
      this.assertLiveSwept();
      const value = await this.read(to, functionName, args);
      if (value != null) return value;
      await sleep(250 * 2 ** attempt + Math.floor(Math.random() * 200));
    }
    throw new Error(`${functionName}@${to} unreadable after 5 tries`);
  }
}

/**
 * Coalesces price lookups from all concurrent pool scans into batched
 * DefiLlama requests (up to 50 coins), with in-flight de-duplication.
 */
class PriceLoader {
  private readonly inflight = new Map<string, Promise<void>>();
  private queue: Array<{ coinId: string; done: () => void }> = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly cache: Map<string, number | null>,
    private readonly signal?: AbortSignal,
  ) {}

  load(chain: ChainKey, addresses: Address[]): Promise<void> {
    const waits: Promise<void>[] = [];
    const seen = new Set<string>();
    for (const addr of addresses) {
      const lower = addr.toLowerCase();
      if (lower === ZERO_ADDRESS) continue;
      const coinId = llamaCoinId(chain, lower);
      if (seen.has(coinId) || this.cache.has(coinId)) continue;
      seen.add(coinId);
      let p = this.inflight.get(coinId);
      if (!p) {
        p = new Promise<void>((resolve) => {
          this.queue.push({ coinId, done: resolve });
        });
        this.inflight.set(coinId, p);
      }
      waits.push(p);
    }
    if (waits.length > 0 && !this.timer) {
      this.timer = setTimeout(() => void this.flush(), 40);
    }
    return Promise.all(waits).then(() => undefined);
  }

  private async flush() {
    this.timer = null;
    const items = this.queue.splice(0);
    const CHUNK_SIZE = 50;
    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      const chunk = items.slice(i, i + CHUNK_SIZE);
      const ids = chunk.map((c) => c.coinId);
      try {
        if (this.signal?.aborted) throw new DOMException("cancelled", "AbortError");
        const res = await fetch(
          `https://coins.llama.fi/prices/current/${ids.join(",")}`,
          { signal: this.signal },
        );
        if (!res.ok) {
          for (const id of ids) this.cache.set(id, null);
        } else {
          const json = (await res.json()) as {
            coins?: Record<string, { price?: number }>;
          };
          const coins = json.coins ?? {};
          for (const id of ids) {
            const entry = coins[id] ?? coins[id.toLowerCase()];
            this.cache.set(
              id,
              typeof entry?.price === "number" && Number.isFinite(entry.price)
                ? entry.price
                : null,
            );
          }
        }
      } catch (e: unknown) {
        if ((e as { name?: string })?.name !== "AbortError") {
          for (const id of ids) this.cache.set(id, null);
        }
      } finally {
        for (const c of chunk) {
          this.inflight.delete(c.coinId);
          c.done();
        }
      }
    }
  }
}

function toUsd(
  chain: ChainKey,
  raw: bigint,
  token: TokenInfo | null,
  prices: Map<string, number | null>,
): { usd: number | null; missingReason?: string } {
  if (raw <= 0n) return { usd: 0 };
  if (!token || token.decimals == null) {
    return { usd: null, missingReason: "token_decimals_missing" };
  }
  const price = prices.get(llamaCoinId(chain, token.address)) ?? null;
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

export async function runNetworkScreener(
  opts: RunScreenerOptions,
): Promise<ScreenerResult> {
  const { key, minRewardsUsd, signal, onProgress, onPool } = opts;
  const trimmedKey = key.trim();
  if (!trimmedKey) {
    throw new Error("Missing Alchemy API key");
  }

  const priceCache = new Map<string, number | null>();
  const priceLoader = new PriceLoader(priceCache, signal);
  const pacer = new CuPacer(opts.cuPerSec);
  const tokenMetaCache = new Map<string, Promise<TokenInfo>>();
  const coverage: ChainCoverage[] = [];

  const emitProgress = (p: ScreenerProgress) => {
    if (!signal?.aborted) onProgress?.(p);
  };

  emitProgress({
    phase: "init",
    currentChain: null,
    scanned: 0,
    total: 0,
    passed: 0,
    degraded: 0,
    aeroPriceUsd: null,
    coverage: [],
    message: "Fetching AERO price & connecting to 8 chains…",
  });

  const aeroPricePromise = priceLoader.load("base", [AERO_TOKEN]);

  const activeChains: Array<{ rpc: ChainScreenerRpc; gauges: Address[] }> = [];

  await Promise.all(
    SCREENER_NETWORKS.map(async (net) => {
      assertLive(signal);
      emitProgress({
        phase: "discover",
        currentChain: net.key,
        scanned: 0,
        total: activeChains.reduce((s, c) => s + c.gauges.length, 0),
        passed: 0,
        degraded: 0,
        aeroPriceUsd: null,
        coverage: [...coverage],
        message: `Discovering gauges on ${net.label}…`,
      });

      const rpc = new ChainScreenerRpc(net, trimmedKey, { signal, pacer });
      try {
        await rpc.init();
        const factories = (await rpc.readStrict(
          net.registry,
          "gaugeFactories",
        )) as Address[];
        const factoryGaugeLists = await Promise.all(
          factories.map((f) => rpc.read(net.registry, "factoryToGauges", [f])),
        );
        const gaugeSet = new Set<Address>();
        for (const list of factoryGaugeLists) {
          if (!Array.isArray(list)) continue;
          for (const g of list) {
            if (
              typeof g === "string" &&
              isAddress(g) &&
              g.toLowerCase() !== ZERO_ADDRESS
            ) {
              gaugeSet.add(g as Address);
            }
          }
        }
        const gauges = Array.from(gaugeSet);
        coverage.push({ chain: net.key, ok: true, gauges: gauges.length });
        if (gauges.length > 0) {
          activeChains.push({ rpc, gauges });
        }
      } catch (e: unknown) {
        if ((e as { name?: string })?.name === "AbortError") throw e;
        coverage.push({
          chain: net.key,
          ok: false,
          gauges: 0,
          error: sanitizeRpcError(e, trimmedKey),
        });
      }
    }),
  );

  await aeroPricePromise;
  const aeroPriceUsd = priceCache.get(llamaCoinId("base", AERO_TOKEN)) ?? null;
  const chainOrder = (k: ChainKey) =>
    SCREENER_NETWORKS.findIndex((n) => n.key === k);
  coverage.sort((a, b) => chainOrder(a.chain) - chainOrder(b.chain));
  activeChains.sort(
    (a, b) => chainOrder(a.rpc.cfg.key) - chainOrder(b.rpc.cfg.key),
  );

  if (coverage.every((c) => !c.ok)) {
    throw new Error("No usable chain RPC. Please check your Alchemy API key.");
  }

  const total = activeChains.reduce((s, c) => s + c.gauges.length, 0);

  function readTokenMeta(
    rpc: ChainScreenerRpc,
    tokenAddr: Address,
  ): Promise<TokenInfo> {
    const k = `${rpc.cfg.key}:${tokenAddr.toLowerCase()}`;
    const hit = tokenMetaCache.get(k);
    if (hit) return hit;
    const req = (async (): Promise<TokenInfo> => {
      const [sym, dec] = await Promise.all([
        rpc.read(tokenAddr, "symbol"),
        rpc.read(tokenAddr, "decimals"),
      ]);
      return {
        address: tokenAddr,
        symbol: typeof sym === "string" && sym.trim() ? sym.trim() : null,
        decimals:
          dec != null && Number.isFinite(Number(dec)) ? Number(dec) : null,
      };
    })();
    tokenMetaCache.set(k, req);
    return req;
  }

  let scanned = 0;
  let passed = 0;
  let degradedCount = 0;
  const results: ScreenedPool[] = [];

  async function scanSingleGauge(
    rpc: ChainScreenerRpc,
    gauge: Address,
  ): Promise<ScreenedPool> {
    assertLive(signal);
    const chain = rpc.cfg.key;
    const chainId = rpc.chainId;
    const blockTimestamp = rpc.blockTimestamp;
    const tStart = Math.max(0, blockTimestamp - WINDOW_48H_SECS);
    const reasons: string[] = [];

    const [vrmRes, targetRes] = await Promise.all([
      rpc.read(rpc.cfg.registry, "gaugeToRewards", [gauge]),
      rpc.read(rpc.cfg.registry, "gaugeToTarget", [gauge]),
    ]);

    const poolAddr: Address =
      typeof targetRes === "string" &&
      isAddress(targetRes) &&
      targetRes.toLowerCase() !== ZERO_ADDRESS
        ? (targetRes as Address)
        : gauge;

    const vrm: Address | null =
      typeof vrmRes === "string" &&
      isAddress(vrmRes) &&
      vrmRes.toLowerCase() !== ZERO_ADDRESS
        ? (vrmRes as Address)
        : null;

    if (!vrm) {
      return {
        chain,
        chainId,
        address: poolAddr,
        gauge,
        vrm: null,
        symbol: `${poolAddr.slice(0, 6)}…${poolAddr.slice(-4)}`,
        token0: null,
        token1: null,
        allocationPower: null,
        fees48hUsd: null,
        incentives48hUsd: null,
        rewards48hUsd: null,
        stakeAprPct: null,
        feeSharePct: null,
        degraded: true,
        degradedReasons: ["vrm_lookup_failed"],
      };
    }

    const [
      t0Raw,
      t1Raw,
      supplyNowRaw,
      supplyStartRaw,
      accNowRaw,
      priorIdxRaw,
      incCountRaw,
    ] = await Promise.all([
      rpc.read(vrm, "token0"),
      rpc.read(vrm, "token1"),
      rpc.read(vrm, "supplyAt", [BigInt(blockTimestamp)]),
      rpc.read(vrm, "supplyAt", [BigInt(tStart)]),
      rpc.read(vrm, "feeRewardPerVotingPower"),
      rpc.read(vrm, "getPriorSupplyIndex", [BigInt(tStart)]),
      rpc.read(vrm, "incentiveCount"),
    ]);

    const t0Addr =
      typeof t0Raw === "string" && isAddress(t0Raw) ? (t0Raw as Address) : null;
    const t1Addr =
      typeof t1Raw === "string" && isAddress(t1Raw) ? (t1Raw as Address) : null;

    const [token0, token1] = await Promise.all([
      t0Addr ? readTokenMeta(rpc, t0Addr) : Promise.resolve(null),
      t1Addr ? readTokenMeta(rpc, t1Addr) : Promise.resolve(null),
    ]);

    if (!token0) reasons.push("token0_read_failed");
    if (!token1) reasons.push("token1_read_failed");

    const symbol =
      token0?.symbol && token1?.symbol
        ? `${token0.symbol}/${token1.symbol}`
        : `${poolAddr.slice(0, 6)}…${poolAddr.slice(-4)}`;

    const supplyNow = typeof supplyNowRaw === "bigint" ? supplyNowRaw : null;
    const supplyStart =
      typeof supplyStartRaw === "bigint" ? supplyStartRaw : null;
    if (supplyNow == null) reasons.push("vrm_supplyAt_failed");

    const allocationPower =
      supplyNow != null
        ? roundTo(Number(formatUnits(supplyNow, 18)), 2)
        : null;

    // Stage 1: read 48h incentives and boundary startAcc in parallel
    const accNow =
      Array.isArray(accNowRaw) && accNowRaw.length >= 2
        ? (accNowRaw as unknown as readonly [bigint, bigint, bigint, bigint])
        : null;

    const needStartAcc =
      supplyNow != null &&
      supplyStart != null &&
      accNow != null &&
      (accNow[0] > 0n || accNow[1] > 0n) &&
      typeof priorIdxRaw === "bigint";

    const [startAccRaw, incByToken] = await Promise.all([
      needStartAcc
        ? rpc.read(vrm, "feeRewardPerVotingPowerAt", [priorIdxRaw as bigint])
        : Promise.resolve(null),
      (async (): Promise<Map<
        string,
        { token: TokenInfo; raw: bigint }
      > | null> => {
        if (typeof incCountRaw !== "bigint") {
          reasons.push("vrm_incentives_48h_read_failed");
          return null;
        }
        const count = Number(incCountRaw);
        const map = new Map<string, { token: TokenInfo; raw: bigint }>();
        if (count === 0) return map;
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
          const batch = await rpc.read(vrm, "incentives", [chunk]);
          if (!Array.isArray(batch)) {
            reasons.push("vrm_incentives_48h_read_failed");
            return null;
          }
          allProgs.push(...batch);
        }
        const tEnd = blockTimestamp + WINDOW_48H_SECS;
        for (const prog of allProgs) {
          if (!prog?.token || !isAddress(prog.token)) continue;
          const pa = Math.max(blockTimestamp, Number(prog.start));
          const pb = Math.min(tEnd, Number(prog.end));
          if (pb <= pa || prog.rate <= 0n) continue;
          const emitted = (prog.rate * BigInt(pb - pa)) / RATE_PRECISION;
          if (emitted <= 0n) continue;
          const k = prog.token.toLowerCase();
          const existing = map.get(k);
          if (existing) {
            existing.raw += emitted;
          } else {
            const meta = await readTokenMeta(rpc, prog.token);
            map.set(k, { token: meta, raw: emitted });
          }
        }
        return map;
      })(),
    ]);

    const startAcc =
      Array.isArray(startAccRaw) && startAccRaw.length >= 2
        ? (startAccRaw as unknown as readonly [bigint, bigint, bigint, bigint])
        : null;

    let feeToken0Raw: bigint | null = null;
    let feeToken1Raw: bigint | null = null;
    let needsPreciseFees = false;

    if (supplyNow != null && supplyStart != null && accNow != null) {
      if (accNow[0] === 0n && accNow[1] === 0n) {
        feeToken0Raw = 0n;
        feeToken1Raw = 0n;
      } else if (typeof priorIdxRaw === "bigint" && startAcc != null) {
        const dAcc0 = accNow[0] > startAcc[0] ? accNow[0] - startAcc[0] : 0n;
        const dAcc1 = accNow[1] > startAcc[1] ? accNow[1] - startAcc[1] : 0n;
        if (dAcc0 === 0n && dAcc1 === 0n) {
          feeToken0Raw = 0n;
          feeToken1Raw = 0n;
        } else {
          // Coarse upper-bound estimate using max(supplyStart, supplyNow)
          const maxSupply = supplyNow > supplyStart ? supplyNow : supplyStart;
          feeToken0Raw = (dAcc0 * maxSupply) / FEE_PRECISION;
          feeToken1Raw = (dAcc1 * maxSupply) / FEE_PRECISION;
          needsPreciseFees = true;
        }
      } else {
        reasons.push("vrm_fees_48h_read_failed");
      }
    } else {
      reasons.push("vrm_fees_48h_read_failed");
    }

    // Fetch prices for any tokens with non-zero rewards on this chain
    const tokensToPrice: Address[] = [];
    if (feeToken0Raw != null && feeToken0Raw > 0n && token0) {
      tokensToPrice.push(token0.address);
    }
    if (feeToken1Raw != null && feeToken1Raw > 0n && token1) {
      tokensToPrice.push(token1.address);
    }
    if (incByToken) {
      for (const entry of incByToken.values()) {
        if (entry.raw > 0n) tokensToPrice.push(entry.token.address);
      }
    }
    if (tokensToPrice.length > 0) {
      await priceLoader.load(chain, tokensToPrice);
    }

    let incentives48hUsd: number | null = null;
    if (incByToken != null) {
      let sum = 0;
      let missing = false;
      for (const entry of incByToken.values()) {
        const res = toUsd(chain, entry.raw, entry.token, priceCache);
        if (res.usd == null) {
          missing = true;
          if (res.missingReason) reasons.push(`incentives_${res.missingReason}`);
        } else {
          sum += res.usd;
        }
      }
      if (!missing) {
        incentives48hUsd = roundTo(sum, 2);
      }
    }

    // Stage 2: only run 8-segment fee integration if coarse rewards >= $60
    if (
      needsPreciseFees &&
      feeToken0Raw != null &&
      feeToken1Raw != null &&
      supplyNow != null &&
      supplyStart != null &&
      accNow != null &&
      startAcc != null &&
      typeof priorIdxRaw === "bigint"
    ) {
      const cf0 = toUsd(chain, feeToken0Raw, token0, priceCache);
      const cf1 = toUsd(chain, feeToken1Raw, token1, priceCache);
      const coarseTotal =
        cf0.usd != null && cf1.usd != null
          ? cf0.usd + cf1.usd + (incentives48hUsd ?? 0)
          : null;

      if (coarseTotal == null || coarseTotal >= COARSE_FILTER_MIN_USD) {
        const stepSecs = Math.floor(
          (blockTimestamp - tStart) / FEE_INTEGRATION_SEGMENTS,
        );
        const midTimestamps: number[] = [];
        for (let k = 1; k < FEE_INTEGRATION_SEGMENTS; k++) {
          midTimestamps.push(tStart + k * stepSecs);
        }

        const [
          midIndicesRaw,
          midSuppliesRaw,
          startCpRaw,
          nextCpRaw,
          nextAccRaw,
        ] = await Promise.all([
          Promise.all(
            midTimestamps.map((ts) =>
              rpc.read(vrm, "getPriorSupplyIndex", [BigInt(ts)]),
            ),
          ),
          Promise.all(
            midTimestamps.map((ts) => rpc.read(vrm, "supplyAt", [BigInt(ts)])),
          ),
          rpc.read(vrm, "globalRewardPointHistory", [priorIdxRaw]),
          rpc.read(vrm, "globalRewardPointHistory", [priorIdxRaw + 1n]),
          rpc.read(vrm, "feeRewardPerVotingPowerAt", [priorIdxRaw + 1n]),
        ]);

        const allMidValid =
          midIndicesRaw.every((v) => typeof v === "bigint") &&
          midSuppliesRaw.every((v) => typeof v === "bigint");

        if (!allMidValid) {
          feeToken0Raw = null;
          feeToken1Raw = null;
          reasons.push("vrm_fees_48h_read_failed");
        } else {
          const priorIndices: bigint[] = [
            priorIdxRaw,
            ...(midIndicesRaw as bigint[]),
          ];
          const supplies: bigint[] = [
            supplyStart,
            ...(midSuppliesRaw as bigint[]),
            supplyNow,
          ];

          const accByIndex = new Map<
            string,
            readonly [bigint, bigint, bigint, bigint]
          >();
          accByIndex.set(priorIdxRaw.toString(), startAcc);

          const extraIndices = Array.from(
            new Set(
              priorIndices
                .map((idx) => idx.toString())
                .filter((k) => k !== priorIdxRaw.toString()),
            ),
          ).map((s) => BigInt(s));

          const extraAccRaw = await Promise.all(
            extraIndices.map((idx) =>
              rpc.read(vrm, "feeRewardPerVotingPowerAt", [idx]),
            ),
          );

          let extraOk = true;
          for (let i = 0; i < extraIndices.length; i++) {
            const rawVal = extraAccRaw[i];
            if (Array.isArray(rawVal) && rawVal.length >= 2) {
              accByIndex.set(
                extraIndices[i]!.toString(),
                rawVal as unknown as readonly [bigint, bigint, bigint, bigint],
              );
            } else {
              extraOk = false;
              break;
            }
          }

          if (!extraOk) {
            feeToken0Raw = null;
            feeToken1Raw = null;
            reasons.push("vrm_fees_48h_read_failed");
          } else {
            const startCpTs = Number(
              (startCpRaw as { ts?: number | bigint } | null)?.ts ??
                (Array.isArray(startCpRaw) ? startCpRaw[2] : 0) ??
                0,
            );
            if (startCpTs > 0 && startCpTs < tStart) {
              const nextCpTs = Number(
                (nextCpRaw as { ts?: number | bigint } | null)?.ts ??
                  (Array.isArray(nextCpRaw) ? nextCpRaw[2] : 0) ??
                  0,
              );
              const nextAcc =
                Array.isArray(nextAccRaw) && nextAccRaw.length >= 2
                  ? (nextAccRaw as unknown as readonly [
                      bigint,
                      bigint,
                      bigint,
                      bigint,
                    ])
                  : null;

              let endTs = 0;
              let endAccForInterp: readonly [
                bigint,
                bigint,
                bigint,
                bigint,
              ] | null = null;
              if (nextCpTs > tStart && nextAcc != null) {
                endTs = nextCpTs;
                endAccForInterp = nextAcc;
              } else if (nextCpTs === 0 && blockTimestamp > tStart) {
                endTs = blockTimestamp;
                endAccForInterp = accNow;
              }

              if (endTs > startCpTs && endAccForInterp != null) {
                const before = BigInt(tStart - startCpTs);
                const span = BigInt(endTs - startCpTs);
                const interp0 =
                  endAccForInterp[0] > startAcc[0]
                    ? startAcc[0] +
                      ((endAccForInterp[0] - startAcc[0]) * before) / span
                    : startAcc[0];
                const interp1 =
                  endAccForInterp[1] > startAcc[1]
                    ? startAcc[1] +
                      ((endAccForInterp[1] - startAcc[1]) * before) / span
                    : startAcc[1];
                accByIndex.set(priorIdxRaw.toString(), [
                  interp0,
                  interp1,
                  startAcc[2],
                  startAcc[3],
                ]);
              }
            }

            let sum0 = 0n;
            let sum1 = 0n;
            for (let k = 0; k < FEE_INTEGRATION_SEGMENTS; k++) {
              const sAcc = accByIndex.get(priorIndices[k]!.toString())!;
              const eAcc =
                k === FEE_INTEGRATION_SEGMENTS - 1
                  ? accNow
                  : accByIndex.get(priorIndices[k + 1]!.toString())!;
              const dAcc0 = eAcc[0] > sAcc[0] ? eAcc[0] - sAcc[0] : 0n;
              const dAcc1 = eAcc[1] > sAcc[1] ? eAcc[1] - sAcc[1] : 0n;
              const segSupply = (supplies[k]! + supplies[k + 1]!) / 2n;
              sum0 += (dAcc0 * segSupply) / FEE_PRECISION;
              sum1 += (dAcc1 * segSupply) / FEE_PRECISION;
            }
            feeToken0Raw = sum0;
            feeToken1Raw = sum1;
          }
        }
      }
    }

    let fees48hUsd: number | null = null;
    if (feeToken0Raw != null && feeToken1Raw != null) {
      const f0 = toUsd(chain, feeToken0Raw, token0, priceCache);
      const f1 = toUsd(chain, feeToken1Raw, token1, priceCache);
      if (f0.usd != null && f1.usd != null) {
        fees48hUsd = roundTo(f0.usd + f1.usd, 2);
      } else {
        if (f0.missingReason) reasons.push(`fees_${f0.missingReason}`);
        if (f1.missingReason) reasons.push(`fees_${f1.missingReason}`);
      }
    }

    const uniqueReasons = Array.from(new Set(reasons));
    const degraded =
      uniqueReasons.length > 0 || fees48hUsd == null || incentives48hUsd == null;

    const rewards48hUsd =
      !degraded && fees48hUsd != null && incentives48hUsd != null
        ? roundTo(fees48hUsd + incentives48hUsd, 2)
        : null;

    let stakeAprPct: number | null = null;
    if (
      rewards48hUsd != null &&
      allocationPower != null &&
      allocationPower > 0 &&
      aeroPriceUsd != null &&
      aeroPriceUsd > 0
    ) {
      stakeAprPct = roundTo(
        ((rewards48hUsd * (365 / 2)) / (allocationPower * aeroPriceUsd)) * 100,
        2,
      );
    }

    const feeSharePct =
      fees48hUsd != null && rewards48hUsd != null && rewards48hUsd > 0
        ? roundTo((fees48hUsd / rewards48hUsd) * 100, 2)
        : null;

    return {
      chain,
      chainId,
      address: poolAddr,
      gauge,
      vrm,
      symbol,
      token0,
      token1,
      allocationPower,
      fees48hUsd,
      incentives48hUsd,
      rewards48hUsd,
      stakeAprPct,
      feeSharePct,
      degraded,
      degradedReasons: uniqueReasons,
    };
  }

  await Promise.all(
    activeChains.map(async ({ rpc, gauges }) => {
      assertLive(signal);
      let cursor = 0;

      async function worker() {
        while (cursor < gauges.length) {
          assertLive(signal);
          const idx = cursor++;
          const gauge = gauges[idx]!;
          let pool: ScreenedPool;
          try {
            pool = await scanSingleGauge(rpc, gauge);
          } catch (e: unknown) {
            if ((e as { name?: string })?.name === "AbortError") throw e;
            pool = {
              chain: rpc.cfg.key,
              chainId: rpc.chainId,
              address: gauge,
              gauge,
              vrm: null,
              symbol: `${gauge.slice(0, 6)}…${gauge.slice(-4)}`,
              token0: null,
              token1: null,
              allocationPower: null,
              fees48hUsd: null,
              incentives48hUsd: null,
              rewards48hUsd: null,
              stakeAprPct: null,
              feeSharePct: null,
              degraded: true,
              degradedReasons: ["onchain_fetch_failed"],
            };
          }
          results.push(pool);
          scanned++;
          if (pool.degraded) {
            degradedCount++;
          } else if (
            pool.rewards48hUsd != null &&
            pool.rewards48hUsd >= minRewardsUsd
          ) {
            passed++;
          }
          onPool?.(pool);
          emitProgress({
            phase: "scan",
            currentChain: rpc.cfg.key,
            scanned,
            total,
            passed,
            degraded: degradedCount,
            aeroPriceUsd,
            coverage: [...coverage],
            message: `[${rpc.cfg.label}] ${pool.symbol} (${scanned}/${total})`,
          });
        }
      }

      const workers = Array.from(
        { length: Math.min(POOL_CONCURRENCY, Math.max(1, gauges.length)) },
        () => worker(),
      );
      await Promise.all(workers);
    }),
  );

  emitProgress({
    phase: "done",
    currentChain: null,
    scanned,
    total,
    passed,
    degraded: degradedCount,
    aeroPriceUsd,
    coverage: [...coverage],
    message: `Done · ${scanned}/${total} scanned across ${coverage.filter((c) => c.ok).length}/${SCREENER_NETWORKS.length} chains`,
  });

  return {
    aeroPriceUsd,
    totalScanned: scanned,
    degradedCount,
    coverage,
    pools: results,
  };
}
