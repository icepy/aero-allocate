// lib/ledger/engine.ts

import {
  encodeFunctionData,
  decodeFunctionResult,
  formatUnits,
  parseAbi,
} from 'viem'

export const VOTING_ESCROW = '0xBF7977E1521e9a3032bf7243Ee4712f311f13915' as const
export const AERO_TOKEN = '0x3f5bF3EdAc59d650D8fDf9657a71F2f904A3a4Ee' as const
const ZERO_GAUGE = '0x0000000000000000000000000000000000000000'
const PRECISION = 10n ** 18n
const FEE_PRECISION = 10n ** 24n
const LAUNCH_TS = Math.floor(Date.UTC(2026, 9, 21) / 1000)
const BATCH_SIZE = 10           // 免费档 10 个/批（260 CU/批），配合 240 CU/s 限速避免触发 429
const CONCURRENCY = 1
const DEFAULT_CU_PER_SEC = 240  // Alchemy 免费档上限 300 CU/s，留 20% 余量
const DAY_SECS = 86_400

type ChainKey = 'base' | 'op' | 'arb' | 'eth' | 'ink' | 'robinhood' | 'arc' | 'elysium'

const NETWORKS: { key: ChainKey; host: string; registry: `0x${string}` }[] = [
  { key: 'base', host: 'base-mainnet', registry: '0x7b2A2c12dC5Ea2a31455952a05031C3E4BB28F3E' },
  { key: 'op', host: 'opt-mainnet', registry: '0xb6F9705A631CC1C0E8570FFde48882C95E2Df408' },
  { key: 'arb', host: 'arb-mainnet', registry: '0x9E635b2c689fC52201DF7eF1C9FA607c2F58f666' },
  { key: 'eth', host: 'eth-mainnet', registry: '0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239' },
  { key: 'ink', host: 'ink-mainnet', registry: '0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239' },
  { key: 'robinhood', host: 'robinhood-mainnet', registry: '0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239' },
  { key: 'arc', host: 'arc-mainnet', registry: '0xCe44907DC45D3BFa3f5f6035B0e6E8B22D780A42' },
  { key: 'elysium', host: 'elysium-mainnet', registry: '0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239' },
]

// DefiLlama Coins API 链名映射（注意 op/arb/eth 与内部 ChainKey 不同）
const LLAMA_CHAIN: Record<ChainKey, string> = {
  base: 'base',
  op: 'optimism',
  arb: 'arbitrum',
  eth: 'ethereum',
  ink: 'ink',
  robinhood: 'robinhood',
  arc: 'arc',
  elysium: 'elysium',
}

const llamaCoinId = (chainKey: string, token: string) =>
  `${LLAMA_CHAIN[chainKey as ChainKey] ?? chainKey}:${token}`

export const CHAIN_KEYS = NETWORKS.map((n) => n.key)

const abi = parseAbi([
  'function allocatedGauges(uint256) view returns (address[])',
  'function allocations(uint256,address) view returns (uint128)',
  'function gaugeFactories() view returns (address[])',
  'function factoryToGauges(address) view returns (address[])',
  'function gaugeToRewards(address) view returns (address)',
  'function gaugeToTarget(address) view returns (address)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function globalCheckpointIndex() view returns (uint256)',
  'function globalRewardPointHistory(uint256) view returns (int128 bias, int128 slope, uint48 ts, uint128 permanentStakeBalance, uint48 zeroSupplySeconds)',
  'function userRewardCheckpointIndex(uint256) view returns (uint256)',
  'function userRewardPointHistory(uint256,uint256) view returns (int128 bias, int128 slope, uint48 ts, uint128 permanent)',
  'function balanceOfNFTAt(uint256,uint256) view returns (uint256)',
  'function supplyAt(uint256) view returns (uint256)',
  'function feeRewardPerVotingPower() view returns (uint256,uint256,uint256,uint256)',
  'function feeRewardPerVotingPowerAt(uint256) view returns (uint256,uint256,uint256,uint256)',
  'function incentiveCount() view returns (uint256)',
  'function incentive(uint256) view returns (address token, uint256 amount, uint256 rate, uint48 start, uint48 end, address creator)',
  'function earnedFees(uint256,uint256) view returns (uint256,uint256)',
  'function earnedIncentives(uint256,uint256,uint256) view returns (uint256)',
  'function feeClaimState(uint256) view returns (uint64,uint64)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function token() view returns (address)',
  'function staked(uint256) view returns (uint128 amount, uint48 end, bool isPermanent)',
  'function locked(uint256) view returns (int128 amount, uint256 end, bool isPermanent)',
  'function TOKEN() view returns (address)',
  'function ACCUMULATOR_ORIGIN() view returns (uint256)',
])

// ---------- 公开类型（兼容原有字段，新增字段均标注 [新增]） ----------

export interface TokenAmount {
  chain: string
  token: string
  symbol: string
  amount: string
  decimals: number | null
  price: number | null
  priceTs: number
  usdc: number | null
}

export interface UnclaimedRow {
  chain: string
  gauge: string
  pool: string
  symbol: string
  token: string
  tokenSymbol: string
  amount: string
  decimals: number | null
  price: number | null
  priceTs: number
  usdc: number | null
}

export interface UnclaimedNft {
  tokenId: string
  claimed: boolean
  lastClaimTs: number
  asOf: number
  unclaimed: UnclaimedRow[]
}

export const LEDGER_VERSION = 5 as const
export const UNCLAIMED_VERSION = 1 as const
const MAXTIME = 126144000n

export interface UnclaimedFile {
  version: typeof UNCLAIMED_VERSION
  generatedAt: string
  coverage: { chain: string; pools: number; ok: boolean; error?: string }[]
  nfts: UnclaimedNft[]
}

export interface UnclaimedOptions {
  key: string
  tokenIds: string[]
  chainFilter?: string[]
  signal?: AbortSignal
  onProgress?: (e: ProgressEvent) => void
  debug?: boolean
  cuPerSec?: number // [新增] 可选自定义 CU/s 限速（默认 240，适配 Alchemy 免费档）
}

export interface PoolOut {
  chain: string
  chainId: number
  gauge: string
  pool: string
  symbol: string
  vrm: string
  weight: string
  shareOfMonth: number
  accruedFees: TokenAmount[]
  accruedIncentives: TokenAmount[]
}

interface PoolRaw {
  chain: string
  chainId: number
  gauge: string
  pool: string
  symbol: string
  vrm: string
  share: Map<string, bigint>    // key: chain:tokenLower
  incShare: Map<string, bigint> // key: chain:tokenLower
  weight: bigint
}

export type PrincipalSource = 've_archive' | 'vrm_fallback' | 'none' // [新增]

export interface MonthOut {
  coarse: boolean
  idlePower: string
  assignedAvg: string
  apr: number | null
  lockedAvg: string
  lockedFallback: boolean
  poolCount: number
  pools: PoolOut[]
  totals: TokenAmount[]
  totalUsdc: number
  windowStart?: number               // [新增] 当月该 NFT 有效持仓窗口起点（unix 秒）
  windowEnd?: number                 // [新增] 当月该 NFT 有效持仓窗口终点（已截断到 syncTs）
  windowSecs?: number                // [新增] 当月真实锁仓本金 > 0 的累计活跃秒数
  principalUsd?: number              // [新增] 按当前 AERO 价格折算的当月平均锁仓本金（美元）
  principalSource?: PrincipalSource  // [新增] 本金数据来源：ve_archive / vrm_fallback / none
}

export interface NftOut {
  tokenId: string
  held: boolean | null
  yearTotals: TokenAmount[]
  months: Record<string, MonthOut>
}

export interface PortfolioMonth {
  totalUsdc: number
  lockedAvg: string
  windowSecs: number
  apr: number | null
  fallback: boolean
  principalUsd?: number  // [新增] 汇总平均本金（美元）
  activeNfts?: number    // [新增] 当月有真实持仓的 NFT 数量
  windowStart?: number   // [新增] 当月所有活跃 NFT 并集起点
  windowEnd?: number     // [新增] 当月所有活跃 NFT 并集终点
}

export interface LedgerFile {
  version: typeof LEDGER_VERSION
  address?: string
  year: number
  generatedAt: string
  coverage: { chain: string; pools: number; ok: boolean; error?: string }[]
  nfts: NftOut[]
  portfolio: Record<string, PortfolioMonth>
  yearAccruedUsdc: number
  aeroPriceToken: string | null
  aeroPrice: number | null
  aeroPriceTs: number
  yearApr: number | null
  unpricedTokens?: string[] // [新增] 未获取到价格或 decimals 的代币清单（chain:symbol）
  syncTs?: number           // [新增] 统计截止时间（Base 最新区块时间戳）
}

export type ProgressPhase =
  | 'init' | 'scan' | 'timeline' | 'months' | 'price' | 'done' | 'log'

export interface ProgressEvent {
  phase: ProgressPhase
  chain?: string
  done?: number
  total?: number
  message?: string
  tokenId?: string
  gauge?: string
  symbol?: string
  line: string
}

type ProgressInput = Omit<ProgressEvent, 'line'>

export interface RecordEntry { chain: string; to: string; fn: string; args: string; result: any }

export interface RunOptions {
  year: number
  key: string
  chainFilter?: string[]
  monthFilter?: string
  limit?: number
  tokenIds: string[]
  signal?: AbortSignal
  onProgress?: (e: ProgressEvent) => void
  /** 单条 RPC 失败日志 */
  debug?: boolean
  record?: (e: RecordEntry) => void
  replay?: Map<string, string>
  cuPerSec?: number // [新增] 可选自定义 CU/s 限速（默认 240，适配 Alchemy 免费档；付费可调至 5000）
}

// ---------- 小工具 ----------

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const pick = (p: any, i: number, name?: string) => (p == null ? null : Array.isArray(p) ? p[i] : p[name!])
const big = (v: any, d = 0n): bigint => { try { return v == null ? d : BigInt(v) } catch { return d } }
const num = (v: any): number | null => { const n = Number(v); return Number.isFinite(n) ? n : null }

const tokenKey = (chainKey: string, addr: string) => `${chainKey}:${addr.toLowerCase()}`

function isExecutionRevert(err: any): boolean {
  const msg = String(err?.message ?? err ?? '').toLowerCase()
  return (
    msg.includes('execution reverted') ||
    msg.includes('revert') ||
    msg.includes('invalid token id') ||
    msg.includes('erc721: owner query') ||
    msg.includes('nonexistent token')
  )
}

function isRateLimitError(err: any): boolean {
  const code = err?.code
  const msg = String(err?.message ?? err ?? '').toLowerCase()
  return code === 429 || msg.includes('compute units') || msg.includes('rate limit') || msg.includes('too many requests')
}

function assertLive(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('cancelled', 'AbortError')
}

function makeEmit(onProgress?: (e: ProgressEvent) => void) {
  return (evt: ProgressInput) => {
    const line = [
      '[ledger]', evt.phase, evt.chain ?? '',
      evt.done != null ? `${evt.done}/${evt.total ?? '?'}` : '',
      evt.tokenId ? `#${evt.tokenId}` : '', evt.symbol ?? '', evt.message ?? '',
    ].filter(Boolean).join(' ')
    if (onProgress) onProgress({ ...evt, line })
    else console.log(line)
  }
}

interface Point {
  ts: number
  bias: bigint
  slope: bigint
  permanent: bigint
}

function normPoint(p: any): Point | null {
  if (p == null) return null
  const ts = num(pick(p, 2, 'ts'))
  if (ts == null) return null
  return { ts, bias: big(pick(p, 0, 'bias')), slope: big(pick(p, 1, 'slope')), permanent: big(pick(p, 3, 'permanent')) }
}
const globalTs = (p: any) => num(pick(p, 2, 'ts'))
type BigPair = [bigint, bigint]
type Big4 = [bigint, bigint, bigint, bigint]
const acc4 = (p: any): Big4 | null => (p == null ? null : [big(pick(p, 0)), big(pick(p, 1)), big(pick(p, 2)), big(pick(p, 3))])
const feePair = (p: any): BigPair | null => (p == null ? null : [big(pick(p, 0)), big(pick(p, 1))])

function normProg(p: any) {
  if (p == null) return null
  const token = pick(p, 0, 'token')
  if (!token) return null
  return {
    token: String(token),
    rate: big(pick(p, 2, 'rate')),
    start: num(pick(p, 3, 'start')) ?? 0,
    end: num(pick(p, 4, 'end')) ?? 0,
  }
}

const bucket = (): Map<string, bigint> => new Map()
function addTo(map: Map<string, bigint>, key: string, amount: bigint) {
  if (!key || amount <= 0n) return
  map.set(key, (map.get(key) ?? 0n) + amount)
}

function addRaw(map: Map<string, bigint>, key: string, amount: bigint) {
  if (!key) return
  map.set(key, (map.get(key) ?? 0n) + amount)
}

const decayed = (bias: bigint, slope: bigint, ts: number, at: number) => {
  if (slope === 0n) return bias
  if (at <= ts) return bias
  const d = slope * BigInt(at - ts)
  return bias > d ? bias - d : 0n
}

function stakeEndTs(up: Point): number {
  if (up.permanent > 0n) return Number.MAX_SAFE_INTEGER
  if (up.bias <= 0n || up.slope <= 0n) return up.ts
  return up.ts + Number(up.bias / up.slope)
}

function weightAt(up: Point, at: number): bigint {
  if (up.permanent > 0n) return up.permanent
  return decayed(up.bias, up.slope, up.ts, at)
}

function principalFromPoint(up: Point): bigint {
  if (up.permanent > 0n) return up.permanent
  if (up.bias <= 0n || up.slope <= 0n) return 0n
  return up.slope * MAXTIME
}

async function readSupply(ch: Chain, vrm: string, ts: number): Promise<bigint | null> {
  for (let i = 0; i < 3; i++) {
    try { return big(await ch.readStrict(vrm, 'supplyAt', [BigInt(ts)])) } catch { }
  }
  return null
}

async function detectStakeFn(ch: Chain, tokenId: string): Promise<'staked' | 'locked'> {
  const s = await ch.read(VOTING_ESCROW, 'staked', [BigInt(tokenId)])
  if (s != null && pick(s, 0, 'amount') != null) return 'staked'
  const l = await ch.read(VOTING_ESCROW, 'locked', [BigInt(tokenId)])
  if (l != null && pick(l, 0, 'amount') != null) return 'locked'
  return 'staked'
}

async function readStakedAtBlock(
  ch: Chain,
  tokenId: string,
  fn: 'staked' | 'locked',
  blockTag?: string,
): Promise<bigint | null> {
  const res = await ch.read(VOTING_ESCROW, fn, [BigInt(tokenId)], blockTag)
  if (res == null) return null
  const amount = pick(res, 0, 'amount')
  if (amount == null) return null
  const v = BigInt(amount)
  return v > 0n ? v : 0n
}

async function readStaked(ch: Chain, tokenId: string): Promise<bigint | null> {
  const staked = await ch.read(VOTING_ESCROW, 'staked', [BigInt(tokenId)])
  if (staked != null) {
    const amount = pick(staked, 0, 'amount')
    if (amount != null) return BigInt(amount) > 0n ? BigInt(amount) : 0n
  }
  const locked = await ch.read(VOTING_ESCROW, 'locked', [BigInt(tokenId)])
  if (locked != null) {
    const amount = pick(locked, 0, 'amount')
    if (amount != null) return BigInt(amount) > 0n ? BigInt(amount) : 0n
  }
  return null
}

async function readStakeToken(ch: Chain): Promise<string | null> {
  const token = await ch.read(VOTING_ESCROW, 'TOKEN')
  if (token != null) {
    const addr = String(token)
    if (addr && addr.toLowerCase() !== ZERO_GAUGE) return addr
  }
  const token2 = await ch.read(VOTING_ESCROW, 'token')
  if (token2 != null) {
    const addr = String(token2)
    if (addr && addr.toLowerCase() !== ZERO_GAUGE) return addr
  }
  return null
}

async function globalCpIndexAtOrAfter(ch: Chain, vrm: string, lo: number, hi: number, targetTs: number, tsCache: Map<number, number>) {
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    let ts = tsCache.get(mid)
    if (ts === undefined) { ts = globalTs(await ch.readStrict(vrm, 'globalRewardPointHistory', [BigInt(mid)])) ?? 0; tsCache.set(mid, ts) }
    if (ts === targetTs) return mid
    if (ts < targetTs) lo = mid + 1
    else hi = mid
  }
  return lo
}

async function globalCpIndexAtOrBefore(ch: Chain, vrm: string, lo: number, hi: number, targetTs: number, tsCache: Map<number, number>) {
  let l = lo, r = hi
  while (l < r) {
    const mid = l + Math.ceil((r - l) / 2)
    let ts = tsCache.get(mid)
    if (ts === undefined) { ts = globalTs(await ch.readStrict(vrm, 'globalRewardPointHistory', [BigInt(mid)])) ?? 0; tsCache.set(mid, ts) }
    if (ts <= targetTs) l = mid
    else r = mid - 1
  }
  return l
}

// ---------- RPC ----------

interface Pending {
  to: string
  data: string
  functionName: string
  argsKey: string
  blockTag: string
  resolve: (v: any) => void
  reject: (e: any) => void
}

export class Chain {
  cfg: { key: ChainKey; host: string; registry: string }
  rpc: string
  pending: Pending[] = []
  inflight = 0
  id = 1
  calls = 0
  timer: ReturnType<typeof setTimeout> | null = null
  block: string | null = null
  blockNum = 0
  blockTs = 0
  cache = new Map<string, Promise<any>>()
  chainId = 0
  signal?: AbortSignal
  emit: (e: ProgressInput) => void
  debug: boolean
  record?: (e: RecordEntry) => void
  replay?: Map<string, string>
  private nextSendAt = 0
  private cuPerSec: number

  constructor(cfg: { key: ChainKey; host: string; registry: string }, key: string, opts: Partial<RunOptions>) {
    this.cfg = cfg
    this.rpc = `https://${cfg.host}.g.alchemy.com/v2/${key}`
    this.signal = opts.signal
    this.debug = !!opts.debug
    this.emit = makeEmit(opts.onProgress)
    this.record = opts.record
    this.replay = opts.replay
    this.cuPerSec = Math.max(26, opts.cuPerSec ?? DEFAULT_CU_PER_SEC)
  }

  /** 按 CU 消耗匀速排队（同步预留时间槽，raw() 与 flush() 共用无竞态） */
  private async pace(cuCost: number) {
    if (this.replay) return
    const now = Date.now()
    const startAt = Math.max(now, this.nextSendAt)
    const waitMs = startAt - now
    const durationMs = Math.ceil((cuCost / this.cuPerSec) * 1000)
    this.nextSendAt = startAt + durationMs
    if (waitMs > 0) {
      this.assertLiveSwept()
      await sleep(waitMs)
      this.assertLiveSwept()
    }
  }

  private rateBackoffMs(r: Response | null, attempt: number): number {
    const retryAfterSec = r ? Number(r.headers.get('retry-after')) : NaN
    if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) return Math.ceil(retryAfterSec * 1000)
    return 800 * 2 ** attempt + Math.floor(Math.random() * 400)
  }

  async init() {
    this.assertLiveSwept()
    const chainId = await this.raw('eth_chainId', [])
    this.chainId = Number(chainId)
    const code = await this.raw('eth_getCode', [this.cfg.registry, 'latest'])
    if (!code || code === '0x') throw new Error('registry has no code')
    this.block = await this.raw('eth_blockNumber', [])
    this.blockNum = Number(this.block)
    const blk = await this.raw('eth_getBlockByNumber', [this.block, false])
    this.blockTs = Number(blk?.timestamp ?? 0)
    this.emit({ phase: 'init', chain: this.cfg.key, message: `block ${this.block}` })
  }

  private keyOf(chain: string, to: string, fn: string, argsKey: string, blockTag?: string) {
    const base = `${chain}|${to}|${fn}|${argsKey}`
    return blockTag && blockTag !== this.block ? `${base}|@${blockTag}` : base
  }

  private sweepAborted() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    const rest = this.pending.splice(0)
    for (const it of rest) it.reject(new DOMException('cancelled', 'AbortError'))
    this.cache.clear()
  }

  private assertLiveSwept() {
    if (this.signal?.aborted) {
      this.sweepAborted()
      throw new DOMException('cancelled', 'AbortError')
    }
  }

  async raw(method: string, params: any[]): Promise<any> {
    this.assertLiveSwept()
    const oldKey = `raw|${method}`
    const rk = this.keyOf(this.cfg.key, 'raw', method, JSON.stringify(params))
    if (this.replay) {
      if (this.replay.has(rk)) return JSON.parse(this.replay.get(rk)!)
      if (this.replay.has(oldKey)) return JSON.parse(this.replay.get(oldKey)!)
      throw new Error(`no replay for ${rk}`)
    }
    const cuCost = method === 'eth_getLogs' ? 60 : method === 'eth_getBlockByNumber' ? 16 : 26
    for (let i = 0; i < 6; i++) {
      this.assertLiveSwept()
      await this.pace(cuCost)
      let r: Response
      try {
        r = await fetch(this.rpc, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: this.id++, method, params }),
          signal: this.signal,
        })
      } catch (e: any) {
        if (e?.name === 'AbortError') this.sweepAborted()
        throw e
      }
      if (r.ok) {
        const j = await r.json()
        if (j.error) {
          if (isRateLimitError(j.error)) {
            const wait = this.rateBackoffMs(r, i)
            this.nextSendAt = Math.max(this.nextSendAt, Date.now() + wait)
            this.emit({ phase: 'log', chain: this.cfg.key, message: `${method} rate-limited, waiting ${wait}ms` })
            await sleep(wait)
            continue
          }
          throw new Error(`${method}: ${j.error.message}`)
        }
        this.record?.({ chain: this.cfg.key, to: 'raw', fn: method, args: JSON.stringify(params), result: j.result })
        return j.result
      }
      if (r.status === 429 || r.status >= 500) {
        const wait = this.rateBackoffMs(r, i)
        this.nextSendAt = Math.max(this.nextSendAt, Date.now() + wait)
        this.emit({ phase: 'log', chain: this.cfg.key, message: `${method} HTTP ${r.status}, waiting ${wait}ms` })
        await sleep(wait)
        continue
      }
      throw new Error(`${method}: HTTP ${r.status}`)
    }
    throw new Error(`${method}: retries exhausted`)
  }

  call(to: string, functionName: string, args: any[] = [], blockTag?: string): Promise<any> {
    const data = encodeFunctionData({ abi, functionName: functionName as any, args } as any) as any
    const argsKey = JSON.stringify(args, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    const tag = blockTag ?? this.block ?? 'latest'
    return new Promise((resolve, reject) => {
      if (this.signal?.aborted) { this.sweepAborted(); reject(new DOMException('cancelled', 'AbortError')); return }
      this.pending.push({ to, data, functionName, argsKey, blockTag: tag, resolve, reject })
      if (this.pending.length >= BATCH_SIZE) void this.flush().catch(() => {})
      else if (!this.timer) this.timer = setTimeout(() => void this.flush().catch(() => {}), 5)
    })
  }

  async flush() {
    try {
      this.assertLiveSwept()
      if (this.timer) { clearTimeout(this.timer); this.timer = null }
      if (this.inflight >= CONCURRENCY || !this.pending.length) {
        if (this.pending.length) this.timer = setTimeout(() => void this.flush().catch(() => {}), 20)
        return
      }
      const batch = this.pending.splice(0, BATCH_SIZE)
      this.inflight++
      this.calls += batch.length
      if (this.calls % 200 < batch.length) {
        this.emit({ phase: 'log', chain: this.cfg.key, message: `${this.calls} calls sent` })
      }
      if (this.replay) {
        try {
          for (const it of batch) {
            const oldKey = `${it.to}|${it.functionName}|${it.argsKey}`
            const key = this.keyOf(this.cfg.key, it.to, it.functionName, it.argsKey, it.blockTag)
            if (!this.replay.has(key) && !this.replay.has(oldKey)) { it.reject(new Error(`no replay for ${key}`)); continue }
            const data = this.replay.has(key) ? this.replay.get(key)! : this.replay.get(oldKey)!
            try {
              it.resolve(decodeFunctionResult({ abi, functionName: it.functionName as any, data: JSON.parse(data) } as any) as any)
            } catch (e) { it.reject(e) }
          }
        } finally {
          this.inflight--
          if (this.pending.length) void this.flush().catch(() => {})
        }
        return
      }
      const payload = batch.map((it, i) => ({
        jsonrpc: '2.0',
        id: i,
        method: 'eth_call',
        params: [{ to: it.to, data: it.data }, it.blockTag],
      }))
      const batchCu = batch.length * 26
      try {
        let arr: any[] | null = null
        let lastErr: any = null
        for (let attempt = 0; attempt < 6; attempt++) {
          this.assertLiveSwept()
          await this.pace(batchCu)
          const r = await fetch(this.rpc, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
            signal: this.signal,
          })
          if (r.ok) {
            const parsed = await r.json()
            const list = Array.isArray(parsed) ? parsed : [parsed]
            if (!list.some((x: any) => x?.error && isRateLimitError(x.error))) {
              arr = list
              break
            }
            lastErr = new Error('batch item rate-limited (429)')
          } else {
            lastErr = new Error(`HTTP ${r.status}`)
            if (r.status !== 429 && r.status < 500) throw lastErr
          }
          const wait = this.rateBackoffMs(r, attempt)
          this.nextSendAt = Math.max(this.nextSendAt, Date.now() + wait)
          this.emit({ phase: 'log', chain: this.cfg.key, message: `batch eth_call rate-limited, waiting ${wait}ms` })
          await sleep(wait)
        }
        if (arr == null) throw lastErr ?? new Error('batch eth_call failed')

        const byId = new Map<number, any>(arr.map((x: any) => [x.id, x]))
        for (let i = 0; i < batch.length; i++) {
          const it = batch[i]!, res = byId.get(i)
          if (!res) { it.reject(new Error('no response')); continue }
          if (res.error) { it.reject(new Error(res.error.message)); continue }
          try {
            const decoded = decodeFunctionResult({ abi, functionName: it.functionName as any, data: res.result } as any) as any
            this.record?.({
              chain: this.cfg.key,
              to: it.to,
              fn: it.functionName,
              args: it.blockTag !== this.block ? `${it.argsKey}@${it.blockTag}` : it.argsKey,
              result: res.result,
            })
            it.resolve(decoded)
          } catch (e) { it.reject(e) }
        }
      } catch (e: any) {
        for (const it of batch) it.reject(e)
        if (e?.name === 'AbortError') throw e
      } finally {
        this.inflight--
        if (this.pending.length) void this.flush().catch(() => {})
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') this.sweepAborted()
      throw e
    }
  }

  read(to: string, functionName: string, args: any[] = [], blockTag?: string): Promise<any> {
    const tag = blockTag ?? this.block ?? 'latest'
    const argsKey = JSON.stringify(args, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    const key = `${to.toLowerCase()}:${functionName}:${argsKey}@${tag}`
    const hit = this.cache.get(key)
    if (hit) return hit
    const p = this.call(to, functionName, args, tag).catch((e) => {
      if (e?.name === 'AbortError') throw e
      if (this.debug) this.emit({ phase: 'log', chain: this.cfg.key, message: `${functionName}@${to}@${tag} failed: ${e.message}` })
      if (this.cache.get(key) === p) this.cache.delete(key)
      return null
    })
    this.cache.set(key, p)
    return p
  }

  async readStrict(to: string, functionName: string, args: any[] = [], blockTag?: string): Promise<any> {
    for (let i = 0; i < 5; i++) {
      const v = await this.read(to, functionName, args, blockTag)
      if (v != null) return v
      await sleep(250 * 2 ** i + Math.floor(Math.random() * 200))
    }
    throw new Error(`${functionName}@${to} unreadable after 5 tries`)
  }
}

export async function openBaseChain(key: string, opts: Partial<RunOptions> = {}): Promise<Chain> {
  const cfg = NETWORKS.find((n) => n.key === 'base')!
  const ch = new Chain(cfg, key, { ...opts, year: opts.year ?? 0, key: opts.key ?? key })
  await ch.init()
  return ch
}

// ---------- 元数据 / 价格（全走 DefiLlama chain:address） ----------

const metaCache = new Map<string, Promise<{ symbol: string; decimals: number | null }>>()

export function resetMetaCache() {
  metaCache.clear()
}

function tokenMeta(ch: Chain, token: string | null) {
  if (!token) return Promise.resolve({ symbol: '?', decimals: null })
  const key = tokenKey(ch.cfg.key, token)
  const hit = metaCache.get(key)
  if (hit) return hit
  const p = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const [sym, dec] = await Promise.all([ch.read(token, 'symbol'), ch.read(token, 'decimals')])
      if (sym != null && dec != null) return { symbol: sym as string, decimals: Number(dec as any) }
      if (attempt === 0) await sleep(300)
    }
    throw new Error(`meta failed for ${key}`)
  })().catch(() => {
    if (metaCache.get(key) === p) metaCache.delete(key)
    return { symbol: '?', decimals: null }
  })
  metaCache.set(key, p)
  return p
}

async function spotPrice(
  chainKey: string, token: string, signal?: AbortSignal,
): Promise<number | null> {
  const coinId = llamaCoinId(chainKey, token)
  try {
    const r = await fetch(`https://coins.llama.fi/prices/current/${coinId}`, { signal })
    if (!r.ok) return null
    const j = await r.json()
    const v = j?.coins?.[coinId]?.price ?? j?.coins?.[coinId.toLowerCase()]?.price
    return typeof v === 'number' ? v : null
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e
    return null
  }
}

async function pairLabel(ch: Chain, t0: string, t1: string) {
  const [a, b] = await Promise.all([tokenMeta(ch, t0), tokenMeta(ch, t1)])
  return `${a.symbol}/${b.symbol}`
}

// ---------- 真实锁仓本金时间线（Base VotingEscrow Archive eth_call） ----------

interface LockedSegment {
  start: number   // 含
  end: number     // 不含
  amount: bigint  // 真实锁仓 AERO（wei，不算衰减）
}

async function getBlockTs(ch: Chain, blockNum: number, cache: Map<number, number>): Promise<number> {
  const hit = cache.get(blockNum)
  if (hit !== undefined) return hit
  const blk = await ch.raw('eth_getBlockByNumber', ['0x' + blockNum.toString(16), false])
  const ts = Number(blk?.timestamp ?? 0)
  cache.set(blockNum, ts)
  return ts
}

async function findBlockAtOrBefore(
  ch: Chain,
  targetTs: number,
  loHint: number,
  hiBlock: number,
  cache: Map<number, number>,
): Promise<number> {
  let lo = Math.max(0, Math.min(loHint, hiBlock))
  let hi = hiBlock
  if ((await getBlockTs(ch, lo, cache)) > targetTs) lo = 0
  if ((await getBlockTs(ch, hi, cache)) <= targetTs) return hi
  while (lo < hi) {
    const mid = lo + Math.ceil((hi - lo) / 2)
    const ts = await getBlockTs(ch, mid, cache)
    if (ts <= targetTs) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * 利用 Base 固定 ~2 秒出块特性快速定位目标时间戳对应的区块（通常 1~3 次请求）。
 * 仅在偏差 > 60 秒时回退到二分查找兜底。
 */
async function findBlockFast(
  ch: Chain,
  targetTs: number,
  refBlock: number,
  refTs: number,
  hiBlock: number,
  cache: Map<number, number>,
): Promise<{ ts: number; block: number }> {
  let bn = Math.max(0, Math.min(hiBlock, refBlock + Math.round((targetTs - refTs) / 2)))
  let ts = await getBlockTs(ch, bn, cache)
  for (let i = 0; i < 3 && Math.abs(ts - targetTs) > 6; i++) {
    const nextBn = Math.max(0, Math.min(hiBlock, bn + Math.round((targetTs - ts) / 2)))
    if (nextBn === bn) break
    bn = nextBn
    ts = await getBlockTs(ch, bn, cache)
  }
  if (Math.abs(ts - targetTs) > 60) {
    bn = await findBlockAtOrBefore(ch, targetTs, Math.max(0, bn - 50_000), hiBlock, cache)
    ts = await getBlockTs(ch, bn, cache)
  }
  return { ts, block: bn }
}

/** 探测 RPC 是否支持历史区块 eth_call（Alchemy Free Tier 支持；非归档节点自动降级） */
async function probeArchiveCall(base: Chain, fn: 'staked' | 'locked', tokenId: string): Promise<boolean> {
  if (base.replay) return false
  const probeBlock = Math.max(0, base.blockNum - 1000)
  if (probeBlock === base.blockNum) return false
  const hex = '0x' + probeBlock.toString(16)
  try {
    await base.call(VOTING_ESCROW, fn, [BigInt(tokenId)], hex)
    return true
  } catch (e: any) {
    if (isExecutionRevert(e)) return true
    return false
  }
}

/** 在 [loBlock, hiBlock] 间二分定位首次发生本金变化的区块 */
async function findFirstTransition(
  base: Chain,
  tokenId: string,
  fn: 'staked' | 'locked',
  loBlock: number,
  loAmt: bigint,
  hiBlock: number,
  hiAmt: bigint,
  blockTsCache: Map<number, number>,
  amtCache: Map<number, bigint>,
): Promise<{ block: number; ts: number; amount: bigint }> {
  const readAmt = async (bn: number) => {
    const hit = amtCache.get(bn)
    if (hit !== undefined) return hit
    const v = (await readStakedAtBlock(base, tokenId, fn, '0x' + bn.toString(16))) ?? 0n
    amtCache.set(bn, v)
    return v
  }
  let l = loBlock
  let r = hiBlock
  let rAmt = hiAmt
  let steps = 0
  while (r - l > 1 && steps < 18) {
    const mid = l + Math.floor((r - l) / 2)
    const amt = await readAmt(mid)
    if (amt === loAmt) l = mid
    else { r = mid; rAmt = amt }
    steps++
  }
  const ts = await getBlockTs(base, r, blockTsCache)
  return { block: r, ts, amount: rAmt }
}

/**
 * 构建单个 NFT 在 [rangeStart, rangeEnd] 内的真实锁仓本金分段（不算衰减）。
 * 按天采样 + 变更日二分定位精确跳变区块，无需 eth_getLogs，适配 Alchemy Free Tier。
 */
async function buildVeLockedSegments(
  base: Chain,
  tokenId: string,
  fn: 'staked' | 'locked',
  samples: { ts: number; block: number }[],
  blockTsCache: Map<number, number>,
  rangeEnd: number,
): Promise<LockedSegment[]> {
  if (!samples.length) return []
  const amtCache = new Map<number, bigint>()
  const amounts = await Promise.all(
    samples.map(async (s) => {
      const v = (await readStakedAtBlock(base, tokenId, fn, '0x' + s.block.toString(16))) ?? 0n
      amtCache.set(s.block, v)
      return v
    }),
  )

  const segments: LockedSegment[] = []
  let curStart = samples[0]!.ts
  let curAmt = amounts[0]!

  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1]!
    const next = samples[i]!
    const nextAmt = amounts[i]!
    if (nextAmt === curAmt) continue

    let walkBlock = prev.block
    let walkAmt = curAmt
    for (let guard = 0; guard < 5 && walkAmt !== nextAmt && walkBlock < next.block; guard++) {
      const tr = await findFirstTransition(
        base, tokenId, fn, walkBlock, walkAmt, next.block, nextAmt, blockTsCache, amtCache,
      )
      if (tr.ts > curStart) {
        segments.push({ start: curStart, end: tr.ts, amount: walkAmt })
      }
      curStart = tr.ts
      walkBlock = tr.block
      walkAmt = tr.amount
    }
    if (walkAmt !== nextAmt) {
      if (next.ts > curStart) segments.push({ start: curStart, end: next.ts, amount: walkAmt })
      curStart = next.ts
    }
    curAmt = nextAmt
  }

  if (rangeEnd > curStart) {
    segments.push({ start: curStart, end: rangeEnd, amount: curAmt })
  }
  return segments
}

/** 兜底方案：当 Archive 不可用时，按多池 Sweep-Line 叠加 VRM 本金（不含 idle） */
function buildVrmFallbackSegments(nftHits: Hit[], rangeStart: number, rangeEnd: number): LockedSegment[] {
  if (rangeEnd <= rangeStart || !nftHits.length) return []
  const deltas = new Map<number, bigint>()
  const addDelta = (t: number, d: bigint) => {
    if (d === 0n) return
    deltas.set(t, (deltas.get(t) ?? 0n) + d)
  }
  for (const h of nftHits) {
    const pts = h.points ?? []
    for (let i = 0; i < pts.length; i++) {
      const up = pts[i]!
      const amt = principalFromPoint(up)
      if (amt <= 0n) continue
      const rawEnd = Math.min(i + 1 < pts.length ? pts[i + 1]!.ts : rangeEnd, stakeEndTs(up))
      const s = Math.max(rangeStart, up.ts)
      const e = Math.min(rangeEnd, rawEnd)
      if (e <= s) continue
      addDelta(s, amt)
      addDelta(e, -amt)
    }
  }
  if (!deltas.size) return []
  const times = [...deltas.keys()].sort((a, b) => a - b)
  const segments: LockedSegment[] = []
  let cur = 0n
  for (let i = 0; i < times.length; i++) {
    const t = times[i]!
    cur += deltas.get(t)!
    if (i + 1 < times.length) {
      const nextT = times[i + 1]!
      if (nextT > t) segments.push({ start: t, end: nextT, amount: cur > 0n ? cur : 0n })
    }
  }
  return segments
}

/** 在 [mStart, mEnd) 窗口内积分真实锁仓本金（只累加 amount > 0 的活跃时段） */
function integrateLockedSegments(
  segments: LockedSegment[],
  mStart: number,
  mEnd: number,
): { lockedWeighted: bigint; activeSecs: bigint; firstActive: number | null; lastActive: number | null } {
  let lockedWeighted = 0n
  let activeSecs = 0n
  let firstActive: number | null = null
  let lastActive: number | null = null
  if (mEnd <= mStart) return { lockedWeighted, activeSecs, firstActive, lastActive }

  for (const seg of segments) {
    const s = Math.max(mStart, seg.start)
    const e = Math.min(mEnd, seg.end)
    if (e <= s || seg.amount <= 0n) continue
    const secs = BigInt(e - s)
    lockedWeighted += seg.amount * secs
    activeSecs += secs
    if (firstActive == null || s < firstActive) firstActive = s
    if (lastActive == null || e > lastActive) lastActive = e
  }
  return { lockedWeighted, activeSecs, firstActive, lastActive }
}

// ---------- 主流程 ----------

interface Hit {
  ch: Chain
  tokenId: string
  gauge: string
  vrm: string
  pool: string
  t0: string
  t1: string
  sym: string
  idx: bigint
  points?: Point[]
  hi?: number
}

interface NftState {
  tokenId: string
  held: boolean | null
  stakedNow: bigint | null
  principalSource: PrincipalSource
  lockedSegments: LockedSegment[]
  months: Map<string, { coarse: boolean; totalPower: bigint; assignedWeighted: bigint; pools: PoolRaw[]; totals: Map<string, bigint> }>
  totalPower: Map<string, bigint>
}

async function makeChains(
  key: string,
  chainFilter: Set<string> | null,
  opts: Partial<RunOptions>,
): Promise<{ chains: Chain[]; base: Chain; coverage: LedgerFile['coverage'] }> {
  const emit = makeEmit(opts.onProgress)
  const chains: Chain[] = []
  const coverage: LedgerFile['coverage'] = []
  for (const cfg of NETWORKS) {
    if (chainFilter && !chainFilter.has(cfg.key)) continue
    const ch = new Chain(cfg, key, opts)
    try {
      await ch.init()
      chains.push(ch)
      coverage.push({ chain: cfg.key, pools: 0, ok: true })
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e
      coverage.push({ chain: cfg.key, pools: 0, ok: false, error: e?.message ?? String(e) })
      emit({ phase: 'log', chain: cfg.key, message: `skip: ${e.message}` })
    }
  }
  if (!chains.length) throw new Error('no usable chain')

  let base = chains.find((c) => c.cfg.key === 'base')
  if (!base) {
    const cfg = NETWORKS.find((n) => n.key === 'base')!
    base = new Chain(cfg, key, opts)
    await base.init()
    emit({ phase: 'log', message: 'base used only for VotingEscrow, not scanned' })
  }

  return { chains, base, coverage }
}

async function scanHits(
  chains: Chain[],
  ids: Set<string>,
  signal: AbortSignal | undefined,
  emit: (e: ProgressInput) => void,
  debug: boolean,
): Promise<{ hits: Hit[]; poolCounts: Map<string, number> }> {
  emit({ phase: 'scan', message: 'scanning voted gauges' })
  const hits: Hit[] = []
  const poolCounts = new Map<string, number>()
  const idList = [...ids]

  for (const ch of chains) {
    const factories = ((await ch.readStrict(ch.cfg.registry, 'gaugeFactories')) ?? []) as string[]
    const factoryLists = await Promise.all(
      factories.map((f) => ch.read(ch.cfg.registry, 'factoryToGauges', [f])),
    )
    const gaugesSet = new Set<string>()
    for (const list of factoryLists) {
      for (const g of (list ?? []) as string[]) gaugesSet.add(g)
    }
    const gauges = [...gaugesSet]
    poolCounts.set(ch.cfg.key, gauges.length)
    emit({ phase: 'scan', chain: ch.cfg.key, message: `gauges ${gauges.length} ids ${idList.map((i) => `#${i}`).join(',')}` })

    let seen = 0, found = 0
    for (let i = 0; i < gauges.length; i += BATCH_SIZE) {
      assertLive(signal)
      const chunk = gauges.slice(i, i + BATCH_SIZE)
      const vrms = await Promise.all(chunk.map((g) => ch.read(ch.cfg.registry, 'gaugeToRewards', [g])))

      const checkTasks: Promise<void>[] = []
      for (let j = 0; j < chunk.length; j++) {
        const gauge = chunk[j]!
        const vrm = vrms[j]
        if (!vrm || vrm === ZERO_GAUGE) continue
        for (const idStr of idList) {
          if (debug) emit({ phase: 'scan', chain: ch.cfg.key, tokenId: idStr, gauge, message: 'check' })
          checkTasks.push((async () => {
            const idx = await ch.readStrict(vrm, 'userRewardCheckpointIndex', [BigInt(idStr)])
            if (!idx || idx === 0n) return
            const [t0, t1, target] = await Promise.all([
              ch.readStrict(vrm, 'token0'),
              ch.readStrict(vrm, 'token1'),
              ch.read(ch.cfg.registry, 'gaugeToTarget', [gauge]),
            ])
            const pool = target && target !== ZERO_GAUGE ? String(target) : gauge
            const sym = await pairLabel(ch, String(t0), String(t1))
            emit({ phase: 'scan', chain: ch.cfg.key, tokenId: idStr, gauge, symbol: sym, message: 'hit' })
            hits.push({ ch, tokenId: idStr, gauge, vrm: String(vrm), pool, t0: String(t0), t1: String(t1), sym, idx: BigInt(idx) })
            found++
          })())
        }
      }
      await Promise.all(checkTasks)
      seen += chunk.length
      emit({ phase: 'scan', chain: ch.cfg.key, done: seen, total: gauges.length, message: `hits ${found}` })
    }
    emit({ phase: 'scan', chain: ch.cfg.key, done: gauges.length, total: gauges.length, message: `done, hits ${found}` })
  }
  if (!hits.length) emit({ phase: 'scan', message: 'no gauge hits' })
  return { hits, poolCounts }
}

export async function runLedger(opts: RunOptions): Promise<LedgerFile> {
  const emit = makeEmit(opts.onProgress)
  const year = opts.year
  if (!opts.key) throw new Error('missing Alchemy key')
  if (!year) throw new Error('missing year')
  const signal = opts.signal
  resetMetaCache()

  const chainFilter = opts.chainFilter?.length ? new Set(opts.chainFilter) : null
  const monthFilter = opts.monthFilter
  const extraIds = (opts.tokenIds ?? []).filter(Boolean)

  // 使用 chain:tokenLower 复合 key，避免多链同地址及大小写冲突
  const tokenChainByKey = new Map<string, string>()
  const tokenAddrByKey = new Map<string, string>()
  const registerToken = (chainKey: string, addr: string) => {
    const k = tokenKey(chainKey, addr)
    if (!tokenChainByKey.has(k)) tokenChainByKey.set(k, chainKey)
    if (!tokenAddrByKey.has(k)) tokenAddrByKey.set(k, addr)
    return k
  }

  // 链初始化
  const { chains, base, coverage } = await makeChains(opts.key, chainFilter, opts)
  const syncTs = base.blockTs

  // 枚举 NFT
  emit({ phase: 'init', message: 'enumerating NFTs' })
  const ids = new Set<string>()
  for (const id of extraIds) ids.add(BigInt(id).toString())
  if (!ids.size) throw new Error('no tokenId given')

  // 扫描
  const { hits, poolCounts } = await scanHits(chains, ids, signal, emit, !!opts.debug)
  if (opts.limit) hits.splice(opts.limit)
  for (const c of coverage) if (c.ok) c.pools = poolCounts.get(c.chain) ?? 0

  const nftMap = new Map<string, NftState>()
  const hitsByNft = new Map<string, Hit[]>()
  for (const idStr of ids) {
    nftMap.set(idStr, {
      tokenId: idStr,
      held: null,
      stakedNow: null,
      principalSource: 'none',
      lockedSegments: [],
      months: new Map(),
      totalPower: new Map(),
    })
    hitsByNft.set(idStr, [])
  }
  for (const h of hits) {
    hitsByNft.get(h.tokenId)!.push(h)
  }

  // 读取各池子的 userRewardPointHistory（按 gauge 独立保留，绝不跨池覆盖）
  emit({ phase: 'timeline', message: 'reading checkpoints, building segments' })
  for (const h of hits) {
    const points: Point[] = []
    const cpIndices = Array.from({ length: Number(h.idx) }, (_, k) => BigInt(k + 1))
    const rawPoints = await Promise.all(
      cpIndices.map((idx) => h.ch.read(h.vrm, 'userRewardPointHistory', [BigInt(h.tokenId), idx])),
    )
    for (const rp of rawPoints) {
      const p = normPoint(rp)
      if (p) points.push(p)
    }
    points.sort((x, y) => x.ts - y.ts)
    h.points = points

    const hi = Number(await h.ch.readStrict(h.vrm, 'globalCheckpointIndex'))
    if (hi === 0) throw new Error(`globalCheckpointIndex=0 for #${h.tokenId} ${h.gauge}`)
    h.hi = hi
  }

  // 月份定义（默认补齐全年 12 个月）
  const monthStarts: { label: string; start: number; end: number }[] = []
  for (let m = 0; m < 12; m++) {
    const label = `${year}-${String(m + 1).padStart(2, '0')}`
    if (monthFilter && label !== monthFilter) continue
    monthStarts.push({
      label,
      start: Math.floor(Date.UTC(year, m, 1) / 1000),
      end: Math.floor(Date.UTC(year, m + 1, 1) / 1000),
    })
  }

  for (const nft of nftMap.values()) {
    for (const mo of monthStarts) {
      nft.months.set(mo.label, { coarse: false, totalPower: 0n, assignedWeighted: 0n, pools: [], totals: bucket() })
      nft.totalPower.set(mo.label, 0n)
    }
  }

  // 构建真实锁仓本金时间线（Base VotingEscrow Archive eth_call；无归档时自动兜底）
  const rangeStart = monthStarts.length
    ? Math.max(monthStarts[0]!.start, LAUNCH_TS)
    : LAUNCH_TS
  const rangeEnd = monthStarts.length
    ? Math.min(monthStarts[monthStarts.length - 1]!.end, syncTs)
    : syncTs

  const firstId = [...ids][0]!
  const stakeFn = await detectStakeFn(base, firstId)
  const archiveOk = rangeEnd > rangeStart && (await probeArchiveCall(base, stakeFn, firstId))
  emit({
    phase: 'timeline',
    chain: base.cfg.key,
    message: archiveOk ? `using archive ${stakeFn} timeline` : 'archive unavailable, falling back to VRM sweep-line',
  })

  // 所有 NFT 共用同一份「日期 -> 区块号」对照表（利用 Base 固定 2s 出块快速采样，仅 ~78 次请求）
  const blockTsCache = new Map<number, number>([[base.blockNum, base.blockTs]])
  const sharedSamples: { ts: number; block: number }[] = []
  if (archiveOk) {
    const exactSet = new Set<number>([rangeStart, rangeEnd])
    for (const mo of monthStarts) {
      if (mo.start >= rangeStart && mo.start <= rangeEnd) exactSet.add(mo.start)
      if (mo.end >= rangeStart && mo.end <= rangeEnd) exactSet.add(mo.end)
    }
    const tsSet = new Set<number>(exactSet)
    for (let t = rangeStart + DAY_SECS; t < rangeEnd; t += DAY_SECS) tsSet.add(t)
    const sampleTsList = [...tsSet].sort((a, b) => a - b)

    let refBlock = base.blockNum
    let refTs = syncTs
    for (let idx = 0; idx < sampleTsList.length; idx++) {
      assertLive(signal)
      const targetTs = sampleTsList[idx]!
      let sample: { ts: number; block: number }
      if (exactSet.has(targetTs)) {
        sample = await findBlockFast(base, targetTs, refBlock, refTs, base.blockNum, blockTsCache)
      } else {
        const bn = Math.max(0, Math.min(base.blockNum, refBlock + Math.round((targetTs - refTs) / 2)))
        const ts = await getBlockTs(base, bn, blockTsCache)
        sample = { ts, block: bn }
      }
      sharedSamples.push(sample)
      refBlock = sample.block
      refTs = sample.ts
      if ((idx + 1) % 10 === 0 || idx + 1 === sampleTsList.length) {
        emit({
          phase: 'timeline',
          chain: base.cfg.key,
          done: idx + 1,
          total: sampleTsList.length,
          message: 'sampling base blocks',
        })
      }
    }
    const byBlock = new Map<number, { ts: number; block: number }>()
    for (const s of sharedSamples) byBlock.set(s.block, s)
    sharedSamples.length = 0
    sharedSamples.push(...[...byBlock.values()].sort((a, b) => a.block - b.block))
  }

  for (const nft of nftMap.values()) {
    assertLive(signal)
    nft.stakedNow = await readStaked(base, nft.tokenId)
    if (archiveOk && sharedSamples.length) {
      nft.lockedSegments = await buildVeLockedSegments(
        base, nft.tokenId, stakeFn, sharedSamples, blockTsCache, rangeEnd,
      )
      nft.principalSource = 've_archive'
      emit({
        phase: 'timeline',
        chain: base.cfg.key,
        tokenId: nft.tokenId,
        message: `locked segments ${nft.lockedSegments.length}`,
      })
    } else {
      const vrmSegs = buildVrmFallbackSegments(hitsByNft.get(nft.tokenId) ?? [], rangeStart, rangeEnd)
      if (vrmSegs.length) {
        nft.lockedSegments = vrmSegs
        nft.principalSource = 'vrm_fallback'
      } else if (nft.stakedNow != null && nft.stakedNow > 0n && rangeEnd > rangeStart) {
        nft.lockedSegments = [{ start: rangeStart, end: rangeEnd, amount: nft.stakedNow }]
        nft.principalSource = 'vrm_fallback'
      } else {
        nft.principalSource = 'none'
      }
    }
  }

  // 计算每月 totalPower（严格截断在 [max(mo.start, LAUNCH_TS), min(mo.end, syncTs) - 1]）
  for (const nft of nftMap.values()) {
    for (const mo of monthStarts) {
      const effStart = Math.max(mo.start, LAUNCH_TS)
      const effEnd = Math.min(mo.end, syncTs)
      if (effEnd <= effStart) { nft.totalPower.set(mo.label, 0n); continue }
      const tsStart = big(await base.readStrict(VOTING_ESCROW, 'balanceOfNFTAt', [BigInt(nft.tokenId), BigInt(effStart)]))
      const tsEnd = big(await base.readStrict(VOTING_ESCROW, 'balanceOfNFTAt', [BigInt(nft.tokenId), BigInt(Math.max(effStart, effEnd - 1))]))
      nft.totalPower.set(mo.label, (tsStart + tsEnd) / 2n)
    }
  }

  // 按月统计收益与池子权重
  for (const [hi_i, h] of hits.entries()) {
    assertLive(signal)
    const nft = nftMap.get(h.tokenId)!
    const t0Key = registerToken(h.ch.cfg.key, h.t0)
    const t1Key = registerToken(h.ch.cfg.key, h.t1)
    emit({ phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym, done: hi_i + 1, total: hits.length })

    const origin = Number((await h.ch.readStrict(h.vrm, 'ACCUMULATOR_ORIGIN')) ?? 0)
    if (!origin || Number.isNaN(origin)) throw new Error('ACCUMULATOR_ORIGIN unreadable')
    const tsCache = new Map<number, number>()
    if (origin < LAUNCH_TS - DAY_SECS || origin > h.ch.blockTs) {
      throw new Error(`ACCUMULATOR_ORIGIN implausible: ${origin} launch=${LAUNCH_TS} block=${h.ch.blockTs}`)
    }
    const userCpCount = h.points!.length

    const pCount = Number((await h.ch.readStrict(h.vrm, 'incentiveCount')) ?? 0n)
    const progs: ({ token: string; tokenKey: string; rate: bigint; start: number; end: number } | null)[] = []
    for (let p = 1; p <= pCount; p++) {
      const raw = normProg(await h.ch.readStrict(h.vrm, 'incentive', [BigInt(p)]))
      if (!raw) { progs.push(null); continue }
      progs.push({ ...raw, tokenKey: registerToken(h.ch.cfg.key, raw.token) })
    }

    for (const mo of monthStarts) {
      const a = Math.max(mo.start, LAUNCH_TS)
      const b = Math.min(mo.end, syncTs)
      if (b <= a) continue

      const rec = nft.months.get(mo.label)!
      const share = bucket(), incShare = bucket()
      let poolWeight = 0n
      let active = false

      const gIdxStart = await globalCpIndexAtOrAfter(h.ch, h.vrm, 0, h.hi!, a, tsCache)
      const gIdxEnd = await globalCpIndexAtOrAfter(h.ch, h.vrm, 0, h.hi!, b, tsCache)
      if (gIdxEnd - gIdxStart < 3) rec.coarse = true

      for (let u = 1; u <= userCpCount; u++) {
        const up = h.points![u - 1]
        if (!up) continue
        const segStart = Math.max(a, up.ts)
        const segEnd = Math.min(b, u < userCpCount ? h.points![u]!.ts : b)
        if (segEnd <= segStart) continue

        const endTs = Math.min(segEnd, stakeEndTs(up))
        if (endTs <= segStart) continue

        const wStart = weightAt(up, segStart)
        const wEnd = weightAt(up, endTs)
        const activeSegSecs = BigInt(endTs - segStart)
        const segPowerSecs = ((wStart + wEnd) * activeSegSecs) / 2n
        rec.assignedWeighted += segPowerSecs
        poolWeight += segPowerSecs
        if (wStart > 0n || wEnd > 0n) active = true

        // 激励计算：对齐到 [pa, pb]，按最多 1 天分片采样 supplyAt
        // [核对提示] 跑完后可用任意一条 incentive(p) 检查 rate * (end - start) / amount 确认 PRECISION
        for (let p = 0; p < progs.length; p++) {
          const prog = progs[p]
          if (!prog) continue
          const pa = Math.max(segStart, prog.start)
          const pb = Math.min(endTs, prog.end)
          if (pb <= pa) continue

          for (let subA = pa; subA < pb; subA += DAY_SECS) {
            const subB = Math.min(subA + DAY_SECS, pb)
            const secs2 = BigInt(subB - subA)
            const sup = await readSupply(h.ch, h.vrm, Math.floor((subA + subB) / 2))
            if (sup != null && sup > 0n) {
              const wMid = (weightAt(up, subA) + weightAt(up, subB)) / 2n
              addTo(incShare, prog.tokenKey, (prog.rate * wMid * secs2) / (sup * PRECISION))
            } else {
              emit({ phase: 'months', tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym, message: 'supply-miss inc' })
            }
          }
        }

        // 手续费计算：历史月份（b < syncTs）固定读 feeRewardPerVotingPowerAt，避免混入下月未 checkpoint 费用
        const i1 = await globalCpIndexAtOrBefore(h.ch, h.vrm, 0, h.hi!, segStart, tsCache)
        const i2 = await globalCpIndexAtOrBefore(h.ch, h.vrm, 0, h.hi!, endTs, tsCache)
        if (i2 <= i1) continue
        if (up.permanent > 0n || up.bias > 0n) {
          if (opts.debug && up.ts < origin) {
            emit({ phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym, message: `up.ts ${up.ts} < origin ${origin}` })
          }
          const accS = acc4(await h.ch.readStrict(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(i1)]))
          const accE = (i2 >= h.hi! && b === syncTs)
            ? acc4(await h.ch.readStrict(h.vrm, 'feeRewardPerVotingPower'))
            : acc4(await h.ch.readStrict(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(i2)]))
          if (accS && accE) {
            for (const [n, tokKey] of [[0, t0Key], [1, t1Key]] as const) {
              const dAcc = accE[n] > accS[n] ? accE[n] - accS[n] : 0n
              const dAccT = accE[n + 2] > accS[n + 2] ? accE[n + 2] - accS[n + 2] : 0n
              let num: bigint
              if (up.permanent > 0n) {
                num = up.permanent * dAcc
              } else {
                const coeff = up.bias + up.slope * BigInt(up.ts - origin)
                num = coeff * dAcc - up.slope * dAccT
              }
              if (num > 0n) addRaw(share, tokKey, num)
            }
          }
        }
      }

      for (const [tKey, v] of share) {
        share.set(tKey, (v > 0n ? v : 0n) / FEE_PRECISION)
      }

      if (active) {
        rec.pools.push({
          chain: h.ch.cfg.key, chainId: h.ch.chainId, gauge: h.gauge, pool: h.pool, symbol: h.sym, vrm: h.vrm,
          share, incShare, weight: poolWeight,
        })
        for (const [tKey, v] of share) addTo(rec.totals, tKey, v)
        for (const [tKey, v] of incShare) addTo(rec.totals, tKey, v)
      }
      emit({
        phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
        message: `share ${share.size} incShare ${incShare.size}`,
      })
    }
  }

  for (const nft of nftMap.values()) {
    for (const rec of nft.months.values()) {
      if (rec.assignedWeighted > 0n && rec.pools.length === 0) rec.coarse = true
    }
  }

  // 价格（全走 DefiLlama chain:address）
  const priceMap = new Map<string, number | null>()
  const unpriced = new Set<string>()

  async function priceFor(tKey: string): Promise<number | null> {
    if (priceMap.has(tKey)) return priceMap.get(tKey)!
    const chainKey = tokenChainByKey.get(tKey) ?? 'base'
    const tokenAddr = tokenAddrByKey.get(tKey) ?? tKey.slice(tKey.indexOf(':') + 1)
    let p: number | null = null
    const replayKey = `price|${chainKey}:${tokenAddr}`
    const replayKeyLower = `price|${chainKey}:${tokenAddr.toLowerCase()}`
    if (opts.replay) {
      if (opts.replay.has(replayKey)) p = JSON.parse(opts.replay.get(replayKey)!)
      else if (opts.replay.has(replayKeyLower)) p = JSON.parse(opts.replay.get(replayKeyLower)!)
      else p = null
    } else {
      p = await spotPrice(chainKey, tokenAddr, signal)
      opts.record?.({ chain: chainKey, to: 'price', fn: `${chainKey}:${tokenAddr}`, args: '', result: p })
    }
    priceMap.set(tKey, p)
    return p
  }

  const tk = await readStakeToken(base)
  const aeroPriceToken: string | null = tk ?? AERO_TOKEN
  let aeroPrice: number | null = null
  let aeroPriceTs = 0
  try {
    if (aeroPriceToken) {
      const aeroKey = registerToken('base', aeroPriceToken)
      aeroPrice = await priceFor(aeroKey)
      aeroPriceTs = aeroPrice == null ? 0 : base.blockTs
    }
  } catch {
    aeroPrice = null
    aeroPriceTs = 0
  }

  async function render(map: Map<string, bigint>): Promise<TokenAmount[]> {
    const out: TokenAmount[] = []
    for (const [tKey, amount] of map) {
      if (amount <= 0n) continue
      const chainKey = tokenChainByKey.get(tKey) ?? 'base'
      const tokenAddr = tokenAddrByKey.get(tKey) ?? tKey.slice(tKey.indexOf(':') + 1)
      const ch = chains.find((c) => c.cfg.key === chainKey) ?? base
      const m = await tokenMeta(ch, tokenAddr)
      const price = await priceFor(tKey)
      if (price == null || m.decimals == null) unpriced.add(`${chainKey}:${m.symbol}`)
      const human = m.decimals == null ? null : Number(formatUnits(amount, m.decimals))
      out.push({
        chain: chainKey,
        token: tokenAddr,
        symbol: m.symbol,
        amount: m.decimals == null ? amount.toString() : formatUnits(amount, m.decimals),
        decimals: m.decimals,
        price,
        priceTs: ch.blockTs,
        usdc: price == null || human == null ? null : human * price,
      })
    }
    return out.sort((a, b) => a.chain.localeCompare(b.chain) || a.token.localeCompare(b.token))
  }

  // 预取价格
  const allTokenKeys = new Set<string>()
  for (const nft of nftMap.values()) {
    for (const rec of nft.months.values()) {
      for (const p of rec.pools) {
        for (const t of p.share.keys()) allTokenKeys.add(t)
        for (const t of p.incShare.keys()) allTokenKeys.add(t)
      }
      for (const t of rec.totals.keys()) allTokenKeys.add(t)
    }
  }
  emit({ phase: 'price', total: allTokenKeys.size })
  let priceDone = 0
  for (const tKey of allTokenKeys) {
    await priceFor(tKey)
    priceDone++
    if (priceDone % 25 === 0) emit({ phase: 'price', done: priceDone, total: allTokenKeys.size })
  }

  // 汇总（单 NFT 12 个月 + 多 NFT portfolio 12 个月）
  const outNfts: NftOut[] = []
  const portfolio: Record<string, PortfolioMonth> = {}
  const portfolioIntegral = new Map<string, bigint>()
  const portfolioAprUsdc = new Map<string, number>()
  const portfolioDollarDays = new Map<string, number>()
  const unionStart = new Map<string, number>()
  const unionEnd = new Map<string, number>()

  for (const mo of monthStarts) {
    portfolio[mo.label] = {
      totalUsdc: 0,
      lockedAvg: '0',
      windowSecs: 0,
      apr: 0,
      fallback: false,
      principalUsd: 0,
      activeNfts: 0,
    }
    portfolioIntegral.set(mo.label, 0n)
    portfolioAprUsdc.set(mo.label, 0)
    portfolioDollarDays.set(mo.label, 0)
  }

  let yearAccruedUsdc = 0
  let yearAprAccruedUsdc = 0
  let yearCapitalDays = 0

  for (const nft of nftMap.values()) {
    const months: Record<string, MonthOut> = {}
    const yearAccrued = bucket()

    for (const mo of monthStarts) {
      const rec = nft.months.get(mo.label)!
      const effStart = Math.max(mo.start, LAUNCH_TS)
      const effEnd = Math.min(mo.end, syncTs)
      const elapsedSecs = effEnd > effStart ? BigInt(effEnd - effStart) : 0n

      const total = nft.totalPower.get(mo.label) ?? 0n
      const avgAssigned = elapsedSecs > 0n ? rec.assignedWeighted / elapsedSecs : 0n
      const idle = total > avgAssigned ? total - avgAssigned : 0n

      const pools: PoolOut[] = []
      for (const p of rec.pools) {
        const poolAvg = elapsedSecs > 0n ? p.weight / elapsedSecs : 0n
        const shareOfMonth = rec.assignedWeighted > 0n
          ? Number((p.weight * 10000n) / rec.assignedWeighted) / 10000
          : 0
        pools.push({
          chain: p.chain, chainId: p.chainId, gauge: p.gauge, pool: p.pool, symbol: p.symbol, vrm: p.vrm,
          weight: poolAvg.toString(),
          shareOfMonth,
          accruedFees: await render(p.share),
          accruedIncentives: await render(p.incShare),
        })
      }
      pools.sort((x, y) => x.chain.localeCompare(y.chain) || x.gauge.localeCompare(y.gauge))

      const t = await render(rec.totals)
      for (const [tKey, amount] of rec.totals) addTo(yearAccrued, tKey, amount)
      const totalUsdc = t.reduce((s, x) => s + (x.usdc ?? 0), 0)
      yearAccruedUsdc += totalUsdc

      // 真实锁仓本金（基于 activeSecs 活跃持仓时间积分，不算衰减）
      const { lockedWeighted, activeSecs, firstActive, lastActive } = integrateLockedSegments(
        nft.lockedSegments, effStart, effEnd,
      )
      const lockedAvg = activeSecs > 0n ? lockedWeighted / activeSecs : 0n
      const lockedFallback = nft.principalSource === 'vrm_fallback' && activeSecs > 0n
      const activeDays = Number(activeSecs) / DAY_SECS
      const principalUsd = aeroPrice == null ? 0 : (Number(lockedAvg) / 1e18) * aeroPrice
      const dollarDays = aeroPrice == null ? 0 : (Number(lockedWeighted) / 1e18 / DAY_SECS) * aeroPrice

      let apr: number | null
      if (lockedAvg === 0n || activeSecs === 0n) {
        apr = 0
      } else if (aeroPrice == null || activeDays < 1 || dollarDays <= 0) {
        apr = null
      } else {
        apr = (totalUsdc / dollarDays) * 365 * 100
      }

      const pm = portfolio[mo.label]!
      pm.totalUsdc += totalUsdc
      if (activeSecs > 0n && firstActive != null && lastActive != null) {
        pm.activeNfts = (pm.activeNfts ?? 0) + 1
        pm.fallback = pm.fallback || lockedFallback
        portfolioIntegral.set(mo.label, (portfolioIntegral.get(mo.label) ?? 0n) + lockedWeighted)
        unionStart.set(mo.label, Math.min(unionStart.get(mo.label) ?? Infinity, firstActive))
        unionEnd.set(mo.label, Math.max(unionEnd.get(mo.label) ?? 0, lastActive))

        if (aeroPrice != null && activeDays >= 1 && dollarDays > 0) {
          yearCapitalDays += dollarDays
          yearAprAccruedUsdc += totalUsdc
          portfolioAprUsdc.set(mo.label, (portfolioAprUsdc.get(mo.label) ?? 0) + totalUsdc)
          portfolioDollarDays.set(mo.label, (portfolioDollarDays.get(mo.label) ?? 0) + dollarDays)
        }
      }

      months[mo.label] = {
        coarse: rec.coarse,
        idlePower: idle.toString(),
        assignedAvg: avgAssigned.toString(),
        apr,
        lockedAvg: lockedAvg.toString(),
        lockedFallback,
        poolCount: pools.length,
        pools,
        totals: t,
        totalUsdc,
        windowStart: firstActive ?? 0,
        windowEnd: lastActive ?? 0,
        windowSecs: Number(activeSecs),
        principalUsd,
        principalSource: activeSecs > 0n ? nft.principalSource : 'none',
      }
    }

    const yearTotals = await render(yearAccrued)
    outNfts.push({
      tokenId: nft.tokenId,
      held: nft.held,
      yearTotals,
      months: Object.fromEntries(Object.entries(months).sort(([a], [b]) => a.localeCompare(b))),
    })
  }

  outNfts.sort((a, b) => (BigInt(a.tokenId) < BigInt(b.tokenId) ? -1 : BigInt(a.tokenId) > BigInt(b.tokenId) ? 1 : 0))

  // 多 NFT 汇总月度 APR（修复 unionStart 与整除误差）
  for (const mo of monthStarts) {
    const pm = portfolio[mo.label]!
    const uStart = unionStart.get(mo.label)
    const uEnd = unionEnd.get(mo.label)
    const integral = portfolioIntegral.get(mo.label) ?? 0n

    if (uStart == null || uEnd == null || uEnd <= uStart || integral === 0n) {
      pm.windowSecs = 0
      pm.lockedAvg = '0'
      pm.principalUsd = 0
      pm.apr = 0
      pm.windowStart = 0
      pm.windowEnd = 0
      continue
    }

    const unionSecs = uEnd - uStart
    const lockedAvgBig = integral / BigInt(unionSecs)
    const dd = portfolioDollarDays.get(mo.label) ?? 0
    const aprUsdc = portfolioAprUsdc.get(mo.label) ?? 0

    pm.windowStart = uStart
    pm.windowEnd = uEnd
    pm.windowSecs = unionSecs
    pm.lockedAvg = lockedAvgBig.toString()
    pm.principalUsd = aeroPrice == null ? 0 : (Number(lockedAvgBig) / 1e18) * aeroPrice
    pm.apr = aeroPrice == null
      ? null
      : dd > 0
        ? (aprUsdc / dd) * 365 * 100
        : 0
  }

  const unpricedTokens = [...unpriced].sort()
  emit({ phase: 'done', message: `unpriced: ${unpricedTokens.join(', ') || 'none'}` })

  const yearApr = aeroPrice == null
    ? null
    : yearCapitalDays > 0
      ? (yearAprAccruedUsdc / yearCapitalDays) * 365 * 100
      : 0

  return {
    version: LEDGER_VERSION,
    year,
    generatedAt: new Date().toISOString(),
    coverage,
    nfts: outNfts,
    portfolio,
    yearAccruedUsdc,
    aeroPriceToken,
    aeroPrice,
    aeroPriceTs,
    yearApr,
    unpricedTokens,
    syncTs,
  }
}

export async function runUnclaimed(opts: UnclaimedOptions): Promise<UnclaimedFile> {
  const emit = makeEmit(opts.onProgress)
  if (!opts.key) throw new Error('missing Alchemy key')
  const signal = opts.signal
  resetMetaCache()

  const chainFilter = opts.chainFilter?.length ? new Set(opts.chainFilter) : null
  const ids = new Set<string>()
  for (const id of opts.tokenIds ?? []) ids.add(BigInt(id).toString())
  if (!ids.size) throw new Error('no tokenId given')

  const { chains, coverage } = await makeChains(opts.key, chainFilter, opts)
  const { hits, poolCounts } = await scanHits(chains, ids, signal, emit, !!opts.debug)
  for (const c of coverage) if (c.ok) c.pools = poolCounts.get(c.chain) ?? 0

  const out = new Map<string, UnclaimedNft>()
  for (const idStr of ids) out.set(idStr, { tokenId: idStr, claimed: false, lastClaimTs: 0, asOf: 0, unclaimed: [] })
  const seen = new Set<string>()

  for (const h of hits) {
    assertLive(signal)
    const nft = out.get(h.tokenId)!
    nft.asOf = h.ch.blockTs

    const fs = await h.ch.readStrict(h.vrm, 'feeClaimState', [BigInt(h.tokenId)])
    const fs0 = fs ? Number(fs[0]) : 0
    if (fs0 > 0) {
      nft.claimed = true
      nft.lastClaimTs = globalTs(await h.ch.readStrict(h.vrm, 'globalRewardPointHistory', [BigInt(fs0)])) ?? 0
    }

    const ef = feePair(await h.ch.readStrict(h.vrm, 'earnedFees', [BigInt(h.tokenId), 1000000n]))
    for (const [n, tok] of [[0, h.t0], [1, h.t1]] as const) {
      const v = ef ? ef[n] : 0n
      if (v <= 0n) continue
      const key = `${h.ch.cfg.key}|${h.tokenId}|${h.gauge}|fee|${tok.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      const m = await tokenMeta(h.ch, tok)
      const price = await spotPrice(h.ch.cfg.key, tok, signal)
      const human = m.decimals == null ? null : Number(formatUnits(v, m.decimals))
      nft.unclaimed.push({
        chain: h.ch.cfg.key, gauge: h.gauge, pool: h.pool, symbol: h.sym,
        token: tok, tokenSymbol: m.symbol,
        amount: m.decimals == null ? v.toString() : formatUnits(v, m.decimals),
        decimals: m.decimals, price, priceTs: Math.floor(Date.now() / 1000),
        usdc: price == null || human == null ? null : human * price,
      })
    }

    const pCount = Number((await h.ch.read(h.vrm, 'incentiveCount')) ?? 0n)
    for (let p = 1; p <= pCount; p++) {
      const v = big(await h.ch.readStrict(h.vrm, 'earnedIncentives', [BigInt(h.tokenId), BigInt(p), 1000000n]))
      if (v <= 0n) continue
      const prog = normProg(await h.ch.readStrict(h.vrm, 'incentive', [BigInt(p)]))
      if (!prog) continue
      const key = `${h.ch.cfg.key}|${h.tokenId}|${h.gauge}|inc-${p}|${prog.token.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      const m = await tokenMeta(h.ch, prog.token)
      const price = await spotPrice(h.ch.cfg.key, prog.token, signal)
      const human = m.decimals == null ? null : Number(formatUnits(v, m.decimals))
      nft.unclaimed.push({
        chain: h.ch.cfg.key, gauge: h.gauge, pool: h.pool, symbol: h.sym,
        token: prog.token, tokenSymbol: m.symbol,
        amount: m.decimals == null ? v.toString() : formatUnits(v, m.decimals),
        decimals: m.decimals, price, priceTs: Math.floor(Date.now() / 1000),
        usdc: price == null || human == null ? null : human * price,
      })
    }
  }

  const nfts = [...out.values()]
    .map((n) => ({ ...n, unclaimed: n.unclaimed.sort((a, b) => a.chain.localeCompare(b.chain) || a.token.localeCompare(b.token)) }))
    .sort((a, b) => (BigInt(a.tokenId) < BigInt(b.tokenId) ? -1 : BigInt(a.tokenId) > BigInt(b.tokenId) ? 1 : 0))

  emit({ phase: 'done', message: `unclaimed nfts ${nfts.length}` })
  return { version: UNCLAIMED_VERSION, generatedAt: new Date().toISOString(), coverage, nfts }
}