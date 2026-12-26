// scripts/verify-math.mts
// Read-only verification of gauge weights and supply from the latest scripts/data/ledger-*.json
// Usage: npx tsx --env-file=.env scripts/verify-math.mts

import fs from 'node:fs/promises'
import path from 'node:path'
import { encodeFunctionData, decodeFunctionResult, parseAbi } from 'viem'
import type { LedgerFile, PoolOut } from '../lib/ledger/engine'

const REGISTRY = '0x7b2A2c12dC5Ea2a31455952a05031C3E4BB28F3E'
const MONTH = '2026-12'
const BATCH_SIZE = 25
const CONCURRENCY = 3

const RPC = process.env.RPC_BASE || (process.env.ALCHEMY_KEY ? `https://base-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_KEY}` : null)
if (!RPC) { console.error('缺少 RPC_BASE'); process.exit(1) }

const abi = parseAbi([
  'function gaugeToRewards(address) view returns (address)',
  'function userRewardCheckpointIndex(uint256) view returns (uint256)',
  'function userRewardPointHistory(uint256,uint256) view returns (int128 bias, int128 slope, uint48 ts, uint128 permanent)',
  'function balanceOfNFTAt(uint256,uint256) view returns (uint256)',
  'function supplyAt(uint256) view returns (uint256)',
])

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const pick = (p: any, i: number, name: string) => (p == null ? null : Array.isArray(p) ? p[i] : p[name])
const big = (v: any, d = 0n): bigint => { try { return v == null ? d : BigInt(v) } catch { return d } }

interface PendingCall {
  to: string
  data: `0x${string}`
  functionName: string
  resolve: (v: any) => void
  reject: (e: any) => void
}

class Chain {
  rpc: string
  pending: PendingCall[] = []
  inflight = 0
  id = 1
  timer: ReturnType<typeof setTimeout> | null = null
  block: string | null = null
  cache = new Map<string, Promise<any>>()

  constructor(rpc: string) {
    this.rpc = rpc
  }

  async init() {
    this.block = await this.raw('eth_blockNumber', [])
    console.log(`[base] 初始化 OK block=${this.block}`)
  }

  async raw(method: string, params: any[]): Promise<any> {
    for (let i = 0; i < 5; i++) {
      const r = await fetch(this.rpc, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: this.id++, method, params }),
      })
      if (r.ok) {
        const j = await r.json()
        if (j.error) throw new Error(`${method}: ${j.error.message}`)
        return j.result
      }
      if (r.status === 429 || r.status >= 500) { await sleep(800 * 2 ** i); continue }
      throw new Error(`${method}: HTTP ${r.status}`)
    }
    throw new Error(`${method}: 重试耗尽`)
  }

  call(to: string, functionName: string, args: any[] = []): Promise<any> {
    const data = encodeFunctionData({ abi, functionName, args } as any)
    return new Promise((resolve, reject) => {
      this.pending.push({ to, data, functionName, resolve, reject })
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
    const payload = batch.map((it, i) => ({ jsonrpc: '2.0', id: i, method: 'eth_call', params: [{ to: it.to, data: it.data }, this.block] }))
    try {
      const r = await fetch(this.rpc, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
      })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const arr = await r.json()
      const byId = new Map<number, any>((Array.isArray(arr) ? arr : [arr]).map((x: any) => [x.id, x]))
      for (let i = 0; i < batch.length; i++) {
        const it = batch[i]!, res = byId.get(i)
        if (!res) { it.reject(new Error('无响应')); continue }
        if (res.error) { it.reject(new Error(res.error.message)); continue }
        try { it.resolve(decodeFunctionResult({ abi, functionName: it.functionName, data: res.result } as any)) } catch (e) { it.reject(e) }
      }
    } catch (e) {
      for (const it of batch) it.reject(e)
    } finally {
      this.inflight--
      if (this.pending.length) void this.flush()
    }
  }

  async read(to: string, functionName: string, args: any[] = []): Promise<any> {
    const key = `${to}:${functionName}:${args.join(',')}`
    const hit = this.cache.get(key)
    if (hit) return hit
    const p = this.call(to, functionName, args).catch(() => null)
    this.cache.set(key, p)
    return p
  }
}

const DATA_DIR = path.join('scripts', 'data')
const files = (await fs.readdir(DATA_DIR).catch(() => [] as string[]))
  .filter((f) => f.startsWith('ledger-') && f.endsWith('.json'))
  .sort()
  .reverse()
if (!files.length) {
  console.error('缺少 scripts/data/ledger-*.json，请先运行 build-ledger')
  process.exit(1)
}
const ledgerPath = path.join(DATA_DIR, files[0]!)
const ledger = JSON.parse(await fs.readFile(ledgerPath, 'utf8')) as LedgerFile
console.log(`ledger=${ledgerPath}`)

const priceMap = (p: PoolOut) => {
  const m = new Map<string, number>()
  for (const y of p.yourFees ?? []) {
    const amt = Number(y.amount)
    if (amt > 0 && y.usdc != null) m.set(y.token.toLowerCase(), y.usdc / amt)
  }
  return m
}

const poolScore = (p: PoolOut) => {
  const prices = priceMap(p)
  return (p.poolCollectedFees ?? []).reduce((s, x) => {
    const usdc = (x as any).usdc
    if (usdc != null) return s + Number(usdc)
    const price = prices.get(x.token.toLowerCase())
    return s + (price == null ? 0 : price * Number(x.amount))
  }, 0)
}

const targets: { tokenId: string; gauge: string; pool: PoolOut }[] = []
for (const nft of ledger.nfts) {
  const pools = (nft.months?.[MONTH]?.pools ?? []).filter((p) => (p.yourFees?.length ?? 0) > 0)
  if (!pools.length) continue
  const pool = pools.reduce((best, p) => (poolScore(p) > poolScore(best) ? p : best), pools[0]!)
  targets.push({ tokenId: nft.tokenId, gauge: pool.gauge, pool })
}
if (!targets.length) {
  console.error('no pool with fees')
  process.exit(1)
}

const fmtA = (a: number | null) => (a == null ? 'null' : Math.abs(a) < 1e-4 ? a.toExponential(6) : a.toFixed(6))

const aByToken = (pool: PoolOut): string => {
  const collected = new Map<string, number>()
  for (const c of pool.poolCollectedFees ?? []) collected.set(c.token.toLowerCase(), Number(c.amount))
  const parts: string[] = []
  for (const y of pool.yourFees ?? []) {
    const c = collected.get(y.token.toLowerCase()) ?? 0
    parts.push(`${y.symbol}=${fmtA(c !== 0 ? Number(y.amount) / c : null)}`)
  }
  return parts.join(',')
}

const ch = new Chain(RPC)
await ch.init()

let pass = 0, fail = 0
const rows: { tokenId: string; ts: number; bias: bigint; slope: bigint; perm: bigint; weight: bigint; exp0: bigint; bal0: bigint; exp1: bigint; bal1: bigint; exp3600: bigint; bal3600: bigint; supply: bigint; A: string; ws: number | null }[] = []

for (const { tokenId, gauge, pool } of targets) {
  const vrm = await ch.read(REGISTRY, 'gaugeToRewards', [gauge])
  if (!vrm) { console.error(`gaugeToRewards 失败 gauge=${gauge}`); process.exit(1) }
  console.log(`gauge=${gauge} vrm=${vrm}`)

  const A = aByToken(pool)

  const idx = Number(big(await ch.read(vrm, 'userRewardCheckpointIndex', [BigInt(tokenId)])))
  const cps: { bias: bigint; slope: bigint; ts: number; perm: bigint }[] = []
  for (let i = 1; i <= idx; i++) {
    const hist = await ch.read(vrm, 'userRewardPointHistory', [BigInt(tokenId), BigInt(i)])
    cps.push({
      bias: big(pick(hist, 0, 'bias')),
      slope: big(pick(hist, 1, 'slope')),
      ts: Number(pick(hist, 2, 'ts')),
      perm: big(pick(hist, 3, 'permanent')),
    })
  }
  if (!cps.length) { console.error(`#${tokenId} 无检查点`); fail++; continue }

  const weightOf = (p: { bias: bigint; perm: bigint }) => (p.perm > 0n ? p.perm : p.bias)
  let chosen = cps.reduce((best, c) => (weightOf(c) > weightOf(best) ? c : best), cps[0]!)
  if (weightOf(chosen) === 0n) {
    console.log(`#${tokenId} no checkpoint with weight`)
    chosen = cps[cps.length - 1]!
  }

  const { bias, slope, ts, perm } = chosen
  const weight = weightOf(chosen)
  let exp0: bigint, exp1: bigint, exp3600: bigint
  if (perm > 0n) {
    exp0 = exp1 = exp3600 = perm
  } else {
    exp0 = bias
    exp1 = bias > slope ? bias - slope : 0n
    exp3600 = bias > slope * 3600n ? bias - slope * 3600n : 0n
  }
  const bal0 = big(await ch.read(vrm, 'balanceOfNFTAt', [BigInt(tokenId), BigInt(ts)]))
  const bal1 = big(await ch.read(vrm, 'balanceOfNFTAt', [BigInt(tokenId), BigInt(ts + 1)]))
  const bal3600 = big(await ch.read(vrm, 'balanceOfNFTAt', [BigInt(tokenId), BigInt(ts + 3600)]))
  const supply = big(await ch.read(vrm, 'supplyAt', [BigInt(ts)]))
  const w = bal0 > 0n ? Number(bal0) / 1e18 : 0
  const s = supply > 0n ? Number(supply) / 1e18 : 0
  const ws = s > 0 ? w / s : null

  rows.push({ tokenId, ts, bias, slope, perm, weight, exp0, bal0, exp1, bal1, exp3600, bal3600, supply, A, ws })
}

console.log('tokenId | ts | bias | slope | perm | weight | exp0 | bal0 | exp1 | bal1 | exp3600 | bal3600 | supplyAt | A | w/s')
for (const r of rows) {
  console.log(`${r.tokenId} | ${r.ts} | ${r.bias} | ${r.slope} | ${r.perm} | ${r.weight} | ${r.exp0} | ${r.bal0} | ${r.exp1} | ${r.bal1} | ${r.exp3600} | ${r.bal3600} | ${r.supply} | ${r.A} | ${r.ws == null ? 'null' : r.ws.toExponential(3)}`)
}

for (const r of rows) {
  const ok = r.bal0 === r.exp0 && r.bal1 === r.exp1 && r.bal3600 === r.exp3600
  if (ok) { console.log(`#${r.tokenId} 有效权重 PASS`); pass++ }
  else { console.log(`#${r.tokenId} 有效权重 FAIL exp0=${r.exp0} bal0=${r.bal0} exp1=${r.exp1} bal1=${r.bal1} exp3600=${r.exp3600} bal3600=${r.bal3600}`); fail++ }
}

console.log(`PASS ${pass} / FAIL ${fail}`)
process.exit(fail > 0 ? 1 : 0)
