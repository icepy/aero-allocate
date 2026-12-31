#!/usr/bin/env node
/**
 * 统计 Base 链 sAERO (VotingEscrow) 的全部活跃 NFT、独立持有者数量、总锁仓量及持仓分布。
 *
 * 用法：
 *   npx tsx --env-file=.env scripts/saero-holders.mts
 *   npx tsx --env-file=.env scripts/saero-holders.mts --top 30 --out /tmp/saero-holders.json
 *   npx tsx --env-file=.env scripts/saero-holders.mts --cu 240 --no-nft-api
 */

import fs from "node:fs";
import { parseArgs } from "node:util";
import {
  decodeFunctionResult,
  encodeFunctionData,
  formatUnits,
  parseAbi,
  type Address,
} from "viem";
import { VOTING_ESCROW } from "../lib/ledger/engine";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const MULTICALL_CHUNK = 200;
const DEFAULT_CU_PER_SEC = 240;

const multicallAbi = parseAbi([
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])",
]);

const veAbi = parseAbi([
  "function totalSupply() view returns (uint256)",
  "function tokenByIndex(uint256) view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  "function staked(uint256) view returns (uint128 amount, uint48 end, bool isPermanent)",
  "function locked(uint256) view returns (int128 amount, uint256 end, bool isPermanent)",
]);

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

class BaseRpc {
  private readonly url: string;
  private nextId = 1;
  private nextSendAt = 0;
  private readonly cuPerSec: number;
  blockTag = "latest";
  blockNumber = 0;
  blockTs = 0;

  constructor(key: string, cuPerSec: number) {
    this.url = `https://base-mainnet.g.alchemy.com/v2/${key}`;
    this.cuPerSec = Math.max(26, cuPerSec);
  }

  private async pace(cuCost: number) {
    const now = Date.now();
    const startAt = Math.max(now, this.nextSendAt);
    const waitMs = startAt - now;
    this.nextSendAt = startAt + Math.ceil((cuCost / this.cuPerSec) * 1000);
    if (waitMs > 0) await sleep(waitMs);
  }

  async raw(method: string, params: unknown[]): Promise<unknown> {
    const cuCost = method === "eth_getBlockByNumber" ? 16 : 26;
    for (let attempt = 0; attempt < 6; attempt++) {
      await this.pace(cuCost);
      const res = await fetch(this.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: this.nextId++,
          method,
          params,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          result?: unknown;
          error?: { code?: number; message?: string };
        };
        if (json.error) {
          const msg = String(json.error.message ?? "").toLowerCase();
          if (
            json.error.code === 429 ||
            msg.includes("compute units") ||
            msg.includes("rate limit")
          ) {
            const wait = 800 * 2 ** attempt;
            this.nextSendAt = Math.max(this.nextSendAt, Date.now() + wait);
            await sleep(wait);
            continue;
          }
          throw new Error(`${method}: ${json.error.message ?? "RPC error"}`);
        }
        return json.result;
      }
      if (res.status === 429 || res.status >= 500) {
        const wait = 800 * 2 ** attempt;
        this.nextSendAt = Math.max(this.nextSendAt, Date.now() + wait);
        await sleep(wait);
        continue;
      }
      throw new Error(`${method}: HTTP ${res.status}`);
    }
    throw new Error(`${method}: retries exhausted`);
  }

  async init() {
    const blockHex = String(await this.raw("eth_blockNumber", []));
    this.blockTag = blockHex;
    this.blockNumber = Number(blockHex);
    const blk = (await this.raw("eth_getBlockByNumber", [blockHex, false])) as {
      timestamp?: string;
    } | null;
    this.blockTs = Number(blk?.timestamp ?? 0);
  }

  async callSingle(
    to: Address,
    functionName: "totalSupply" | "staked" | "locked",
    args: readonly unknown[] = [],
  ): Promise<unknown> {
    const data = encodeFunctionData({
      abi: veAbi,
      functionName: functionName as never,
      args: args as never,
    });
    try {
      const raw = (await this.raw("eth_call", [{ to, data }, this.blockTag])) as `0x${string}`;
      if (!raw || raw === "0x") return null;
      return decodeFunctionResult({
        abi: veAbi,
        functionName: functionName as never,
        data: raw,
      });
    } catch {
      return null;
    }
  }

  async multicall<T>(
    calls: Array<{
      to: Address;
      functionName: "tokenByIndex" | "ownerOf" | "staked" | "locked";
      args: readonly unknown[];
    }>,
  ): Promise<Array<T | null>> {
    const out: Array<T | null> = [];
    for (let i = 0; i < calls.length; i += MULTICALL_CHUNK) {
      const slice = calls.slice(i, i + MULTICALL_CHUNK);
      const mcCalls = slice.map((c) => ({
        target: c.to,
        allowFailure: true,
        callData: encodeFunctionData({
          abi: veAbi,
          functionName: c.functionName as never,
          args: c.args as never,
        }),
      }));
      const data = encodeFunctionData({
        abi: multicallAbi,
        functionName: "aggregate3",
        args: [mcCalls],
      });
      const raw = (await this.raw("eth_call", [
        { to: MULTICALL3, data },
        this.blockTag,
      ])) as `0x${string}`;
      const decoded = decodeFunctionResult({
        abi: multicallAbi,
        functionName: "aggregate3",
        data: raw,
      });
      for (let j = 0; j < slice.length; j++) {
        const entry = decoded[j]!;
        if (!entry.success || !entry.returnData || entry.returnData === "0x") {
          out.push(null);
          continue;
        }
        try {
          out.push(
            decodeFunctionResult({
              abi: veAbi,
              functionName: slice[j]!.functionName as never,
              data: entry.returnData,
            }) as T,
          );
        } catch {
          out.push(null);
        }
      }
      if ((i + slice.length) % 2000 < MULTICALL_CHUNK || i + slice.length === calls.length) {
        process.stderr.write(
          `\r[multicall] ${slice[0]?.functionName ?? ""} ${i + slice.length}/${calls.length}`,
        );
      }
    }
    if (calls.length > 0) process.stderr.write("\n");
    return out;
  }
}

interface OwnerTokenPair {
  tokenId: bigint;
  owner: string;
}

async function fetchOwnersViaAlchemyNftApi(
  key: string,
): Promise<OwnerTokenPair[] | null> {
  const pairs: OwnerTokenPair[] = [];
  let pageKey: string | undefined;
  let pages = 0;

  try {
    do {
      const url = new URL(
        `https://base-mainnet.g.alchemy.com/nft/v3/${key}/getOwnersForContract`,
      );
      url.searchParams.set("contractAddress", VOTING_ESCROW);
      url.searchParams.set("withTokenBalances", "true");
      if (pageKey) url.searchParams.set("pageKey", pageKey);

      const res = await fetch(url);
      if (!res.ok) return null;
      const json = (await res.json()) as {
        owners?: Array<{
          ownerAddress?: string;
          tokenBalances?: Array<{ tokenId?: string; balance?: string }>;
        }>;
        pageKey?: string;
      };
      if (!Array.isArray(json.owners)) return null;

      for (const o of json.owners) {
        const owner = o.ownerAddress?.toLowerCase();
        if (!owner || owner === ZERO_ADDR) continue;
        for (const tb of o.tokenBalances ?? []) {
          if (!tb.tokenId) continue;
          if (tb.balance != null && BigInt(tb.balance) <= 0n) continue;
          pairs.push({ tokenId: BigInt(tb.tokenId), owner });
        }
      }
      pages++;
      pageKey = json.pageKey;
      process.stderr.write(
        `\r[nft-api] page ${pages}, pairs=${pairs.length}`,
      );
    } while (pageKey);

    process.stderr.write("\n");
    return pairs.length > 0 ? pairs : null;
  } catch {
    return null;
  }
}

async function fetchOwnersViaOnchainEnumerable(
  rpc: BaseRpc,
): Promise<OwnerTokenPair[]> {
  const totalRaw = await rpc.callSingle(VOTING_ESCROW, "totalSupply");
  const total = Number((totalRaw as bigint | null) ?? 0n);
  if (total <= 0) throw new Error("totalSupply() returned 0 or failed");

  console.error(`[onchain] totalSupply = ${total}, enumerating tokenByIndex…`);
  const tokenIdsRaw = await rpc.multicall<bigint>(
    Array.from({ length: total }, (_, i) => ({
      to: VOTING_ESCROW,
      functionName: "tokenByIndex",
      args: [BigInt(i)],
    })),
  );
  const tokenIds = tokenIdsRaw.filter((id): id is bigint => id != null);

  console.error(`[onchain] reading ownerOf for ${tokenIds.length} NFTs…`);
  const ownersRaw = await rpc.multicall<string>(
    tokenIds.map((id) => ({
      to: VOTING_ESCROW,
      functionName: "ownerOf",
      args: [id],
    })),
  );

  const pairs: OwnerTokenPair[] = [];
  for (let i = 0; i < tokenIds.length; i++) {
    const owner = ownersRaw[i]?.toLowerCase();
    if (!owner || owner === ZERO_ADDR) continue;
    pairs.push({ tokenId: tokenIds[i]!, owner });
  }
  return pairs;
}

function fmtAero(wei: bigint): string {
  const num = Number(formatUnits(wei, 18));
  return num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtPct(part: bigint, total: bigint): string {
  if (total <= 0n) return "0.00%";
  const bps = Number((part * 10000n) / total);
  return `${(bps / 100).toFixed(2)}%`;
}

function fmtCountPct(part: number, total: number): string {
  if (total <= 0) return "0.00%";
  return `${((part / total) * 100).toFixed(2)}%`;
}

function shortAddr(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

// ---------- 主流程 ----------

const { values } = parseArgs({
  options: {
    cu: { type: "string" },
    top: { type: "string" },
    out: { type: "string" },
    "no-nft-api": { type: "boolean", default: false },
  },
});

const key = process.env.ALCHEMY_KEY?.trim();
if (!key) {
  console.error(
    "Missing ALCHEMY_KEY. Run with: npx tsx --env-file=.env scripts/saero-holders.mts",
  );
  process.exit(1);
}

const cuPerSec = values.cu ? Number(values.cu) : DEFAULT_CU_PER_SEC;
const topN = Math.max(5, Math.min(100, values.top ? Number(values.top) : 20));

const rpc = new BaseRpc(key, Number.isFinite(cuPerSec) ? cuPerSec : DEFAULT_CU_PER_SEC);
await rpc.init();
console.error(
  `[init] Base block ${rpc.blockNumber} (${new Date(rpc.blockTs * 1000).toISOString()})`,
);

let pairs: OwnerTokenPair[] | null = null;
let discoverySource = "alchemy_nft_api";
if (!values["no-nft-api"]) {
  pairs = await fetchOwnersViaAlchemyNftApi(key);
}
if (!pairs) {
  discoverySource = "onchain_enumerable";
  pairs = await fetchOwnersViaOnchainEnumerable(rpc);
}

if (pairs.length === 0) {
  console.error("No sAERO NFTs found.");
  process.exit(1);
}

// 探测 staked vs locked
const probeId = pairs[0]!.tokenId;
const stakedProbe = await rpc.callSingle(VOTING_ESCROW, "staked", [probeId]);
const stakeFn: "staked" | "locked" = stakedProbe != null ? "staked" : "locked";
console.error(
  `[lock] reading ${stakeFn}() for ${pairs.length} NFTs via Multicall3…`,
);

const lockRows = await rpc.multicall<readonly [bigint, bigint | number, boolean]>(
  pairs.map((p) => ({
    to: VOTING_ESCROW,
    functionName: stakeFn,
    args: [p.tokenId],
  })),
);

interface HolderStat {
  address: string;
  nftCount: number;
  totalAero: bigint;
  permanentAero: bigint;
  timedAero: bigint;
  zeroCount: number;
}

const holdersMap = new Map<string, HolderStat>();
let totalAero = 0n;
let totalPermanentAero = 0n;
let totalTimedAero = 0n;
let activeNftsWithLock = 0;
let zeroLockNfts = 0;

for (let i = 0; i < pairs.length; i++) {
  const { owner } = pairs[i]!;
  const row = lockRows[i];
  const rawAmt = row ? BigInt(row[0] ?? 0n) : 0n;
  const amount = rawAmt > 0n ? rawAmt : 0n;
  const isPermanent = Boolean(row?.[2]);

  totalAero += amount;
  if (amount > 0n) {
    activeNftsWithLock++;
    if (isPermanent) totalPermanentAero += amount;
    else totalTimedAero += amount;
  } else {
    zeroLockNfts++;
  }

  let h = holdersMap.get(owner);
  if (!h) {
    h = {
      address: owner,
      nftCount: 0,
      totalAero: 0n,
      permanentAero: 0n,
      timedAero: 0n,
      zeroCount: 0,
    };
    holdersMap.set(owner, h);
  }
  h.nftCount++;
  h.totalAero += amount;
  if (amount > 0n) {
    if (isPermanent) h.permanentAero += amount;
    else h.timedAero += amount;
  } else {
    h.zeroCount++;
  }
}

const holders = [...holdersMap.values()].sort((a, b) =>
  b.totalAero > a.totalAero ? 1 : b.totalAero < a.totalAero ? -1 : b.nftCount - a.nftCount,
);
const activeHolders = holders.filter((h) => h.totalAero > 0n);

// 中位数（仅统计持仓 > 0 的地址）
const medianAero =
  activeHolders.length === 0
    ? 0n
    : activeHolders.length % 2 === 1
      ? activeHolders[Math.floor(activeHolders.length / 2)]!.totalAero
      : (activeHolders[activeHolders.length / 2 - 1]!.totalAero +
          activeHolders[activeHolders.length / 2]!.totalAero) /
        2n;

const avgAero =
  activeHolders.length > 0 ? totalAero / BigInt(activeHolders.length) : 0n;

// 按锁仓 AERO 规模分桶（按地址汇总）
const E18 = 10n ** 18n;
const aeroBuckets: Array<{
  label: string;
  min: bigint;
  max: bigint | null;
  holders: number;
  nfts: number;
  aero: bigint;
}> = [
  { label: "0 (空壳/已解锁)", min: 0n, max: 0n, holders: 0, nfts: 0, aero: 0n },
  { label: "(0, 100)", min: 1n, max: 100n * E18 - 1n, holders: 0, nfts: 0, aero: 0n },
  { label: "[100, 1,000)", min: 100n * E18, max: 1_000n * E18 - 1n, holders: 0, nfts: 0, aero: 0n },
  { label: "[1,000, 10,000)", min: 1_000n * E18, max: 10_000n * E18 - 1n, holders: 0, nfts: 0, aero: 0n },
  { label: "[10,000, 100,000)", min: 10_000n * E18, max: 100_000n * E18 - 1n, holders: 0, nfts: 0, aero: 0n },
  { label: "[100,000, 1,000,000)", min: 100_000n * E18, max: 1_000_000n * E18 - 1n, holders: 0, nfts: 0, aero: 0n },
  { label: "≥ 1,000,000", min: 1_000_000n * E18, max: null, holders: 0, nfts: 0, aero: 0n },
];

for (const h of holders) {
  const b = aeroBuckets.find(
    (x) => h.totalAero >= x.min && (x.max === null || h.totalAero <= x.max),
  );
  if (b) {
    b.holders++;
    b.nfts += h.nftCount;
    b.aero += h.totalAero;
  }
}

// 按单地址持有 NFT 数量分桶
const nftCountBuckets = [
  { label: "1 NFT", min: 1, max: 1, holders: 0, nfts: 0, aero: 0n },
  { label: "2–3 NFTs", min: 2, max: 3, holders: 0, nfts: 0, aero: 0n },
  { label: "4–10 NFTs", min: 4, max: 10, holders: 0, nfts: 0, aero: 0n },
  { label: "> 10 NFTs", min: 11, max: Infinity, holders: 0, nfts: 0, aero: 0n },
];

for (const h of holders) {
  const b = nftCountBuckets.find((x) => h.nftCount >= x.min && h.nftCount <= x.max);
  if (b) {
    b.holders++;
    b.nfts += h.nftCount;
    b.aero += h.totalAero;
  }
}

const topSum = (k: number) =>
  holders.slice(0, k).reduce((s, h) => s + h.totalAero, 0n);

// ---------- 终端报告输出 ----------

console.log("\n============================================================");
console.log("  sAERO (VotingEscrow) 持有者分布统计");
console.log("============================================================");
console.log(`合约地址       : ${VOTING_ESCROW} (Base)`);
console.log(`统计区块       : #${rpc.blockNumber} (${new Date(rpc.blockTs * 1000).toISOString()})`);
console.log(`数据源         : ${discoverySource} + ${stakeFn}()`);
console.log("------------------------------------------------------------");
console.log(`活跃 NFT 总数  : ${pairs.length.toLocaleString()} 个（有锁仓 ${activeNftsWithLock.toLocaleString()} / 零锁仓 ${zeroLockNfts.toLocaleString()}）`);
console.log(`持有地址总数   : ${holders.length.toLocaleString()} 个（有锁仓 ${activeHolders.length.toLocaleString()} 个）`);
console.log(`总锁仓 AERO    : ${fmtAero(totalAero)} AERO`);
console.log(`  - 永久锁仓   : ${fmtAero(totalPermanentAero)} AERO (${fmtPct(totalPermanentAero, totalAero)})`);
console.log(`  - 定期衰减   : ${fmtAero(totalTimedAero)} AERO (${fmtPct(totalTimedAero, totalAero)})`);
console.log(`人均锁仓(>0)   : ${fmtAero(avgAero)} AERO`);
console.log(`中位数锁仓(>0) : ${fmtAero(medianAero)} AERO`);
console.log("------------------------------------------------------------");
console.log("集中度（按地址汇总锁仓量）：");
console.log(`  Top 1   : ${fmtAero(topSum(1))} AERO (${fmtPct(topSum(1), totalAero)})`);
console.log(`  Top 10  : ${fmtAero(topSum(10))} AERO (${fmtPct(topSum(10), totalAero)})`);
console.log(`  Top 50  : ${fmtAero(topSum(50))} AERO (${fmtPct(topSum(50), totalAero)})`);
console.log(`  Top 100 : ${fmtAero(topSum(100))} AERO (${fmtPct(topSum(100), totalAero)})`);
console.log("============================================================\n");

console.log("【1. 按地址总锁仓量分布】");
console.table(
  aeroBuckets.map((b) => ({
    锁仓区间_AERO: b.label,
    地址数: b.holders,
    地址占比: fmtCountPct(b.holders, holders.length),
    NFT数: b.nfts,
    总锁仓_AERO: fmtAero(b.aero),
    锁仓占比: fmtPct(b.aero, totalAero),
  })),
);

console.log("【2. 按单地址持有 NFT 数量分布】");
console.table(
  nftCountBuckets.map((b) => ({
    持有NFT数: b.label,
    地址数: b.holders,
    地址占比: fmtCountPct(b.holders, holders.length),
    NFT总数: b.nfts,
    总锁仓_AERO: fmtAero(b.aero),
    锁仓占比: fmtPct(b.aero, totalAero),
  })),
);

console.log(`【3. Top ${topN} 持有者】`);
console.table(
  holders.slice(0, topN).map((h, idx) => ({
    排名: idx + 1,
    地址: shortAddr(h.address),
    完整地址: h.address,
    NFT数: h.nftCount,
    锁仓_AERO: fmtAero(h.totalAero),
    占比: fmtPct(h.totalAero, totalAero),
    永久锁仓占比: fmtPct(h.permanentAero, h.totalAero),
  })),
);

if (values.out) {
  const payload = {
    contract: VOTING_ESCROW,
    chain: "base",
    blockNumber: rpc.blockNumber,
    blockTimestamp: rpc.blockTs,
    generatedAt: new Date().toISOString(),
    discoverySource,
    stakeFn,
    summary: {
      totalNfts: pairs.length,
      activeNftsWithLock,
      zeroLockNfts,
      totalHolders: holders.length,
      activeHoldersWithLock: activeHolders.length,
      totalLockedAero: formatUnits(totalAero, 18),
      permanentLockedAero: formatUnits(totalPermanentAero, 18),
      timedLockedAero: formatUnits(totalTimedAero, 18),
      avgLockedAero: formatUnits(avgAero, 18),
      medianLockedAero: formatUnits(medianAero, 18),
      concentration: {
        top1Pct: fmtPct(topSum(1), totalAero),
        top10Pct: fmtPct(topSum(10), totalAero),
        top50Pct: fmtPct(topSum(50), totalAero),
        top100Pct: fmtPct(topSum(100), totalAero),
      },
    },
    aeroBuckets: aeroBuckets.map((b) => ({
      label: b.label,
      holders: b.holders,
      nfts: b.nfts,
      aero: formatUnits(b.aero, 18),
      share: fmtPct(b.aero, totalAero),
    })),
    nftCountBuckets: nftCountBuckets.map((b) => ({
      label: b.label,
      holders: b.holders,
      nfts: b.nfts,
      aero: formatUnits(b.aero, 18),
      share: fmtPct(b.aero, totalAero),
    })),
    topHolders: holders.slice(0, Math.max(topN, 100)).map((h, idx) => ({
      rank: idx + 1,
      address: h.address,
      nftCount: h.nftCount,
      lockedAero: formatUnits(h.totalAero, 18),
      permanentAero: formatUnits(h.permanentAero, 18),
      share: fmtPct(h.totalAero, totalAero),
    })),
  };
  fs.writeFileSync(values.out, JSON.stringify(payload, null, 2));
  console.log(`\n已导出完整 JSON 至: ${values.out}`);
}
