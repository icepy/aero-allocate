// lib/ledger/engine.ts

import {
  encodeFunctionData,
  decodeFunctionResult,
  formatUnits,
  parseAbi,
} from 'viem'

export const VOTING_ESCROW = '0xBF7977E1521e9a3032bf7243Ee4712f311f13915' as const
const ZERO_GAUGE = '0x0000000000000000000000000000000000000000'
const PRECISION = 10n ** 18n
const FEE_PRECISION = 10n ** 24n
const LAUNCH_TS = Math.floor(Date.UTC(2026, 9, 21) / 1000)
const BATCH_SIZE = 25
const CONCURRENCY = 1

const STABLES = new Set([
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
  '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca',
])
const STABLE_SYMBOLS = new Set(['USDC', 'USDbC', 'msUSD', 'USDT', 'DAI', 'USDS', 'crvUSD'])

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
  'function ACCUMULATOR_ORIGIN() view returns (uint256)',
])

// ---------- 公开类型 ----------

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

export const LEDGER_VERSION = 3 as const
export const UNCLAIMED_VERSION = 1 as const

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
  share: Map<string, bigint>
  incShare: Map<string, bigint>
  weight: bigint
}

export interface MonthOut {
  coarse: boolean
  idlePower: string
  assignedAvg: string
  poolCount: number
  pools: PoolOut[]
  totals: TokenAmount[]
  totalUsdc: number
}

export interface NftOut {
  tokenId: string
  held: boolean | null
  yearTotals: TokenAmount[]
  months: Record<string, MonthOut>
}

export interface LedgerFile {
  version: typeof LEDGER_VERSION
  address?: string
  year: number
  generatedAt: string
  coverage: { chain: string; pools: number; ok: boolean; error?: string }[]
  nfts: NftOut[]
  yearAccruedUsdc: number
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
}

// ---------- 小工具 ----------

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const pick = (p: any, i: number, name?: string) => (p == null ? null : Array.isArray(p) ? p[i] : p[name!])
const big = (v: any, d = 0n): bigint => { try { return v == null ? d : BigInt(v) } catch { return d } }
const num = (v: any): number | null => { const n = Number(v); return Number.isFinite(n) ? n : null }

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
    console.log(line)
    onProgress?.({ ...evt, line })
  }
}

function normPoint(p: any) {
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
  return { token, rate: big(pick(p, 2, 'rate')), start: num(pick(p, 3, 'start')) ?? 0, end: num(pick(p, 4, 'end')) ?? 0 }
}

const bucket = (): Map<string, bigint> => new Map()
function addTo(map: Map<string, bigint>, token: string, amount: bigint) {
  if (!token || amount < 0n) return
  map.set(token, (map.get(token) ?? 0n) + amount)
}

function addRaw(map: Map<string, bigint>, token: string, amount: bigint) {
  if (!token) return
  map.set(token, (map.get(token) ?? 0n) + amount)
}

async function readSupply(ch: Chain, vrm: string, ts: number): Promise<bigint | null> {
  for (let i = 0; i < 3; i++) {
    try { return big(await ch.readStrict(vrm, 'supplyAt', [BigInt(ts)])) } catch { }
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
  blockTs = 0
  cache = new Map<string, Promise<any>>()
  chainId = 0
  signal?: AbortSignal
  emit: (e: ProgressInput) => void
  debug: boolean
  record?: (e: RecordEntry) => void
  replay?: Map<string, string>

  constructor(cfg: { key: ChainKey; host: string; registry: string }, key: string, opts: Partial<RunOptions>) {
    this.cfg = cfg
    this.rpc = `https://${cfg.host}.g.alchemy.com/v2/${key}`
    this.signal = opts.signal
    this.debug = !!opts.debug
    this.emit = makeEmit(opts.onProgress)
    this.record = opts.record
    this.replay = opts.replay
  }

  async init() {
    this.assertLiveSwept()
    const chainId = await this.raw('eth_chainId', [])
    this.chainId = Number(chainId)
    const code = await this.raw('eth_getCode', [this.cfg.registry, 'latest'])
    if (!code || code === '0x') throw new Error('registry has no code')
    this.block = await this.raw('eth_blockNumber', [])
    const blk = await this.raw('eth_getBlockByNumber', [this.block, false])
    this.blockTs = Number(blk?.timestamp ?? 0)
    this.emit({ phase: 'init', chain: this.cfg.key, message: `block ${this.block}` })
  }

  private keyOf(chain: string, to: string, fn: string, argsKey: string) {
    return `${chain}|${to}|${fn}|${argsKey}`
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
    for (let i = 0; i < 5; i++) {
      this.assertLiveSwept()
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
        if (j.error) throw new Error(`${method}: ${j.error.message}`)
        this.record?.({ chain: this.cfg.key, to: 'raw', fn: method, args: JSON.stringify(params), result: j.result })
        return j.result
      }
      if (r.status === 429 || r.status >= 500) {
        this.emit({ phase: 'log', chain: this.cfg.key, message: `${method} HTTP ${r.status}, backing off` })
        await sleep(800 * 2 ** i)
        continue
      }
      throw new Error(`${method}: HTTP ${r.status}`)
    }
    throw new Error(`${method}: retries exhausted`)
  }

  call(to: string, functionName: string, args: any[] = []): Promise<any> {
    const data = encodeFunctionData({ abi, functionName: functionName as any, args } as any) as any
    const argsKey = JSON.stringify(args, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    return new Promise((resolve, reject) => {
      if (this.signal?.aborted) { this.sweepAborted(); reject(new DOMException('cancelled', 'AbortError')); return }
      this.pending.push({ to, data, functionName, argsKey, resolve, reject })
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
            const key = this.keyOf(this.cfg.key, it.to, it.functionName, it.argsKey)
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
        params: [{ to: it.to, data: it.data }, this.block],
      }))
      try {
        const r = await fetch(this.rpc, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal: this.signal,
        })
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const arr = await r.json()
        const byId = new Map<number, any>((Array.isArray(arr) ? arr : [arr]).map((x: any) => [x.id, x]))
        for (let i = 0; i < batch.length; i++) {
          const it = batch[i]!, res = byId.get(i)
          if (!res) { it.reject(new Error('no response')); continue }
          if (res.error) { it.reject(new Error(res.error.message)); continue }
          try {
            const decoded = decodeFunctionResult({ abi, functionName: it.functionName as any, data: res.result } as any) as any
            this.record?.({ chain: this.cfg.key, to: it.to, fn: it.functionName, args: it.argsKey, result: res.result })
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

  read(to: string, functionName: string, args: any[] = []): Promise<any> {
    const key = `${to}:${functionName}:${args.join(',')}`
    const hit = this.cache.get(key)
    if (hit) return hit
    const p = this.call(to, functionName, args).catch((e) => {
      if (e?.name === 'AbortError') throw e
      if (this.debug) this.emit({ phase: 'log', chain: this.cfg.key, message: `${functionName}@${to} failed: ${e.message}` })
      if (this.cache.get(key) === p) this.cache.delete(key)
      return null
    })
    this.cache.set(key, p)
    return p
  }

  async readStrict(to: string, functionName: string, args: any[] = []): Promise<any> {
    for (let i = 0; i < 5; i++) {
      const v = await this.read(to, functionName, args)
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

// ---------- 元数据 / 价格 ----------

const metaCache = new Map<string, Promise<{ symbol: string; decimals: number | null }>>()

export function resetMetaCache() {
  metaCache.clear()
}

function tokenMeta(ch: Chain, token: string | null) {
  if (!token) return Promise.resolve({ symbol: '?', decimals: null })
  const key = `${ch.cfg.key}:${token}`
  const hit = metaCache.get(key)
  if (hit) return hit
  const p = (async () => {
    const [sym, dec] = await Promise.all([ch.read(token, 'symbol'), ch.read(token, 'decimals')])
    if (sym == null || dec == null) throw new Error(`meta failed for ${key}`)
    return { symbol: sym as string, decimals: Number(dec as any) }
  })().catch(() => {
    if (metaCache.get(key) === p) metaCache.delete(key)
    return { symbol: '?', decimals: null }
  })
  metaCache.set(key, p)
  return p
}

async function spotPrice(
  chainKey: string, token: string, symbol: string, signal?: AbortSignal,
): Promise<number | null> {
  if (STABLES.has(token.toLowerCase())) return 1
  try {
    const r = await fetch(`https://coins.llama.fi/prices/current/${chainKey}:${token}`, { signal })
    if (!r.ok) return null
    const j = await r.json()
    const v = j?.coins?.[`${chainKey}:${token}`]?.price
    return typeof v === 'number' ? v : null
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e
    return null
  }
}

async function pairLabel(ch: Chain, t0: string, t1: string) {
  const a = await tokenMeta(ch, t0)
  const b = await tokenMeta(ch, t1)
  return `${a.symbol}/${b.symbol}`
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
  points?: { ts: number; bias: bigint; slope: bigint; permanent: bigint }[]
  hi?: number
}

interface NftState {
  tokenId: string
  held: boolean | null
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
  for (const ch of chains) {
    const factories = (await ch.call(ch.cfg.registry, 'gaugeFactories')) as string[]
    const gauges = new Set<string>()
    for (const f of factories) {
      const list = ((await ch.call(ch.cfg.registry, 'factoryToGauges', [f])) ?? []) as string[]
      for (const g of list) gauges.add(g)
    }
    poolCounts.set(ch.cfg.key, gauges.size)
    emit({ phase: 'scan', chain: ch.cfg.key, message: `gauges ${gauges.size} ids ${[...ids].map((i) => `#${i}`).join(',')}` })
    let seen = 0, found = 0
    for (const gauge of gauges) {
      assertLive(signal)
      seen++
      const vrm = await ch.call(ch.cfg.registry, 'gaugeToRewards', [gauge])
      if (!vrm || vrm === ZERO_GAUGE) continue
      for (const idStr of ids) {
        if (debug) emit({ phase: 'scan', chain: ch.cfg.key, tokenId: idStr, gauge, message: 'check' })
        const idx = await ch.read(vrm, 'userRewardCheckpointIndex', [BigInt(idStr)])
        if (!idx || idx === 0n) continue
        const t0 = await ch.call(vrm, 'token0')
        const t1 = await ch.call(vrm, 'token1')
        const target = await ch.call(ch.cfg.registry, 'gaugeToTarget', [gauge])
        const pool = target && target !== ZERO_GAUGE ? target : gauge
        const sym = await pairLabel(ch, t0, t1)
        emit({ phase: 'scan', chain: ch.cfg.key, tokenId: idStr, gauge, symbol: sym, message: 'hit' })
        hits.push({ ch, tokenId: idStr, gauge, vrm, pool, t0, t1, sym, idx })
        found++
      }
      if (seen % 25 === 0) {
        emit({ phase: 'scan', chain: ch.cfg.key, done: seen, total: gauges.size, message: `hits ${found}` })
      }
    }
    emit({ phase: 'scan', chain: ch.cfg.key, done: gauges.size, total: gauges.size, message: `done, hits ${found}` })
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

  const tokenChain = new Map<string, string>()

  // 链初始化
  const { chains, base, coverage } = await makeChains(opts.key, chainFilter, opts)

  // 枚举 NFT
  emit({ phase: 'init', message: 'enumerating NFTs' })
  const ids = new Set<string>()
  for (const id of extraIds) ids.add(BigInt(id).toString())
  if (!ids.size) throw new Error('no tokenId given')

  // 扫描
  const { hits, poolCounts } = await scanHits(chains, ids, signal, emit, !!opts.debug)
  if (opts.limit) hits.splice(opts.limit)
  for (const c of coverage) if (c.ok) c.pools = poolCounts.get(c.chain) ?? 0

  // 时间线
  emit({ phase: 'timeline', message: 'reading checkpoints, building segments' })
  for (const h of hits) {
    const points: NonNullable<Hit['points']> = []
    for (let i = 1; i <= Number(h.idx); i++) {
      const p = normPoint(await h.ch.read(h.vrm, 'userRewardPointHistory', [BigInt(h.tokenId), BigInt(i)]))
      if (p) points.push(p)
    }
    h.points = points
    const hi = Number(await h.ch.readStrict(h.vrm, 'globalCheckpointIndex'))
    if (hi === 0) throw new Error(`globalCheckpointIndex=0 for #${h.tokenId} ${h.gauge}`)
    h.hi = hi
  }

  // 月份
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

  const nftMap = new Map<string, NftState>()
  for (const idStr of ids) {
    const nft: NftState = {
      tokenId: idStr,
      held: null,
      months: new Map(),
      totalPower: new Map(),
    }
    for (const mo of monthStarts) {
      nft.months.set(mo.label, { coarse: false, totalPower: 0n, assignedWeighted: 0n, pools: [], totals: bucket() })
    }
    nftMap.set(idStr, nft)
  }

  for (const nft of nftMap.values()) {
    for (const mo of monthStarts) {
      if (mo.end <= LAUNCH_TS) { nft.totalPower.set(mo.label, 0n); continue }
      const tsStart = big(await base.readStrict(VOTING_ESCROW, 'balanceOfNFTAt', [BigInt(nft.tokenId), BigInt(mo.start)]))
      const tsEnd = big(await base.readStrict(VOTING_ESCROW, 'balanceOfNFTAt', [BigInt(nft.tokenId), BigInt(mo.end - 1)]))
      nft.totalPower.set(mo.label, (tsStart + tsEnd) / 2n)
    }
  }

  // 按月统计

  for (const [hi_i, h] of hits.entries()) {
    assertLive(signal)
    const nft = nftMap.get(h.tokenId)!
    tokenChain.set(h.t0, h.ch.cfg.key)
    tokenChain.set(h.t1, h.ch.cfg.key)
    emit({ phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym, done: hi_i + 1, total: hits.length })

    const origin = Number((await h.ch.readStrict(h.vrm, 'ACCUMULATOR_ORIGIN')) ?? 0)
    if (!origin || Number.isNaN(origin)) throw new Error('ACCUMULATOR_ORIGIN unreadable')
    const tsCache = new Map<number, number>()
    const decayed = (bias: bigint, slope: bigint, ts: number, at: number) => { if (slope === 0n) return bias; const d = slope * BigInt(at - ts); return bias > d ? bias - d : 0n }
    if (origin < LAUNCH_TS - 86_400 || origin > h.ch.blockTs) {
      throw new Error(`ACCUMULATOR_ORIGIN implausible: ${origin} launch=${LAUNCH_TS} block=${h.ch.blockTs}`)
    }
    const userCpCount = Number(h.idx)

    const pCount = Number((await h.ch.readStrict(h.vrm, 'incentiveCount')) ?? 0n)
    const progs: ({ token: string; rate: bigint; start: number; end: number } | null)[] = []
    for (let p = 1; p <= pCount; p++) progs.push(normProg(await h.ch.readStrict(h.vrm, 'incentive', [BigInt(p)])))

    const probeIdx = [...new Set([1, h.hi! - 1, h.hi!])].filter((i) => i >= 0 && i <= h.hi!)
    if (opts.debug) {
      for (const idx of probeIdx) {
        if (idx < 0 || idx > h.hi!) continue
        const p = await h.ch.read(h.vrm, 'globalRewardPointHistory', [BigInt(idx)])
        const ts = globalTs(p)
        const raw = await h.ch.read(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(idx)])
        const vals = [0, 1, 2, 3].map((k) => (raw == null ? 'null' : String(big(pick(raw, k)))))
        emit({
          phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
          message: `${idx} ${ts} ${vals.join(' ')}`,
        })
      }
    }

    for (const mo of monthStarts) {
      if (mo.end <= LAUNCH_TS) continue
      const rec = nft.months.get(mo.label)!

      const share = bucket(), incShare = bucket()
      let poolWeight = 0n
      let active = false

      const gIdxStart = await globalCpIndexAtOrAfter(h.ch, h.vrm, 0, h.hi!, mo.start, tsCache)
      const gIdxEnd = await globalCpIndexAtOrAfter(h.ch, h.vrm, 0, h.hi!, mo.end, tsCache)
      if (gIdxEnd - gIdxStart < 3) rec.coarse = true

      const a = mo.start, b = mo.end
      for (let u = 1; u <= userCpCount; u++) {
        const up = h.points![u - 1]
        if (!up) continue
        const segStart = Math.max(a, up.ts)
        const segEnd = Math.min(b, u < userCpCount ? h.points![u]!.ts : b)
        if (segEnd <= segStart) continue

        const wStart = up.permanent > 0n ? up.permanent : decayed(up.bias, up.slope, up.ts, segStart)
        const wEnd = up.permanent > 0n ? up.permanent : decayed(up.bias, up.slope, up.ts, segEnd)
        const secs = BigInt(segEnd - segStart)
        rec.assignedWeighted += (wStart + wEnd) * secs / 2n
        poolWeight += (wStart + wEnd) * secs / 2n
        if (wStart > 0n || wEnd > 0n) active = true

        for (let p = 1; p <= pCount; p++) {
          const prog = progs[p - 1]
          if (!prog) continue
          tokenChain.set(prog.token, h.ch.cfg.key)
          const pa = Math.max(segStart, prog.start), pb = Math.min(segEnd, prog.end)
          if (pb <= pa) continue
          const secs2 = BigInt(pb - pa)
          const sup = await readSupply(h.ch, h.vrm, Math.floor((pa + pb) / 2))
          if (sup != null && sup > 0n) {
            const wMid = (wStart + wEnd) / 2n
            addTo(incShare, prog.token, (prog.rate * wMid * secs2) / (sup * PRECISION))
          } else {
            emit({ phase: 'months', tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym, message: `supply-miss inc` })
          }
        }

        let endTs = segEnd
        if (up.permanent === 0n && up.bias > 0n && up.slope > 0n) {
          const stakeEnd = up.ts + Number(up.bias / up.slope)
          if (stakeEnd < endTs) endTs = stakeEnd
        }
        const i1 = await globalCpIndexAtOrBefore(h.ch, h.vrm, 0, h.hi!, segStart, tsCache)
        const i2 = await globalCpIndexAtOrBefore(h.ch, h.vrm, 0, h.hi!, endTs, tsCache)
        if (i2 <= i1) continue
        if (up.permanent > 0n || up.bias > 0n) {
          const accS = acc4(await h.ch.readStrict(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(i1)]))
          const accE = i2 >= h.hi!
            ? acc4(await h.ch.readStrict(h.vrm, 'feeRewardPerVotingPower'))
            : acc4(await h.ch.readStrict(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(i2)]))
          if (accS && accE) {
            for (const [n, tok] of [[0, h.t0], [1, h.t1]] as const) {
              const dAcc = accE[n] > accS[n] ? accE[n] - accS[n] : 0n
              const dAccT = accE[n + 2] > accS[n + 2] ? accE[n + 2] - accS[n + 2] : 0n
              let num: bigint
              if (up.permanent > 0n) num = up.permanent * dAcc
              else {
                const coeff = up.bias + up.slope * BigInt(up.ts - origin)
                const pos = coeff * dAcc
                const neg = up.slope * dAccT
                num = pos - neg
              }
              addRaw(share, tok, num)
            }
          }
        }
      }

      for (const [t, v] of share) {
        const clamped = v > 0n ? v : 0n
        share.set(t, clamped / FEE_PRECISION)
      }

      if (active) {
        rec.pools.push({
          chain: h.ch.cfg.key, chainId: h.ch.chainId, gauge: h.gauge, pool: h.pool, symbol: h.sym, vrm: h.vrm,
          share, incShare, weight: poolWeight,
        })
        for (const [t, v] of share) addTo(rec.totals, t, v)
        for (const [t, v] of incShare) addTo(rec.totals, t, v)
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

  // 价格
  const priceMap = new Map<string, number | null>()
  const unpriced = new Set<string>()

  async function priceFor(token: string, symbol: string): Promise<number | null> {
    if (priceMap.has(token)) return priceMap.get(token)!
    const chainKey = tokenChain.get(token) ?? 'base'
    let p: number | null = null
    if (STABLES.has(token.toLowerCase()) || STABLE_SYMBOLS.has(symbol)) p = 1
    else {
      const key = `price|${chainKey}:${token}`
      if (opts.replay) {
        p = opts.replay.has(key) ? JSON.parse(opts.replay.get(key)!) : null
      } else {
        p = await spotPrice(chainKey, token, symbol, signal)
        opts.record?.({ chain: chainKey, to: 'price', fn: `${chainKey}:${token}`, args: '', result: p })
      }
    }
    priceMap.set(token, p)
    return p
  }

  async function render(map: Map<string, bigint>): Promise<TokenAmount[]> {
    const out: TokenAmount[] = []
    for (const [token, amount] of map) {
      if (amount < 0n) continue
      const chainKey = tokenChain.get(token) ?? 'base'
      const ch = chains.find((c) => c.cfg.key === chainKey) ?? base!
      const m = await tokenMeta(ch, token)
      const price = await priceFor(token, m.symbol)
      if (price == null || m.decimals == null) unpriced.add(`${chainKey}:${m.symbol}`)
      const human = m.decimals == null ? null : Number(formatUnits(amount, m.decimals))
      out.push({
        chain: chainKey, token, symbol: m.symbol,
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
  const allTokens = new Set<string>()
  for (const nft of nftMap.values()) {
    for (const rec of nft.months.values()) {
      for (const p of rec.pools) {
        for (const t of p.share.keys()) allTokens.add(t)
        for (const t of p.incShare.keys()) allTokens.add(t)
      }
      for (const t of rec.totals.keys()) allTokens.add(t)
    }
  }
  emit({ phase: 'price', total: allTokens.size })
  let priceDone = 0
  for (const t of allTokens) {
    const ck = tokenChain.get(t) ?? 'base'
    const ch = chains.find((c) => c.cfg.key === ck) ?? base!
    const m = await tokenMeta(ch, t)
    await priceFor(t, m.symbol)
    priceDone++
    if (priceDone % 25 === 0) emit({ phase: 'price', done: priceDone, total: allTokens.size })
  }

  // 汇总
  const outNfts: NftOut[] = []
  let yearAccruedUsdc = 0
  for (const nft of nftMap.values()) {
    const months: Record<string, MonthOut> = {}
    const yearAccrued = bucket()
    for (const mo of monthStarts) {
      const rec = nft.months.get(mo.label)!
      const total = nft.totalPower.get(mo.label) ?? 0n
      const secs = BigInt(mo.end - mo.start)
      const avgAssigned = secs > 0n ? rec.assignedWeighted / secs : 0n
      const idle = total > avgAssigned ? total - avgAssigned : 0n
      const pools: PoolOut[] = []
      for (const p of rec.pools) {
        const poolAvg = secs > 0n ? p.weight / secs : 0n
        const shareOfMonth = rec.assignedWeighted > 0n ? Number(p.weight) / Number(rec.assignedWeighted) : 0
        pools.push({
          chain: p.chain, chainId: p.chainId, gauge: p.gauge, pool: p.pool, symbol: p.symbol, vrm: p.vrm,
          weight: poolAvg.toString(),
          shareOfMonth: Number(shareOfMonth.toFixed(4)),
          accruedFees: await render(p.share),
          accruedIncentives: await render(p.incShare),
        })
      }
      const t = await render(rec.totals)
      for (const [token, amount] of rec.totals) addTo(yearAccrued, token, amount)
      const totalUsdc = t.reduce((s, x) => s + (x.usdc ?? 0), 0)
      yearAccruedUsdc += totalUsdc
      pools.sort((x, y) => x.chain.localeCompare(y.chain) || x.gauge.localeCompare(y.gauge))
      months[mo.label] = {
        coarse: rec.coarse,
        idlePower: idle.toString(),
        assignedAvg: avgAssigned.toString(),
        poolCount: pools.length,
        pools, totals: t, totalUsdc,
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

  outNfts.sort((a, b) => Number(a.tokenId) - Number(b.tokenId))

  emit({ phase: 'done', message: `unpriced: ${[...unpriced].join(', ') || 'none'}` })

  return {
    version: LEDGER_VERSION,
    year,
    generatedAt: new Date().toISOString(),
    coverage,
    nfts: outNfts,
    yearAccruedUsdc,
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
      const key = `${h.gauge}-${tok}`
      if (seen.has(key)) continue
      seen.add(key)
      const m = await tokenMeta(h.ch, tok)
      const price = await spotPrice(h.ch.cfg.key, tok, m.symbol, signal)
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
      const key = `${h.gauge}-${prog.token}`
      if (seen.has(key)) continue
      seen.add(key)
      const m = await tokenMeta(h.ch, prog.token)
      const price = await spotPrice(h.ch.cfg.key, prog.token, m.symbol, signal)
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
    .sort((a, b) => Number(a.tokenId) - Number(b.tokenId))

  emit({ phase: 'done', message: `unclaimed nfts ${nfts.length}` })
  return { version: UNCLAIMED_VERSION, generatedAt: new Date().toISOString(), coverage, nfts }
}