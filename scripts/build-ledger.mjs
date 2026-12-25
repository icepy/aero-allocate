#!/usr/bin/env node
// scripts/build-ledger.mjs
// 用法：node --env-file=.env scripts/build-ledger.mjs 0x地址 --year=2026 [--chain=base] [--tokenIds=1,2] [--gauge=0x..] [--limit=N] [--quiet-probe] [--probe-only]
// DEBUG_RPC=1 打开单条调用失败日志

import fs from 'node:fs/promises'
import path from 'node:path'
import { encodeFunctionData, decodeFunctionResult, formatUnits, parseAbi } from 'viem'

const VOTING_ESCROW = '0xBF7977E1521e9a3032bf7243Ee4712f311f13915'
const ZERO_GAUGE = '0x0000000000000000000000000000000000000000'
const FEE_PRECISION = 10n ** 24n
const PRECISION = 10n ** 18n
const LAUNCH_TS = Math.floor(Date.UTC(2026, 9, 21) / 1000)
const BATCH_SIZE = 25
const CONCURRENCY = 3
const DEBUG = !!process.env.DEBUG_RPC
const FAR = Number.MAX_SAFE_INTEGER

const KEY = process.env.ALCHEMY_KEY
if (!KEY) { console.error('缺少 ALCHEMY_KEY'); process.exit(1) }

const NETWORKS = [
  { key: 'base',      platform: 'base',                rpc: `https://base-mainnet.g.alchemy.com/v2/${KEY}`,      registry: '0x7b2A2c12dC5Ea2a31455952a05031C3E4BB28F3E' },
  { key: 'op',        platform: 'optimistic-ethereum', rpc: `https://opt-mainnet.g.alchemy.com/v2/${KEY}`,       registry: '0xb6F9705A631CC1C0E8570FFde48882C95E2Df408' },
  { key: 'arb',       platform: 'arbitrum-one',        rpc: `https://arb-mainnet.g.alchemy.com/v2/${KEY}`,       registry: '0x9E635b2c689fC52201DF7eF1C9FA607c2F58f666' },
  { key: 'eth',       platform: 'ethereum',            rpc: `https://eth-mainnet.g.alchemy.com/v2/${KEY}`,       registry: '0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239' },
  { key: 'ink',       platform: 'ink',                 rpc: `https://ink-mainnet.g.alchemy.com/v2/${KEY}`,       registry: '0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239' },
  { key: 'robinhood', platform: 'robinhood',           rpc: `https://robinhood-mainnet.g.alchemy.com/v2/${KEY}`, registry: '0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239' },
  { key: 'arc',       platform: 'arc',                 rpc: `https://arc-mainnet.g.alchemy.com/v2/${KEY}`,       registry: '0xCe44907DC45D3BFa3f5f6035B0e6E8B22D780A42' },
  { key: 'elysium',   platform: 'elysium',             rpc: `https://elysium-mainnet.g.alchemy.com/v2/${KEY}`,   registry: '0xdd1705e23762F4D6e44D8C31BD8Ea80c54612239' },
]

const STABLES = new Set(['0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca'])
const STABLE_SYMBOLS = new Set(['USDC', 'USDbC', 'msUSD', 'USDT', 'DAI', 'USDS', 'crvUSD'])

const abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function tokenOfOwnerByIndex(address,uint256) view returns (uint256)',
  'function ownerOf(uint256) view returns (address)',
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
  'function feeRewardPerVotingPowerAt(uint256) view returns (uint256,uint256,uint256,uint256)',
  'function incentiveCount() view returns (uint256)',
  'function incentive(uint256) view returns (address token, uint256 amount, uint256 rate, uint48 start, uint48 end, address creator)',
  'function earnedFees(uint256,uint256) view returns (uint256,uint256)',
  'function earnedIncentives(uint256,uint256,uint256) view returns (uint256)',
  'function feeClaimState(uint256) view returns (uint64,uint64)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
])

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const pick = (p, i, name) => (p == null ? null : Array.isArray(p) ? p[i] : p[name])
const big = (v, d = 0n) => { try { return v == null ? d : BigInt(v) } catch { return d } }
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null }

function normPoint(p) {
  if (p == null) return null
  const ts = num(pick(p, 2, 'ts'))
  if (ts == null) { if (DEBUG) console.log('  [warn] 检查点解码失败'); return null }
  return { ts, bias: big(pick(p, 0, 'bias')), slope: big(pick(p, 1, 'slope')), permanent: big(pick(p, 3, 'permanent')) }
}
const globalTs = (p) => num(pick(p, 2, 'ts'))
const accPair = (p) => (p == null ? null : [big(pick(p, 0)), big(pick(p, 1))])
const feePair = (p) => (p == null ? null : [big(pick(p, 0)), big(pick(p, 1))])
function normProg(p) {
  if (p == null) return null
  const token = pick(p, 0, 'token')
  if (!token) return null
  return { token, rate: big(pick(p, 2, 'rate')), start: num(pick(p, 3, 'start')) ?? 0, end: num(pick(p, 4, 'end')) ?? 0 }
}

const argv = process.argv.slice(2)
const address = argv.find((a) => /^0x[0-9a-fA-F]{40}$/.test(a))
if (!address) { console.error('缺少地址'); process.exit(1) }
const opt = (name, dflt = null) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.split('=')[1] : dflt
}
const year = Number(opt('year'))
if (!year) { console.error('缺少 --year=YYYY'); process.exit(1) }
const extraIds = (opt('tokenIds') || '').split(',').filter(Boolean).map((s) => BigInt(s))
const chainFilter = opt('chain') ? new Set(opt('chain').split(',')) : null
const gaugeFilter = (opt('gauge') || '').toLowerCase()
const limit = Number(opt('limit') || 0)
const traceId = opt('trace')
const monthFilter = opt('month')
const liveOnly = argv.includes('--live-only')
const quiet = argv.includes('--quiet-probe')
const probeOnly = argv.includes('--probe-only')

const INDEX_PATH = path.join('public', 'data', 'ledger-index.json')

async function readIndex() {
  try {
    const raw = await fs.readFile(INDEX_PATH, 'utf8')
    const data = JSON.parse(raw)
    return Array.isArray(data?.years) ? data.years : []
  } catch {
    return []
  }
}

async function updateIndex(targetYear, patch) {
  const years = await readIndex()
  const next = years.filter((e) => Number(e?.year) !== targetYear)
  next.push({ year: targetYear, ...patch })
  next.sort((a, b) => Number(b.year) - Number(a.year))
  await fs.mkdir(path.dirname(INDEX_PATH), { recursive: true })
  const tmp = `${INDEX_PATH}.tmp`
  await fs.writeFile(tmp, JSON.stringify({ years: next }, null, 2))
  await fs.rename(tmp, INDEX_PATH)
}

if (!probeOnly && !traceId) {
  await updateIndex(year, { status: 'syncing', startedAt: new Date().toISOString() })
}

const tokenChain = new Map()
const bucket = () => new Map()
const mapToArr = (m) => [...m].map(([k, v]) => [k, v.toString()])
const arrToMap = (a) => new Map((a ?? []).map(([k, v]) => [k, BigInt(v)]))
function addTo(map, token, amount) {
  if (!token || amount <= 0n) return
  map.set(token, (map.get(token) ?? 0n) + amount)
}

class Chain {
  constructor(cfg) {
    this.cfg = cfg
    this.pending = []
    this.inflight = 0
    this.id = 1
    this.calls = 0
    this.timer = null
    this.block = null
    this.cache = new Map()
  }

  async init() {
    const chainId = await this.raw('eth_chainId', [])
    this.chainId = Number(chainId)
    const code = await this.raw('eth_getCode', [this.cfg.registry, 'latest'])
    if (!code || code === '0x') throw new Error('registry 无代码')
    this.block = await this.raw('eth_blockNumber', [])
    console.log(`[${this.cfg.key}] 初始化 OK chainId=${this.chainId} block=${this.block}`)
  }

  async raw(method, params) {
    for (let i = 0; i < 5; i++) {
      const r = await fetch(this.cfg.rpc, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: this.id++, method, params }),
      })
      if (r.ok) {
        const j = await r.json()
        if (j.error) throw new Error(`${method}: ${j.error.message}`)
        return j.result
      }
      if (r.status === 429 || r.status >= 500) { console.log(`[${this.cfg.key}] ${method} HTTP ${r.status}，退避`); await sleep(800 * 2 ** i); continue }
      throw new Error(`${method}: HTTP ${r.status}`)
    }
    throw new Error(`${method}: 重试耗尽`)
  }

  call(to, functionName, args = []) {
    const data = encodeFunctionData({ abi, functionName, args })
    return new Promise((resolve, reject) => {
      this.pending.push({ to, data, functionName, resolve, reject })
      if (this.pending.length >= BATCH_SIZE) this.flush()
      else if (!this.timer) this.timer = setTimeout(() => this.flush(), 5)
    })
  }

  async flush() {
    clearTimeout(this.timer); this.timer = null
    if (this.inflight >= CONCURRENCY || !this.pending.length) {
      if (this.pending.length) this.timer = setTimeout(() => this.flush(), 20)
      return
    }
    const batch = this.pending.splice(0, BATCH_SIZE)
    this.inflight++
    this.calls += batch.length
    if (this.calls % 200 < batch.length) console.log(`[${this.cfg.key}] 已发 ${this.calls} 次调用`)
    const payload = batch.map((it, i) => ({ jsonrpc: '2.0', id: i, method: 'eth_call', params: [{ to: it.to, data: it.data }, this.block] }))
    try {
      const r = await fetch(this.cfg.rpc, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
      })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const arr = await r.json()
      const byId = new Map((Array.isArray(arr) ? arr : [arr]).map((x) => [x.id, x]))
      for (let i = 0; i < batch.length; i++) {
        const it = batch[i], res = byId.get(i)
        if (!res) { it.reject(new Error('无响应')); continue }
        if (res.error) { it.reject(new Error(res.error.message)); continue }
        try { it.resolve(decodeFunctionResult({ abi, functionName: it.functionName, data: res.result })) } catch (e) { it.reject(e) }
      }
    } catch (e) {
      for (const it of batch) it.reject(e)
    } finally {
      this.inflight--
      if (this.pending.length) this.flush()
    }
  }

  async read(to, functionName, args = []) {
    const key = `${to}:${functionName}:${args.join(',')}`
    if (this.cache.has(key)) return this.cache.get(key)
    const p = this.call(to, functionName, args).catch((e) => {
      if (DEBUG) console.log(`  [rpc] ${functionName}@${to} 失败：${e.message}`)
      return null
    })
    this.cache.set(key, p)
    return p
  }
}

async function binSearch(ch, vrm, targetTs, hi) {
  let lo = 0, h = hi
  while (lo < h) {
    const mid = lo + Math.floor((h - lo) / 2)
    const p = await ch.read(vrm, 'globalRewardPointHistory', [BigInt(mid)])
    if ((globalTs(p) ?? 0) >= targetTs) h = mid
    else lo = mid + 1
  }
  return lo
}

function weightAt(points, t) {
  let lo = 0, hi = points.length - 1, idx = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].ts <= t) { idx = mid; lo = mid + 1 } else hi = mid - 1
  }
  if (idx < 0) return 0n
  const p = points[idx]
  if (p.permanent > 0n) return p.permanent
  if (p.slope === 0n) return p.bias
  const dec = p.slope * BigInt(t - p.ts)
  return p.bias > dec ? p.bias - dec : 0n
}

const metaCache = new Map()
async function tokenMeta(ch, token) {
  if (!token) return { symbol: '?', decimals: 18 }
  const key = `${ch.cfg.key}:${token}`
  if (metaCache.has(key)) return metaCache.get(key)
  const p = (async () => {
    const [sym, dec] = await Promise.all([ch.read(token, 'symbol'), ch.read(token, 'decimals')])
    return { symbol: sym ?? '?', decimals: Number(dec ?? 18) }
  })()
  metaCache.set(key, p)
  return p
}

async function pairLabel(ch, t0, t1) {
  const a = await tokenMeta(ch, t0)
  const b = await tokenMeta(ch, t1)
  return `${a.symbol}/${b.symbol}`
}

// ---------- 启动 ----------
const chains = []
for (const cfg of NETWORKS) {
  if (chainFilter && !chainFilter.has(cfg.key)) continue
  const ch = new Chain(cfg)
  try { await ch.init(); chains.push(ch) } catch (e) { console.log(`[${cfg.key}] 跳过：${e.message}`) }
}
if (!chains.length) { console.error('没有可用链'); process.exit(1) }
let base = chains.find((c) => c.cfg.key === 'base')
if (!base) {
  const cfg = NETWORKS.find((n) => n.key === 'base')
  base = new Chain(cfg)
  try { await base.init() } catch (e) { console.error(`base 初始化失败：${e.message}`); process.exit(1) }
  console.log('[base] 仅用于读 VotingEscrow，不参与扫描')
}

console.log('--- 枚举 NFT ---')
const ids = new Set()
const bal = await base.read(VOTING_ESCROW, 'balanceOf', [address])
const n = Number(bal ?? 0n)
console.log(`余额 NFT 数 ${n}`)
for (let i = 0; i < n; i++) {
  const id = await base.read(VOTING_ESCROW, 'tokenOfOwnerByIndex', [address, BigInt(i)])
  if (id != null) { ids.add(id.toString()); console.log(`  #${id}`) }
}
for (const id of extraIds) { const s = id.toString(); if (!ids.has(s)) { ids.add(s); console.log(`  #${s} (手动)`) } }
if (!ids.size) { console.error('没有 sAERO'); process.exit(1) }

const heldMap = new Map()
for (const idStr of ids) {
  const owner = await base.read(VOTING_ESCROW, 'ownerOf', [BigInt(idStr)])
  const held = (owner || '').toLowerCase() === address.toLowerCase()
  heldMap.set(idStr, held)
  if (!held) console.log(`  #${idStr} 已不在该地址`)
}

// ---------- 扫描 ----------
console.log('--- 扫描（找投过的池子，不出金额）---')
const hits = []
let unresolved = 0
if (traceId && gaugeFilter) {
  const ch = base
  const gauge = gaugeFilter
  const vrm = await ch.read(ch.cfg.registry, 'gaugeToRewards', [gauge])
  if (!vrm || vrm === ZERO_GAUGE) { console.error('gaugeToRewards 失败'); process.exit(1) }
  const idStr = traceId
  const idx = await ch.read(vrm, 'userRewardCheckpointIndex', [BigInt(idStr)])
  const last = normPoint(await ch.read(vrm, 'userRewardPointHistory', [BigInt(idStr), idx]))
  const t0 = await ch.read(vrm, 'token0')
  const t1 = await ch.read(vrm, 'token1')
  const target = await ch.read(ch.cfg.registry, 'gaugeToTarget', [gauge])
  const pool = target && target !== ZERO_GAUGE ? target : gauge
  const sym = await pairLabel(ch, t0, t1)
  hits.push({ ch, tokenId: idStr, gauge, vrm, pool, t0, t1, sym, idx, last })
  console.log(`[trace] #${idStr} gauge ${gauge} pool ${sym} idx ${idx}`)
} else {
for (const ch of chains) {
  const factories = (await ch.read(ch.cfg.registry, 'gaugeFactories')) ?? []
  console.log(`[${ch.cfg.key}] factory ${factories.length} 个`)
  const gauges = new Set()
  for (const f of factories) {
    const list = (await ch.read(ch.cfg.registry, 'factoryToGauges', [f])) ?? []
    for (const g of list) gauges.add(g)
  }
  console.log(`[${ch.cfg.key}] 候选 gauge ${gauges.size}`)
  let seen = 0, found = 0
  for (const gauge of gauges) {
    seen++
    const vrm = await ch.read(ch.cfg.registry, 'gaugeToRewards', [gauge])
    if (!vrm || vrm === ZERO_GAUGE) continue
    for (const idStr of ids) {
      const idx = await ch.read(vrm, 'userRewardCheckpointIndex', [BigInt(idStr)])
      if (!idx || idx === 0n) continue
      const last = normPoint(await ch.read(vrm, 'userRewardPointHistory', [BigInt(idStr), idx]))
      const t0 = await ch.read(vrm, 'token0')
      const t1 = await ch.read(vrm, 'token1')
      const target = await ch.read(ch.cfg.registry, 'gaugeToTarget', [gauge])
      const pool = target && target !== ZERO_GAUGE ? target : gauge
      const sym = await pairLabel(ch, t0, t1)
      if (sym === '?/?') unresolved++
      hits.push({ ch, tokenId: idStr, gauge, vrm, pool, t0, t1, sym, idx, last })
      found++
      const ts = last ? new Date(last.ts * 1000).toISOString().slice(0, 10) : '?'
      if (!quiet) console.log(`[${ch.cfg.key}] #${idStr} gauge ${gauge} pool ${sym} 末次 ${ts} 权重 ${formatUnits(last?.permanent ?? 0n, 18)} idx ${idx}`)
    }
    if (seen % 25 === 0) console.log(`[${ch.cfg.key}] 已扫 ${seen}/${gauges.size}，命中 ${found}`)
  }
  console.log(`[${ch.cfg.key}] 扫描完成，命中 ${found}`)
}
}
console.log(`扫描总计命中 ${hits.length}，标签解析失败 ${unresolved}`)
if (probeOnly) process.exit(0)
if (gaugeFilter) {
  for (let i = hits.length - 1; i >= 0; i--) if (hits[i].gauge.toLowerCase() !== gaugeFilter) hits.splice(i, 1)
  console.log(`--gauge 生效，剩 ${hits.length} 个命中`)
}
if (limit) { hits.splice(limit); console.log(`--limit 生效，只跑前 ${hits.length} 个`) }
if (liveOnly) {
  for (let i = hits.length - 1; i >= 0; i--) if (!(hits[i].last?.permanent > 0n)) hits.splice(i, 1)
  console.log(`--live-only 生效，剩 ${hits.length} 个命中`)
}
if (traceId) {
  for (let i = hits.length - 1; i >= 0; i--) if (hits[i].tokenId !== traceId) hits.splice(i, 1)
  console.log(`--trace 生效，剩 ${hits.length} 个命中`)
}
if (!hits.length) { console.error('没有命中'); process.exit(1) }

// ---------- 时间线 + 活跃段 ----------
console.log('--- 读取检查点时间线并切段 ---')
for (const h of hits) {
  const points = []
  for (let i = 1; i <= Number(h.idx); i++) {
    const p = normPoint(await h.ch.read(h.vrm, 'userRewardPointHistory', [BigInt(h.tokenId), BigInt(i)]))
    if (p) points.push(p)
  }
  h.points = points
  h.hi = Number((await h.ch.read(h.vrm, 'globalCheckpointIndex')) ?? 0n)
  const segs = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    const end = i + 1 < points.length ? points[i + 1].ts : FAR
    if (end > p.ts) segs.push({ start: p.ts, end, bias: p.bias, slope: p.slope, permanent: p.permanent })
  }
  h.segs = segs
  console.log(`#${h.tokenId} ${h.gauge} 检查点 ${points.length} 活跃段 ${segs.length} hi=${h.hi}`)
}

// ---------- 月份与预置 ----------
const monthStarts = []
for (let m = 0; m < 12; m++) {
  monthStarts.push({
    label: `${year}-${String(m + 1).padStart(2, '0')}`,
    start: Math.floor(Date.UTC(year, m, 1) / 1000),
    end: Math.floor(Date.UTC(year, m + 1, 1) / 1000),
  })
}
const onlyMonth = opt('month')
if (onlyMonth) {
  for (let i = monthStarts.length - 1; i >= 0; i--) if (monthStarts[i].label !== onlyMonth) monthStarts.splice(i, 1)
  console.log(`--month 生效，只跑 ${onlyMonth}`)
}

const nftMap = new Map()
for (const idStr of ids) {
  const nft = { tokenId: idStr, held: heldMap.get(idStr) ?? false, claimed: false, months: new Map(), contractTotal: bucket(), totalPower: new Map() }
  for (const mo of monthStarts) {
    nft.months.set(mo.label, { coarse: mo.end <= LAUNCH_TS, totalPower: 0n, assignedWeighted: 0n, pools: [], totals: new Map() })
  }
  nftMap.set(idStr, nft)
}

console.log('--- 读取各 NFT 总持仓（月末近似）---')
for (const nft of nftMap.values()) {
  for (const mo of monthStarts) {
    nft.totalPower.set(mo.label, mo.end <= LAUNCH_TS ? 0n : big(await base.read(VOTING_ESCROW, 'balanceOfNFTAt', [BigInt(nft.tokenId), BigInt(mo.end - 1)])))
  }
  console.log(`#${nft.tokenId} 总持仓 ${formatUnits([...nft.totalPower.values()].at(-1) ?? 0n, 18)}`)
}

// ---------- 按月 ----------
console.log('--- 按月统计（这里出金额）---')
for (const [hi_i, h] of hits.entries()) {
  const nft = nftMap.get(h.tokenId)
  console.log(`[${hi_i + 1}/${hits.length}] #${h.tokenId} ${h.ch.cfg.key} ${h.sym} 开始`)
  tokenChain.set(h.t0, h.ch.cfg.key); tokenChain.set(h.t1, h.ch.cfg.key)

  for (const mo of monthStarts) {
    if (mo.end <= LAUNCH_TS) continue
    if (traceId && monthFilter && mo.label !== monthFilter) continue
    const rec = nft.months.get(mo.label)

    const collected = bucket(), share = bucket(), incPool = bucket(), incShare = bucket()
    let d0sum = 0n, d1sum = 0n
    const pCount = Number((await h.ch.read(h.vrm, 'incentiveCount')) ?? 0n)

    const gStart = await binSearch(h.ch, h.vrm, mo.start, h.hi)
    const gEnd = await binSearch(h.ch, h.vrm, mo.end, h.hi)
    if (gEnd - gStart < 3) rec.coarse = true

    for (const seg of h.segs) {
      const a = Math.max(mo.start, seg.start)
      const b = Math.min(mo.end, seg.end)
      if (b <= a) continue
      const drop = seg.slope * BigInt(a - seg.start)
      const w = seg.permanent > 0n ? seg.permanent : (seg.bias > drop ? seg.bias - drop : 0n)
      rec.assignedWeighted += w * BigInt(b - a)
      const i1 = await binSearch(h.ch, h.vrm, a, h.hi)
      const i2 = await binSearch(h.ch, h.vrm, b, h.hi)
      if (i2 <= i1) continue
      const accS = accPair(await h.ch.read(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(i1)]))
      const accE = accPair(await h.ch.read(h.vrm, 'feeRewardPerVotingPowerAt', [BigInt(i2)]))
      if (!accS || !accE) continue
      const d0 = accE[0] > accS[0] ? accE[0] - accS[0] : 0n
      const d1 = accE[1] > accS[1] ? accE[1] - accS[1] : 0n
      d0sum += d0; d1sum += d1
      const supplyMid = big(await h.ch.read(h.vrm, 'supplyAt', [BigInt(Math.floor((a + b) / 2))]))
      const fee0 = (w * d0) / FEE_PRECISION
      const fee1 = (w * d1) / FEE_PRECISION
      if (traceId) {
        console.log(`seg a=${a} b=${b} i1=${i1} i2=${i2} w=${w} supply=${supplyMid} dAcc0=${d0} dAcc1=${d1} fee0=${fee0} fee1=${fee1}`)
        const m0 = await tokenMeta(h.ch, h.t0)
        const m1 = await tokenMeta(h.ch, h.t1)
        console.log(`    段金额 ${m0.symbol}=${formatUnits(fee0, m0.decimals)} ${m1.symbol}=${formatUnits(fee1, m1.decimals)}`)
      }
      addTo(collected, h.t0, (d0 * supplyMid) / FEE_PRECISION)
      addTo(collected, h.t1, (d1 * supplyMid) / FEE_PRECISION)
      addTo(share, h.t0, (w * d0) / FEE_PRECISION)
      addTo(share, h.t1, (w * d1) / FEE_PRECISION)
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

    if (!traceId) {
      console.log(`  ${mo.label} dAcc=${d0sum}/${d1sum} 手续费币种=${share.size} 激励币种=${incShare.size} 段=${h.segs.length}${rec.coarse ? ' [coarse]' : ''}`)
      for (const [tag, m] of [['手续费', share], ['激励', incShare]]) {
        if (!m.size) continue
        const parts = []
        for (const [t, v] of m) parts.push(`${t.slice(0, 6)}…=${formatUnits(v, 18)}`)
        console.log(`    你分到${tag} ${parts.join(' ')}`)
      }
    }

    if (share.size || incShare.size) {
      rec.pools.push({ chain: h.ch.cfg.key, chainId: h.ch.chainId, gauge: h.gauge, pool: h.pool, symbol: h.sym, collected, share, incPool, incShare })
      for (const [t, v] of share) addTo(rec.totals, t, v)
      for (const [t, v] of incShare) addTo(rec.totals, t, v)
    }
  }

  const fs2 = await h.ch.read(h.vrm, 'feeClaimState', [BigInt(h.tokenId)])
  if (fs2 && Number(fs2[0]) > 0) nft.claimed = true
  const ef = feePair(await h.ch.read(h.vrm, 'earnedFees', [BigInt(h.tokenId), 1000000n]))
  if (ef) { addTo(nft.contractTotal, h.t0, ef[0]); addTo(nft.contractTotal, h.t1, ef[1]) }
  const pc2 = Number((await h.ch.read(h.vrm, 'incentiveCount')) ?? 0n)
  for (let p = 1; p <= pc2; p++) {
    const v = big(await h.ch.read(h.vrm, 'earnedIncentives', [BigInt(h.tokenId), BigInt(p), 1000000n]))
    if (v > 0n) {
      const prog = normProg(await h.ch.read(h.vrm, 'incentive', [BigInt(p)]))
      if (prog) { tokenChain.set(prog.token, h.ch.cfg.key); addTo(nft.contractTotal, prog.token, v) }
    }
  }
  console.log(`  #${h.tokenId} ${h.gauge} 完成，已领取=${nft.claimed} 未领取兜底 ${nft.contractTotal.size} 个币种`)
  if (traceId) process.exit(0)
  const nextHit = hits[hi_i + 1]
  if (!nextHit || nextHit.ch.cfg.key !== h.ch.cfg.key) {
    const chainKey = h.ch.cfg.key
    const partialPath = path.join('public', 'data', `partial-${address.toLowerCase()}-${year}-${chainKey}.json`)
    const partial = { chain: chainKey, address, year, nfts: [] }
    for (const n of nftMap.values()) {
      const months = []
      for (const [label, rec] of n.months) {
        const pools = rec.pools.filter((p) => p.chain === chainKey).map((p) => ({
          chain: p.chain, chainId: p.chainId, gauge: p.gauge, pool: p.pool, symbol: p.symbol,
          collected: mapToArr(p.collected),
          share: mapToArr(p.share),
          incPool: mapToArr(p.incPool),
          incShare: mapToArr(p.incShare),
        }))
        if (pools.length) months.push({ label, pools })
      }
      const ct = new Map([...n.contractTotal].filter(([t]) => (tokenChain.get(t) ?? chainKey) === chainKey))
      partial.nfts.push({ tokenId: n.tokenId, claimed: n.claimed, contractTotal: mapToArr(ct), months })
    }
    await fs.mkdir(path.dirname(partialPath), { recursive: true })
    await fs.writeFile(partialPath, JSON.stringify(partial, null, 2))
    console.log(`[${chainKey}] 已写入 partial ${partialPath}`)
  }
}

// ---------- 合并 partial ----------
const partialDir = path.join('public', 'data')
const partialPrefix = `partial-${address.toLowerCase()}-${year}-`
let partialFiles = []
try {
  partialFiles = (await fs.readdir(partialDir)).filter((f) => f.startsWith(partialPrefix) && f.endsWith('.json'))
} catch {}
if (partialFiles.length) {
  for (const nft of nftMap.values()) {
    nft.contractTotal = bucket()
    for (const rec of nft.months.values()) {
      rec.pools = []
      rec.totals = bucket()
    }
  }
  for (const file of partialFiles) {
    const data = JSON.parse(await fs.readFile(path.join(partialDir, file), 'utf8'))
    for (const n of data.nfts ?? []) {
      const nft = nftMap.get(n.tokenId)
      if (!nft) continue
      if (n.claimed) nft.claimed = true
      for (const [t, v] of arrToMap(n.contractTotal)) addTo(nft.contractTotal, t, v)
      for (const m of n.months ?? []) {
        const rec = nft.months.get(m.label)
        if (!rec) continue
        for (const p of m.pools ?? []) {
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
  console.log(`已合并 ${partialFiles.length} 个 partial 文件`)
}

// ---------- 价格 ----------
const priceMap = new Map()
async function priceFor(token, symbol) {
  if (priceMap.has(token)) return priceMap.get(token)
  const chainKey = tokenChain.get(token) ?? 'base'
  let p = null
  if (STABLES.has(token.toLowerCase()) || STABLE_SYMBOLS.has(symbol)) p = 1
  else {
    try {
      const r = await fetch(`https://coins.llama.fi/prices/current/${chainKey}:${token}`)
      if (r.ok) {
        const j = await r.json()
        const v = j?.coins?.[`${chainKey}:${token}`]?.price
        if (typeof v === 'number') p = v
      }
    } catch {}
  }
  priceMap.set(token, p)
  return p
}

const unpriced = new Set()
async function render(map) {
  const out = []
  for (const [token, amount] of map) {
    const chainKey = tokenChain.get(token) ?? 'base'
    const ch = chains.find((c) => c.cfg.key === chainKey) ?? base
    const m = await tokenMeta(ch, token)
    const price = await priceFor(token, m.symbol)
    if (price == null) unpriced.add(`${chainKey}:${m.symbol}`)
    const human = Number(formatUnits(amount, m.decimals))
    out.push({ chain: chainKey, token, symbol: m.symbol, amount: formatUnits(amount, m.decimals), usdc: price == null ? null : human * price })
  }
  return out.sort((a, b) => (b.usdc ?? -1) - (a.usdc ?? -1))
}

// ---------- 预取价格 ----------
const allTokens = new Set()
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
console.log(`--- 取价（共 ${allTokens.size} 个币种）---`)
for (const t of allTokens) {
  const ck = tokenChain.get(t) ?? 'base'
  const ch = chains.find((c) => c.cfg.key === ck) ?? base
  const m = await tokenMeta(ch, t)
  const p = await priceFor(t, m.symbol)
  console.log(`  ${ck}:${m.symbol} = ${p == null ? 'unpriced' : p}`)
}

// ---------- 输出 ----------
console.log('--- 汇总 ---')
const outNfts = []
let yearTotalUsdc = 0
for (const nft of nftMap.values()) {
  const months = {}
  let suspect = false
  const recon = bucket()
  for (const [mi, [label, rec]] of [...nft.months.entries()].sort().entries()) {
    const pools = []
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
    const total = nft.totalPower.get(label) ?? 0n
    const mStart = monthStarts[mi].start
    const mEnd = monthStarts[mi].end
    const secs = BigInt(mEnd - mStart)
    const avgAssigned = secs > 0n ? rec.assignedWeighted / secs : 0n
    const idle = total > avgAssigned ? total - avgAssigned : 0n
    months[label] = { coarse: rec.coarse, idlePower: idle.toString(), assignedAvg: avgAssigned.toString(), pools, totals: t, totalUsdc }
    console.log(`#${nft.tokenId} ${label} 池 ${pools.length} 闲置 ${formatUnits(idle, 18)} 合计 $${totalUsdc.toFixed(2)}${rec.coarse ? ' [coarse]' : ''}`)
  }
  const yearTotals = await render(recon)
  if (nft.claimed) {
    console.log(`  [skip] #${nft.tokenId} 已领取过，逐月合计与未领取不可比`)
  }
  for (const [token, amount] of recon) {
    const ct = nft.contractTotal.get(token)
    if (!ct || ct <= 0n) continue
    const ratio = Number(amount) / Number(ct)
    const ck = tokenChain.get(token) ?? 'base'
    const ch = chains.find((c) => c.cfg.key === ck) ?? base
    const sym = (await tokenMeta(ch, token)).symbol
    const ok = ratio >= 0.9 && ratio <= 1.1
    const tag = nft.claimed ? 'info' : (ok ? 'OK' : 'SUSPECT')
    console.log(`  [${tag}] #${nft.tokenId} ${sym} ours=${amount} unclaimed=${ct} ratio=${ratio.toFixed(3)}`)
    if (!nft.claimed && !ok) suspect = true
  }
  const contractTotal = []
  for (const [token, amount] of nft.contractTotal) {
    const ck = tokenChain.get(token) ?? 'base'
    const ch = chains.find((c) => c.cfg.key === ck) ?? base
    const m = await tokenMeta(ch, token)
    contractTotal.push({ token, symbol: m.symbol, amount: formatUnits(amount, m.decimals) })
  }
  outNfts.push({ tokenId: nft.tokenId, held: nft.held, claimed: nft.claimed, verified: contractTotal.length > 0 && !nft.claimed, suspect, contractTotalUnclaimed: contractTotal, yearTotals, months })
}

const outPath = path.join('public', 'data', `ledger-${address.toLowerCase()}-${year}-all.json`)
await fs.mkdir(path.dirname(outPath), { recursive: true })
await fs.writeFile(outPath, JSON.stringify({ address, year, generatedAt: new Date().toISOString(), nfts: outNfts, yearTotalUsdc }, null, 2))
for (const file of partialFiles) {
  try { await fs.unlink(path.join(partialDir, file)) } catch {}
}
await updateIndex(year, {
  status: 'ready',
  generatedAt: new Date().toISOString(),
  totalUsdc: yearTotalUsdc,
  nfts: outNfts.length,
})

console.log('---')
console.log(`命中 gauge：${hits.length}`)
console.log(`verified：${outNfts.filter((n) => n.verified).map((n) => n.tokenId).join(', ') || '无'}`)
console.log(`已领取（跳过比对）：${outNfts.filter((n) => n.claimed).map((n) => n.tokenId).join(', ') || '无'}`)
console.log(`coarse 月：${outNfts.flatMap((n) => Object.entries(n.months).filter(([, m]) => m.coarse).map(([k]) => `${n.tokenId}/${k}`)).join(', ') || '无'}`)
console.log(`suspect：${outNfts.filter((n) => n.suspect).map((n) => n.tokenId).join(', ') || '无'}`)
console.log(`unpriced：${[...unpriced].join(', ') || '无'}`)
console.log(`完成，写入 ${outPath}`)
process.exit(0)