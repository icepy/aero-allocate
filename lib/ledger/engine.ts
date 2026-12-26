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
const LAUNCH_TS = Math.floor(Date.UTC(2026, 9, 21) / 1000)
const BATCH_SIZE = 25
const CONCURRENCY = 1
const FAR = Number.MAX_SAFE_INTEGER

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
])

// ---------- 公开类型 ----------

export type Pair = [string, string]

export interface TokenAmount {
  chain: string
  token: string
  symbol: string
  amount: string
  usdc: number | null
}

export interface PoolOut {
  chain: string
  chainId: number
  gauge: string
  pool: string
  symbol: string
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
  yearTotals: TokenAmount[]
  months: Record<string, MonthOut>
}

export interface LedgerFile {
  address?: string
  year: number
  generatedAt: string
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

export interface RecordEntry { to: string; fn: string; args: string; result: any }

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
const accPair = (p: any): BigPair | null => (p == null ? null : [big(pick(p, 0)), big(pick(p, 1))])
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
  chain: p.chain, chainId: p.chainId, gauge: p.gauge, pool: p.pool, symbol: p.symbol,
  collected: mapToArr(p.collected), share: mapToArr(p.share),
  incPool: mapToArr(p.incPool), incShare: mapToArr(p.incShare),
})
function addTo(map: Map<string, bigint>, token: string, amount: bigint) {
  if (!token || amount < 0n) return
  map.set(token, (map.get(token) ?? 0n) + amount)
}

async function binSearch(ch: Chain, vrm: string, targetTs: number, hi: number) {
  let lo = 0, h = hi
  while (lo < h) {
    const mid = lo + Math.floor((h - lo) / 2)
    const p = await ch.read(vrm, 'globalRewardPointHistory', [BigInt(mid)])
    if ((globalTs(p) ?? 0) >= targetTs) h = mid
    else lo = mid + 1
  }
  return lo
}

async function atOrBefore(ch: Chain, vrm: string, targetTs: number, hi: number) {
  let lo = 0, h = hi, ans = -1
  while (lo <= h) {
    const mid = lo + Math.floor((h - lo) / 2)
    const p = await ch.read(vrm, 'globalRewardPointHistory', [BigInt(mid)])
    if ((globalTs(p) ?? 0) <= targetTs) { ans = mid; lo = mid + 1 }
    else h = mid - 1
  }
  return ans
}

export function weightAt(points: { ts: number; bias: bigint; slope: bigint; permanent: bigint }[], t: number): bigint {
  let lo = 0, hi = points.length - 1, idx = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (points[mid]!.ts <= t) { idx = mid; lo = mid + 1 } else hi = mid - 1
  }
  if (idx < 0) return 0n
  const p = points[idx]!
  if (p.permanent > 0n) return p.permanent
  if (p.slope === 0n) return p.bias
  const dec = p.slope * BigInt(t - p.ts)
  return p.bias > dec ? p.bias - dec : 0n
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
    assertLive(this.signal)
    const chainId = await this.raw('eth_chainId', [])
    this.chainId = Number(chainId)
    const code = await this.raw('eth_getCode', [this.cfg.registry, 'latest'])
    if (!code || code === '0x') throw new Error('registry has no code')
    this.block = await this.raw('eth_blockNumber', [])
    this.emit({ phase: 'init', chain: this.cfg.key, message: `block ${this.block}` })
  }

  async raw(method: string, params: any[]): Promise<any> {
    const rk = `raw|${method}`
    if (this.replay) {
      if (!this.replay.has(rk)) throw new Error(`no replay for ${rk}`)
      return JSON.parse(this.replay.get(rk)!)
    }
    for (let i = 0; i < 5; i++) {
      assertLive(this.signal)
      const r = await fetch(this.rpc, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: this.id++, method, params }),
        signal: this.signal,
      })
      if (r.ok) {
        const j = await r.json()
        if (j.error) throw new Error(`${method}: ${j.error.message}`)
        this.record?.({ to: 'raw', fn: method, args: '', result: j.result })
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
      if (this.signal?.aborted) { reject(new DOMException('cancelled', 'AbortError')); return }
      this.pending.push({ to, data, functionName, argsKey, resolve, reject })
      if (this.pending.length >= BATCH_SIZE) void this.flush()
      else if (!this.timer) this.timer = setTimeout(() => void this.flush(), 5)
    })
  }

  async flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    if (this.inflight >= CONCURRENCY || !this.pending.length) {
      if (this.pending.length) this.timer = setTimeout(() => void this.flush(), 20)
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
          const key = `${it.to}|${it.functionName}|${it.argsKey}`
          if (!this.replay.has(key)) { it.reject(new Error(`no replay for ${key}`)); continue }
          try {
            it.resolve(decodeFunctionResult({ abi, functionName: it.functionName as any, data: JSON.parse(this.replay.get(key)!) } as any) as any)
          } catch (e) { it.reject(e) }
        }
      } finally {
        this.inflight--
        if (this.pending.length) void this.flush()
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
          this.record?.({ to: it.to, fn: it.functionName, args: it.argsKey, result: res.result })
          it.resolve(decoded)
        } catch (e) { it.reject(e) }
      }
    } catch (e) {
      for (const it of batch) it.reject(e)
    } finally {
      this.inflight--
      if (this.pending.length) void this.flush()
    }
  }

  read(to: string, functionName: string, args: any[] = []): Promise<any> {
    const key = `${to}:${functionName}:${args.join(',')}`
    const hit = this.cache.get(key)
    if (hit) return hit
    const p = this.call(to, functionName, args).catch((e) => {
      if (e?.name === 'AbortError') throw e
      if (this.debug) this.emit({ phase: 'log', chain: this.cfg.key, message: `${functionName}@${to} failed: ${e.message}` })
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

function tokenMeta(ch: Chain, token: string | null) {
  if (!token) return Promise.resolve({ symbol: '?', decimals: 18 })
  const key = `${ch.cfg.key}:${token}`
  const hit = metaCache.get(key)
  if (hit) return hit
  const p = (async () => {
    const [sym, dec] = await Promise.all([ch.read(token, 'symbol'), ch.read(token, 'decimals')])
    return { symbol: (sym as string) ?? '?', decimals: Number((dec as any) ?? 18) }
  })()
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
  last: { ts: number; bias: bigint; slope: bigint; permanent: bigint } | null
  points?: { ts: number; bias: bigint; slope: bigint; permanent: bigint }[]
  segs?: { start: number; end: number; bias: bigint; slope: bigint; permanent: bigint }[]
  hi?: number
}

interface NftState {
  tokenId: string
  held: boolean | null
  claimed: boolean
  months: Map<string, { coarse: boolean; totalPower: bigint; assignedWeighted: bigint; pools: PoolRaw[]; totals: Map<string, bigint> }>
  contractTotal: Map<string, bigint>
  totalPower: Map<string, bigint>
}

export async function runLedger(opts: RunOptions): Promise<LedgerFile> {
  const emit = makeEmit(opts.onProgress)
  const year = opts.year
  if (!opts.key) throw new Error('missing Alchemy key')
  if (!year) throw new Error('missing year')
  const signal = opts.signal

  const chainFilter = opts.chainFilter?.length ? new Set(opts.chainFilter) : null
  const monthFilter = opts.monthFilter
  const extraIds = (opts.tokenIds ?? []).filter(Boolean)

  const tokenChain = new Map<string, string>()

  // 链初始化
  const chains: Chain[] = []
  for (const cfg of NETWORKS) {
    if (chainFilter && !chainFilter.has(cfg.key)) continue
    const ch = new Chain(cfg, opts.key, opts)
    try {
      await ch.init()
      chains.push(ch)
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e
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

  const heldMap = new Map<string, boolean | null>()
  for (const idStr of ids) heldMap.set(idStr, null)

  // 扫描
  emit({ phase: 'scan', message: 'scanning voted gauges' })
  const hits: Hit[] = []
  for (const ch of chains) {
    const factories = (await ch.call(ch.cfg.registry, 'gaugeFactories')) as string[]
    const gauges = new Set<string>()
    for (const f of factories) {
      const list = ((await ch.read(ch.cfg.registry, 'factoryToGauges', [f])) ?? []) as string[]
      for (const g of list) gauges.add(g)
    }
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
        const last = normPoint(await ch.read(vrm, 'userRewardPointHistory', [BigInt(idStr), idx]))
        const t0 = await ch.read(vrm, 'token0')
        const t1 = await ch.read(vrm, 'token1')
        const target = await ch.read(ch.cfg.registry, 'gaugeToTarget', [gauge])
        const pool = target && target !== ZERO_GAUGE ? target : gauge
        const sym = await pairLabel(ch, t0, t1)
        emit({ phase: 'scan', chain: ch.cfg.key, tokenId: idStr, gauge, symbol: sym, message: 'hit' })
        hits.push({ ch, tokenId: idStr, gauge, vrm, pool, t0, t1, sym, idx, last })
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
    const segs: NonNullable<Hit['segs']> = []
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!
      const end = i + 1 < points.length ? points[i + 1]!.ts : FAR
      if (end > p.ts) segs.push({ start: p.ts, end, bias: p.bias, slope: p.slope, permanent: p.permanent })
    }
    h.segs = segs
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
      held: heldMap.get(idStr) ?? null,
      claimed: false,
      months: new Map(),
      contractTotal: bucket(),
      totalPower: new Map(),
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

    const meta0 = await tokenMeta(h.ch, h.t0)
    const meta1 = await tokenMeta(h.ch, h.t1)
    const divisor0 = 10n ** BigInt(18 + meta0.decimals)
    const divisor1 = 10n ** BigInt(18 + meta1.decimals)
    const rawDec0 = await h.ch.read(h.t0, 'decimals')
    const rawDec1 = await h.ch.read(h.t1, 'decimals')
    const dec0 = rawDec0 == null ? null : Number(rawDec0)
    const dec1 = rawDec1 == null ? null : Number(rawDec1)

    const fs = await h.ch.read(h.vrm, 'feeClaimState', [BigInt(h.tokenId)])
    emit({
      phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
      message: `feeClaimState raw=${JSON.stringify(fs, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))}`,
    })
    const fs0 = fs ? Number(fs[0]) : 0
    if (fs && Number(fs[0]) > 0) nft.claimed = true
    let baseIdx = fs0 > h.hi! ? h.hi! : fs0

    for (const mo of monthStarts) {
      if (mo.end <= LAUNCH_TS) continue
      const rec = nft.months.get(mo.label)!

      const collected = bucket(), share = bucket(), incPool = bucket(), incShare = bucket()
      let active = false
      const pCount = Number((await h.ch.read(h.vrm, 'incentiveCount')) ?? 0n)

      const gStart = await binSearch(h.ch, h.vrm, mo.start, h.hi!)
      const gEnd = await binSearch(h.ch, h.vrm, mo.end, h.hi!)
      if (gEnd - gStart < 3) rec.coarse = true

      for (const seg of h.segs!) {
        const a = Math.max(mo.start, seg.start)
        const b = Math.min(mo.end, seg.end)
        if (b <= a) continue
        const drop = seg.slope * BigInt(a - seg.start)
        const w = seg.permanent > 0n ? seg.permanent : (seg.bias > drop ? seg.bias - drop : 0n)
        rec.assignedWeighted += w * BigInt(b - a)
        if (w > 0n) active = true
        const i1 = baseIdx
        const i2 = await atOrBefore(h.ch, h.vrm, b, h.hi!)
        for (const idx of [0, 1, 140, 141, 142, 143]) {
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
        const i1ts = i1 >= 0 ? globalTs(await h.ch.read(h.vrm, 'globalRewardPointHistory', [BigInt(i1)])) : null
        const i2ts = i2 >= 0 ? globalTs(await h.ch.read(h.vrm, 'globalRewardPointHistory', [BigInt(i2)])) : null
        const accS = i1 < 0 ? [0n, 0n] as BigPair : accPair(await h.ch.read(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(i1)]))
        const accELive = i2 >= h.hi!
        const accE = i2 < 0 ? [0n, 0n] as BigPair : accELive ? accPair(await h.ch.read(h.vrm, 'feeRewardPerVotingPower')) : accPair(await h.ch.read(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(i2)]))
        const supplyMid = big(await h.ch.read(h.vrm, 'supplyAt', [BigInt(Math.floor((a + b) / 2))]))
        const supplyA = big(await h.ch.read(h.vrm, 'supplyAt', [BigInt(a)]))
        const supplyB = big(await h.ch.read(h.vrm, 'supplyAt', [BigInt(b)]))
        emit({
          phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
          message: `supplyAt(a=${a})=${supplyA}`,
        })
        emit({
          phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
          message: `supplyAt(b=${b})=${supplyB}`,
        })
        emit({
          phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
          message: `seg ${a}-${b} w=${w} also18=${accS && accE ? (w * (accE[0] > accS[0] ? accE[0] - accS[0] : 0n)) / 10n ** 18n : 0n} i1=${i1} i2=${i2} accS=${accS ? 'ok' : 'null'} accE=${accE ? 'ok' : 'null'} accE=${accELive ? 'live' : 'hist'} supply=${supplyMid} i1ts=${i1ts} i2ts=${i2ts} divisor0=${divisor0} divisor1=${divisor1} dec0=${dec0} dec1=${dec1} fs0=${fs0} baseIdx=${baseIdx}`,
        })
        if (i2 > baseIdx) baseIdx = i2
        if (accS && accE) {
          const d0 = accE[0] > accS[0] ? accE[0] - accS[0] : 0n
          const d1 = accE[1] > accS[1] ? accE[1] - accS[1] : 0n
          addTo(collected, h.t0, (d0 * supplyMid) / divisor0)
          addTo(collected, h.t1, (d1 * supplyMid) / divisor1)
          addTo(share, h.t0, (w * d0) / divisor0)
          addTo(share, h.t1, (w * d1) / divisor1)
          if (!(d0 > 0n || d1 > 0n)) {
            emit({
              phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
              message: 'fees: no checkpoint movement',
            })
          }
        } else {
          emit({
            phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
            message: 'fees: accumulator read failed',
          })
        }
        for (let p = 1; p <= pCount; p++) {
          const prog = normProg(await h.ch.read(h.vrm, 'incentive', [BigInt(p)]))
          if (!prog) continue
          tokenChain.set(prog.token, h.ch.cfg.key)
          const pa = Math.max(a, prog.start), pb = Math.min(b, prog.end)
          if (pb <= pa) continue
          const secs = BigInt(pb - pa)
          if (supplyMid > 0n) addTo(incShare, prog.token, (prog.rate * w * secs) / supplyMid / PRECISION)
          addTo(incPool, prog.token, (prog.rate * secs) / PRECISION)
        }
      }

      if (active) {
        rec.pools.push({
          chain: h.ch.cfg.key, chainId: h.ch.chainId, gauge: h.gauge, pool: h.pool, symbol: h.sym,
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
    emit({
      phase: 'months', chain: h.ch.cfg.key, tokenId: h.tokenId, gauge: h.gauge, symbol: h.sym,
      message: `earnedFees raw=${JSON.stringify(efRaw, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))}`,
    })
    const ef = feePair(efRaw)
    if (ef) { addTo(nft.contractTotal, h.t0, ef[0]); addTo(nft.contractTotal, h.t1, ef[1]) }
    const pc2 = Number((await h.ch.read(h.vrm, 'incentiveCount')) ?? 0n)
    for (let p = 1; p <= pc2; p++) {
      const v = big(await h.ch.read(h.vrm, 'earnedIncentives', [BigInt(h.tokenId), BigInt(p), 1000000n]))
      if (v > 0n) {
        const prog = normProg(await h.ch.read(h.vrm, 'incentive', [BigInt(p)]))
        if (prog) { tokenChain.set(prog.token, h.ch.cfg.key); addTo(nft.contractTotal, prog.token, v) }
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
            chain: p.chain, chainId: p.chainId, gauge: p.gauge, pool: p.pool, symbol: p.symbol,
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
        if (!opts.replay.has(key)) throw new Error(`no replay for ${key}`)
        p = JSON.parse(opts.replay.get(key)!)
      } else {
        try {
          const r = await fetch(`https://coins.llama.fi/prices/current/${chainKey}:${token}`, { signal })
          if (r.ok) {
            const j = await r.json()
            const v = j?.coins?.[`${chainKey}:${token}`]?.price
            if (typeof v === 'number') p = v
            opts.record?.({ to: 'price', fn: `${chainKey}:${token}`, args: '', result: p })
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
        usdc: price == null ? null : human * price,
      })
    }
    return out.sort((a, b) => (b.usdc ?? -1) - (a.usdc ?? -1))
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
  for (const t of allTokens) {
    const ck = tokenChain.get(t) ?? 'base'
    const ch = chains.find((c) => c.cfg.key === ck) ?? base!
    const m = await tokenMeta(ch, t)
    await priceFor(t, m.symbol)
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
          chain: p.chain, chainId: p.chainId, gauge: p.gauge, pool: p.pool, symbol: p.symbol,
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

    const emptyRecon = recon.size === 0 && nft.contractTotal.size > 0 && !nft.claimed
    if (emptyRecon) suspect = true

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
      verified: contractTotal.length > 0 && !nft.claimed && !emptyRecon,
      suspect,
      contractTotalUnclaimed: contractTotal,
      yearTotals,
      months,
    })
  }

  emit({ phase: 'done', message: `unpriced: ${[...unpriced].join(', ') || 'none'}` })

  return {
    year,
    generatedAt: new Date().toISOString(),
    nfts: outNfts,
    yearTotalUsdc,
  }
}