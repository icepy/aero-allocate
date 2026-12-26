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

export type Pair = [string, string]

export interface TokenAmount {
  chain: string
  token: string
  symbol: string
  amount: string
  decimals: number
  price: number | null
  priceTs: number
  usdc: number | null
}

export interface UnclaimedFact {
  chain: string
  gauge: string
  pool: string
  token: string
  symbol: string
  amount: string
  asOf: number
}

export interface PoolOut {
  chain: string
  chainId: number
  gauge: string
  pool: string
  symbol: string
  vrm: string
  poolCollectedFees: { token: string; symbol: string; amount: string }[]
  poolCollectedIncentives: { token: string; symbol: string; amount: string }[]
  yourFees: TokenAmount[]
  yourIncentives: TokenAmount[]
}

interface PoolRaw {
  chain: string
  chainId: number
  gauge: string
  pool: string
  symbol: string
  vrm: string
  collected: Map<string, bigint>
  share: Map<string, bigint>
  incPool: Map<string, bigint>
  incShare: Map<string, bigint>
}

interface PoolStored {
  chain: string
  chainId: number
  gauge: string
  pool: string
  symbol: string
  vrm: string
  collected: Pair[]
  share: Pair[]
  incPool: Pair[]
  incShare: Pair[]
}

export interface MonthOut {
  coarse: boolean
  idlePower: string
  assignedAvg: string
  pools: PoolOut[]
  totals: TokenAmount[]
  totalUsdc: number
}

export interface NftOut {
  tokenId: string
  held: boolean | null
  claimed: boolean
  verified: boolean
  suspect: boolean
  contractTotalUnclaimed: { token: string; symbol: string; amount: string }[]
  unclaimed: UnclaimedFact[]
  yearTotals: TokenAmount[]
  months: Record<string, MonthOut>
}

export interface LedgerFile {
  version: 2
  address?: string
  year: number
  generatedAt: string
  coverage: { chain: string; pools: number; ok: boolean; error?: string }[]
  nfts: NftOut[]
  yearTotalUsdc: number
}

export interface ChainPayload {
  chain: string
  nfts: {
    tokenId: string
    claimed: boolean
    contractTotal: Pair[]
    months: { label: string; pools: PoolStored[] }[]
  }[]
}

export type ProgressPhase =
  | 'init' | 'scan' | 'timeline' | 'months' | 'price' | 'write' | 'done' | 'log'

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
const mapToArr = (m: Map<string, bigint>): Pair[] => [...m].map(([k, v]) => [k, v.toString()])
const arrToMap = (a: Pair[] | undefined): Map<string, bigint> =>
  new Map((a ?? []).map(([k, v]) => [k, BigInt(v)]))
const toStored = (p: PoolRaw): PoolStored => ({
  chain: p.chain, chainId: p.chainId, gauge: p.gauge, pool: p.pool, symbol: p.symbol, vrm: p.vrm,
  collected: mapToArr(p.collected), share: mapToArr(p.share),
  incPool: mapToArr(p.incPool), incShare: mapToArr(p.incShare),
})
function addTo(map: Map<string, bigint>, token: string, amount: bigint) {
  if (!token || amount < 0n) return
  map.set(token, (map.get(token) ?? 0n) + amount)
}

async function globalCpIndexAtOrAfter(ch: Chain, vrm: string, lo: number, hi: number, targetTs: number, tsCache: Map<number, number>) {
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    let ts = tsCache.get(mid)
    if (ts === undefined) { ts = globalTs(await ch.read(vrm, 'globalRewardPointHistory', [BigInt(mid)])) ?? 0; tsCache.set(mid, ts) }
    if (ts === targetTs) return mid
    if (ts < targetTs) lo = mid + 1
    else hi = mid
  }
  return lo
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
}

export async function openBaseChain(key: string, opts: Partial<RunOptions> = {}): Promise<Chain> {
  const cfg = NETWORKS.find((n) => n.key === 'base')!
  const ch = new Chain(cfg, key, { ...opts, year: opts.year ?? 0, key: opts.key ?? key })
  await ch.init()
  return ch
}

// ---------- 元数据 / 价格 ----------

const metaCache = new Map<string, Promise<{ symbol: string; decimals: number }>>()

export function resetMetaCache() {
  metaCache.clear()
}

function tokenMeta(ch: Chain, token: string | null) {
  if (!token) return Promise.resolve({ symbol: '?', decimals: 18 })
  const key = `${ch.cfg.key}:${token}`
  const hit = metaCache.get(key)
  if (hit) return hit
  const p = (async () => {
    const [sym, dec] = await Promise.all([ch.read(token, 'symbol'), ch.read(token, 'decimals')])
    if (sym == null || dec == null) throw new Error(`meta failed for ${key}`)
    return { symbol: sym as string, decimals: Number(dec as any) }
  })().catch(() => {
    if (metaCache.get(key) === p) metaCache.delete(key)
    return { symbol: '?', decimals: 18 }
  })
  metaCache.set(key, p)
  return p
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
  claimed: boolean
  unclaimedKeys: Set<string>
  months: Map<string, { coarse: boolean; totalPower: bigint; assignedWeighted: bigint; pools: PoolRaw[]; totals: Map<string, bigint> }>
  contractTotal: Map<string, bigint>
  totalPower: Map<string, bigint>
  unclaimed: UnclaimedFact[]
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
  const chains: Chain[] = []
  const coverage: LedgerFile['coverage'] = []
  for (const cfg of NETWORKS) {
    if (chainFilter && !chainFilter.has(cfg.key)) continue
    const ch = new Chain(cfg, opts.key, opts)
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
    base = new Chain(cfg, opts.key, opts)
    await base.init()
    emit({ phase: 'log', message: 'base used only for VotingEscrow, not scanned' })
  }

  // 枚举 NFT
  emit({ phase: 'init', message: 'enumerating NFTs' })
  const ids = new Set<string>()
  for (const id of extraIds) ids.add(BigInt(id).toString())
  if (!ids.size) throw new Error('no tokenId given')

  // 扫描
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
        if (opts.debug) emit({ phase: 'scan', chain: ch.cfg.key, tokenId: idStr, gauge, message: 'check' })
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
    const hiRaw = await h.ch.read(h.vrm, 'globalCheckpointIndex')
    const hi = hiRaw == null ? null : Number(hiRaw)
    if (hi == null || hi === 0) {
      emit({ phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, message: `globalCheckpointIndex=${hi}` })
      if (hi === 0) throw new Error(`globalCheckpointIndex=0 for #${h.tokenId} ${h.gauge}`)
    }
    h.hi = hi ?? 0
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
      claimed: false,
      unclaimedKeys: new Set(),
      months: new Map(),
      contractTotal: bucket(),
      totalPower: new Map(),
      unclaimed: [],
    }
    for (const mo of monthStarts) {
      nft.months.set(mo.label, { coarse: false, totalPower: 0n, assignedWeighted: 0n, pools: [], totals: bucket() })
    }
    nftMap.set(idStr, nft)
  }

  for (const nft of nftMap.values()) {
    for (const mo of monthStarts) {
      nft.totalPower.set(
        mo.label,
        mo.end <= LAUNCH_TS ? 0n : big(await base.read(VOTING_ESCROW, 'balanceOfNFTAt', [BigInt(nft.tokenId), BigInt(mo.end - 1)])),
      )
    }
  }

  // 按月统计
  const payloads: ChainPayload[] = []

  for (const [hi_i, h] of hits.entries()) {
    assertLive(signal)
    const nft = nftMap.get(h.tokenId)!
    tokenChain.set(h.t0, h.ch.cfg.key)
    tokenChain.set(h.t1, h.ch.cfg.key)
    emit({ phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym, done: hi_i + 1, total: hits.length })

    const origin = Number((await h.ch.read(h.vrm, 'ACCUMULATOR_ORIGIN')) ?? 0)
    if (!origin || Number.isNaN(origin)) throw new Error('ACCUMULATOR_ORIGIN unreadable')
    const fs = await h.ch.read(h.vrm, 'feeClaimState', [BigInt(h.tokenId)])
    if (opts.debug) {
      emit({
        phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
        message: `feeClaimState raw=${JSON.stringify(fs, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))}`,
      })
    }
    const fs0 = fs ? Number(fs[0]) : 0
    if (fs0 > 0) nft.claimed = true
    const startUserCp = 1
    const userCpCount = Number(h.idx)
    const tsCache = new Map<number, number>()
    const tsAt = async (i: number) => { let t = tsCache.get(i); if (t === undefined) { t = globalTs(await h.ch.read(h.vrm, 'globalRewardPointHistory', [BigInt(i)])) ?? 0; tsCache.set(i, t) } return t }
    const decayed = (bias: bigint, slope: bigint, ts: number, at: number) => { if (slope === 0n) return bias; const d = slope * BigInt(at - ts); return bias > d ? bias - d : 0n }

    const pCount = Number((await h.ch.read(h.vrm, 'incentiveCount')) ?? 0n)
    const progs: ({ token: string; rate: bigint; start: number; end: number } | null)[] = []
    for (let p = 1; p <= pCount; p++) progs.push(normProg(await h.ch.read(h.vrm, 'incentive', [BigInt(p)])))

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

      const collected = bucket(), share = bucket(), incPool = bucket(), incShare = bucket()
      let active = false

      const gIdxStart = await globalCpIndexAtOrAfter(h.ch, h.vrm, 0, h.hi!, mo.start, tsCache)
      const gIdxEnd = await globalCpIndexAtOrAfter(h.ch, h.vrm, 0, h.hi!, mo.end, tsCache)
      if (gIdxEnd - gIdxStart < 3) rec.coarse = true

      const a = mo.start, b = mo.end
      for (let u = startUserCp; u <= userCpCount; u++) {
        const up = h.points![u - 1]
        if (!up) continue
        const segStart = Math.max(a, up.ts)
        const segEnd = Math.min(b, u < userCpCount ? h.points![u]!.ts : b)
        if (segEnd <= segStart) continue

        const wStart = up.permanent > 0n ? up.permanent : decayed(up.bias, up.slope, up.ts, segStart)
        const wEnd = up.permanent > 0n ? up.permanent : decayed(up.bias, up.slope, up.ts, segEnd)
        const secs = BigInt(segEnd - segStart)
        rec.assignedWeighted += (wStart + wEnd) * secs / 2n
        if (wStart > 0n || wEnd > 0n) active = true

        for (let p = 1; p <= pCount; p++) {
          const prog = progs[p - 1]
          if (!prog) continue
          tokenChain.set(prog.token, h.ch.cfg.key)
          const pa = Math.max(segStart, prog.start), pb = Math.min(segEnd, prog.end)
          if (pb <= pa) continue
          const secs2 = BigInt(pb - pa)
          const supplyEnd = big(await h.ch.read(h.vrm, 'supplyAt', [BigInt(pb - 1)]))
          if (supplyEnd > 0n) addTo(incShare, prog.token, (prog.rate * wEnd * secs2) / (supplyEnd * PRECISION))
          addTo(incPool, prog.token, (prog.rate * secs2) / PRECISION)
        }

        const gLo = await globalCpIndexAtOrAfter(h.ch, h.vrm, 0, h.hi!, segStart, tsCache)
        if (gLo >= h.hi!) continue
        let activeEnd = await globalCpIndexAtOrAfter(h.ch, h.vrm, gLo, h.hi!, segEnd, tsCache)
        if (up.permanent === 0n && up.bias > 0n && up.slope > 0n) {
          const stakeEnd = up.ts + Number(up.bias / up.slope)
          if ((await tsAt(activeEnd)) > stakeEnd) {
            activeEnd = await globalCpIndexAtOrAfter(h.ch, h.vrm, gLo, activeEnd, stakeEnd, tsCache)
            if (activeEnd > 0 && (await tsAt(activeEnd)) >= stakeEnd) activeEnd--
          }
        }
        if ((up.permanent > 0n || up.bias > 0n) && gLo < activeEnd) {
          const supplyMid = big(await h.ch.read(h.vrm, 'supplyAt', [BigInt(Math.floor((segStart + segEnd) / 2))]))
          const accS = acc4(await h.ch.read(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(gLo)]))
          const accE = activeEnd >= h.hi!
            ? acc4(await h.ch.read(h.vrm, 'feeRewardPerVotingPower'))
            : acc4(await h.ch.read(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(activeEnd)]))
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
                num = pos <= neg ? 0n : pos - neg
              }
              addTo(share, tok, num / FEE_PRECISION)
              addTo(collected, tok, (dAcc * supplyMid) / FEE_PRECISION)
            }
          }
        }
      }

      if (active) {
        rec.pools.push({
          chain: h.ch.cfg.key, chainId: h.ch.chainId, gauge: h.gauge, pool: h.pool, symbol: h.sym, vrm: h.vrm,
          collected, share, incPool, incShare,
        })
        for (const [t, v] of share) addTo(rec.totals, t, v)
        for (const [t, v] of incShare) addTo(rec.totals, t, v)
      }
      emit({
        phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
        message: `share ${share.size} incShare ${incShare.size} collected ${collected.size}`,
      })
    }

    const efRaw = await h.ch.read(h.vrm, 'earnedFees', [BigInt(h.tokenId), 1000000n])
    if (opts.debug) {
      emit({
        phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
        message: `earnedFees raw=${JSON.stringify(efRaw, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))}`,
      })
    }
    const ef = feePair(efRaw)
    if (ef) { addTo(nft.contractTotal, h.t0, ef[0]); addTo(nft.contractTotal, h.t1, ef[1]) }
    for (const [n, tok] of [[0, h.t0], [1, h.t1]] as const) {
      const v = ef ? ef[n] : 0n
      if (v <= 0n) continue
      const key = `${h.gauge}-${tok}`
      if (nft.unclaimedKeys.has(key)) continue
      const m = await tokenMeta(h.ch, tok)
      nft.unclaimed.push({
        chain: h.ch.cfg.key, gauge: h.gauge, pool: h.pool, token: tok, symbol: m.symbol,
        amount: formatUnits(v, m.decimals), asOf: h.ch.blockTs,
      })
      nft.unclaimedKeys.add(key)
    }

    for (let p = 1; p <= pCount; p++) {
      const v = big(await h.ch.read(h.vrm, 'earnedIncentives', [BigInt(h.tokenId), BigInt(p), 1000000n]))
      if (v > 0n) {
        const prog = progs[p - 1]
        if (prog) {
          tokenChain.set(prog.token, h.ch.cfg.key)
          addTo(nft.contractTotal, prog.token, v)
          const key = `${h.gauge}-${prog.token}`
          if (!nft.unclaimedKeys.has(key)) {
            const m = await tokenMeta(h.ch, prog.token)
            nft.unclaimed.push({
              chain: h.ch.cfg.key, gauge: h.gauge, pool: h.pool, token: prog.token, symbol: m.symbol,
              amount: formatUnits(v, m.decimals), asOf: h.ch.blockTs,
            })
            nft.unclaimedKeys.add(key)
          }
        }
      }
    }

    // 链边界落 payload
    const nextHit = hits[hi_i + 1]
    if (!nextHit || nextHit.ch.cfg.key !== h.ch.cfg.key) {
      const chainKey = h.ch.cfg.key
      const payload: ChainPayload = { chain: chainKey, nfts: [] }
      for (const nt of nftMap.values()) {
        const months: ChainPayload['nfts'][number]['months'] = []
        for (const [label, rec] of nt.months) {
          const pools = rec.pools.filter((p) => p.chain === chainKey).map(toStored)
          if (pools.length) months.push({ label, pools })
        }
        const ct = new Map([...nt.contractTotal].filter(([t]) => (tokenChain.get(t) ?? chainKey) === chainKey))
        payload.nfts.push({ tokenId: nt.tokenId, claimed: nt.claimed, contractTotal: mapToArr(ct), months })
      }
      payloads.push(payload)
      emit({ phase: 'write', chain: chainKey, message: 'chain persisted' })
    }
  }

  // 合并
  for (const nft of nftMap.values()) {
    nft.contractTotal = bucket()
    for (const rec of nft.months.values()) { rec.pools = []; rec.totals = bucket() }
  }
  for (const payload of payloads) {
    for (const n of payload.nfts) {
      const nft = nftMap.get(n.tokenId)
      if (!nft) continue
      if (n.claimed) nft.claimed = true
      for (const [t, v] of arrToMap(n.contractTotal)) addTo(nft.contractTotal, t, v)
      for (const m of n.months) {
        const rec = nft.months.get(m.label)
        if (!rec) continue
        for (const p of m.pools) {
          const pool = {
            chain: p.chain, chainId: p.chainId, gauge: p.gauge, pool: p.pool, symbol: p.symbol, vrm: p.vrm,
            collected: arrToMap(p.collected),
            share: arrToMap(p.share),
            incPool: arrToMap(p.incPool),
            incShare: arrToMap(p.incShare),
          }
          rec.pools.push(pool)
          for (const t of pool.collected.keys()) tokenChain.set(t, pool.chain)
          for (const t of pool.share.keys()) tokenChain.set(t, pool.chain)
          for (const t of pool.incPool.keys()) tokenChain.set(t, pool.chain)
          for (const t of pool.incShare.keys()) tokenChain.set(t, pool.chain)
          for (const [t, v] of pool.share) addTo(rec.totals, t, v)
          for (const [t, v] of pool.incShare) addTo(rec.totals, t, v)
        }
      }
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
        try {
          const r = await fetch(`https://coins.llama.fi/prices/current/${chainKey}:${token}`, { signal })
          if (r.ok) {
            const j = await r.json()
            const v = j?.coins?.[`${chainKey}:${token}`]?.price
            if (typeof v === 'number') p = v
            opts.record?.({ chain: chainKey, to: 'price', fn: `${chainKey}:${token}`, args: '', result: p })
          }
        } catch (e: any) {
          if (e?.name === 'AbortError') throw e
        }
      }
    }
    priceMap.set(token, p)
    return p
  }

  async function render(map: Map<string, bigint>): Promise<TokenAmount[]> {
    const out: TokenAmount[] = []
    for (const [token, amount] of map) {
      const chainKey = tokenChain.get(token) ?? 'base'
      const ch = chains.find((c) => c.cfg.key === chainKey) ?? base!
      const m = await tokenMeta(ch, token)
      const price = await priceFor(token, m.symbol)
      if (price == null) unpriced.add(`${chainKey}:${m.symbol}`)
      const human = Number(formatUnits(amount, m.decimals))
      out.push({
        chain: chainKey, token, symbol: m.symbol,
        amount: formatUnits(amount, m.decimals),
        decimals: m.decimals,
        price,
        priceTs: ch.blockTs,
        usdc: price == null ? null : human * price,
      })
    }
    return out.sort((a, b) => a.chain.localeCompare(b.chain) || a.token.localeCompare(b.token))
  }

  // 预取价格
  const allTokens = new Set<string>()
  for (const nft of nftMap.values()) {
    for (const rec of nft.months.values()) {
      for (const p of rec.pools) {
        for (const t of p.collected.keys()) allTokens.add(t)
        for (const t of p.share.keys()) allTokens.add(t)
        for (const t of p.incPool.keys()) allTokens.add(t)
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
  let yearTotalUsdc = 0
  for (const nft of nftMap.values()) {
    const months: Record<string, MonthOut> = {}
    let suspect = false
    const recon = bucket()
    for (const mo of monthStarts) {
      const rec = nft.months.get(mo.label)!
      const pools: PoolOut[] = []
      for (const p of rec.pools) {
        pools.push({
          chain: p.chain, chainId: p.chainId, gauge: p.gauge, pool: p.pool, symbol: p.symbol, vrm: p.vrm,
          poolCollectedFees: (await render(p.collected)).map(({ token, symbol, amount }) => ({ token, symbol, amount })),
          poolCollectedIncentives: (await render(p.incPool)).map(({ token, symbol, amount }) => ({ token, symbol, amount })),
          yourFees: await render(p.share),
          yourIncentives: await render(p.incShare),
        })
      }
      const t = await render(rec.totals)
      for (const [token, amount] of rec.totals) addTo(recon, token, amount)
      const totalUsdc = t.reduce((s, x) => s + (x.usdc ?? 0), 0)
      yearTotalUsdc += totalUsdc
      const total = nft.totalPower.get(mo.label) ?? 0n
      const secs = BigInt(mo.end - mo.start)
      const avgAssigned = secs > 0n ? rec.assignedWeighted / secs : 0n
      const idle = total > avgAssigned ? total - avgAssigned : 0n
      pools.sort((x, y) => x.chain.localeCompare(y.chain) || x.gauge.localeCompare(y.gauge))
      months[mo.label] = {
        coarse: rec.coarse,
        idlePower: idle.toString(),
        assignedAvg: avgAssigned.toString(),
        pools, totals: t, totalUsdc,
      }
    }

    const yearTotals = await render(recon)
    for (const [token, amount] of recon) {
      const ck = tokenChain.get(token) ?? 'base'
      const ch = chains.find((c) => c.cfg.key === ck) ?? base!
      const sym = (await tokenMeta(ch, token)).symbol
      const ct = nft.contractTotal.get(token)
      if (!ct || ct <= 0n) {
        emit({ phase: 'log', tokenId: nft.tokenId, message: `[info] ${sym} ours=${amount} unclaimed=0` })
        continue
      }
      const ratio = Number(amount) / Number(ct)
      const ok = ratio >= 0.9 && ratio <= 1.1
      const tag = nft.claimed ? 'info' : ok ? 'OK' : 'SUSPECT'
      emit({
        phase: 'log', tokenId: nft.tokenId,
        message: `[${tag}] ${sym} ours=${amount} unclaimed=${ct} ratio=${ratio.toFixed(3)}`,
      })
      if (!nft.claimed && !ok) suspect = true
    }

    const contractTotal: NftOut['contractTotalUnclaimed'] = []
    for (const [token, amount] of nft.contractTotal) {
      const ck = tokenChain.get(token) ?? 'base'
      const ch = chains.find((c) => c.cfg.key === ck) ?? base!
      const m = await tokenMeta(ch, token)
      contractTotal.push({ token, symbol: m.symbol, amount: formatUnits(amount, m.decimals) })
    }

    outNfts.push({
      tokenId: nft.tokenId,
      held: nft.held,
      claimed: nft.claimed,
      verified: contractTotal.length > 0 && !nft.claimed,
      suspect,
      contractTotalUnclaimed: contractTotal,
      unclaimed: nft.unclaimed.sort((a, b) => a.chain.localeCompare(b.chain) || a.token.localeCompare(b.token)),
      yearTotals,
      months: Object.fromEntries(Object.entries(months).sort(([a], [b]) => a.localeCompare(b))),
    })
  }

  outNfts.sort((a, b) => Number(a.tokenId) - Number(b.tokenId))

  emit({ phase: 'done', message: `unpriced: ${[...unpriced].join(', ') || 'none'}` })

  return {
    version: 2,
    year,
    generatedAt: new Date().toISOString(),
    coverage,
    nfts: outNfts,
    yearTotalUsdc,
  }
}