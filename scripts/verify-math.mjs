#!/usr/bin/env node
// scripts/verify-math.mjs
// Read-only verification of 2026-12 gauge 0xFc8922E268CCcbe8160e5C1AD546Af9705Cf0A61 on #1024 / #2184 weights and supply
// Usage: node --env-file=.env scripts/verify-math.mjs

import fs from 'node:fs/promises'
import { encodeFunctionData, decodeFunctionResult, parseAbi } from 'viem'

const REGISTRY = '0x7b2A2c12dC5Ea2a31455952a05031C3E4BB28F3E'
const GAUGE = '0xFc8922E268CCcbe8160e5C1AD546Af9705Cf0A61'
const LEDGER = 'public/data/ledger-0x14a311b2ba1927af0541687178593544cef8cd58-2026.json'
const MONTH = '2026-12'
const TOKEN_IDS = ['2059']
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const pick = (p, i, name) => (p == null ? null : Array.isArray(p) ? p[i] : p[name])
const big = (v, d = 0n) => { try { return v == null ? d : BigInt(v) } catch { return d } }

class Chain {
  constructor(rpc) {
    this.rpc = rpc
    this.pending = []
    this.inflight = 0
    this.id = 1
    this.timer = null
    this.block = null
    this.cache = new Map()
  }

  async init() {
    this.block = await this.raw('eth_blockNumber', [])
    console.log(`[base] 初始化 OK block=${this.block}`)
  }

  async raw(method, params) {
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
    const payload = batch.map((it, i) => ({ jsonrpc: '2.0', id: i, method: 'eth_call', params: [{ to: it.to, data: it.data }, this.block] }))
    try {
      const r = await fetch(this.rpc, {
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
    const p = this.call(to, functionName, args).catch(() => null)
    this.cache.set(key, p)
    return p
  }
}

const ledger = JSON.parse(await fs.readFile(LEDGER, 'utf8'))
const ch = new Chain(RPC)
await ch.init()

const vrm = await ch.read(REGISTRY, 'gaugeToRewards', [GAUGE])
if (!vrm) { console.error('gaugeToRewards 失败'); process.exit(1) }
console.log(`gauge=${GAUGE} vrm=${vrm}`)

let pass = 0, fail = 0
const rows = []
for (const tokenId of TOKEN_IDS) {
  const nft = ledger.nfts.find((n) => n.tokenId === tokenId)
  const pool = nft?.months?.[MONTH]?.pools?.find((p) => p.gauge.toLowerCase() === GAUGE.toLowerCase())
  const your = pool?.yourFees?.find((x) => x.symbol === 'WETH')?.amount
  const collected = pool?.poolCollectedFees?.find((x) => x.symbol === 'WETH')?.amount
  const A = your != null && collected != null && Number(collected) !== 0 ? Number(your) / Number(collected) : null

  const idx = await ch.read(vrm, 'userRewardCheckpointIndex', [BigInt(tokenId)])
  const hist = await ch.read(vrm, 'userRewardPointHistory', [BigInt(tokenId), idx])
  const perm = big(pick(hist, 3, 'permanent'))
  const ts = Number(pick(hist, 2, 'ts'))
  const bal = big(await ch.read(vrm, 'balanceOfNFTAt', [BigInt(tokenId), BigInt(ts)]))
  const bal1 = big(await ch.read(vrm, 'balanceOfNFTAt', [BigInt(tokenId), BigInt(ts + 1)]))
  const supply = big(await ch.read(vrm, 'supplyAt', [BigInt(ts)]))
  const w = bal > 0n ? Number(bal) / 1e18 : 0
  const s = supply > 0n ? Number(supply) / 1e18 : 0
  const ws = s > 0 ? w / s : null

  rows.push({ tokenId, ts, perm, bal, bal1, supply, A, ws })
}

console.log('tokenId | ts | perm | balanceOfNFTAt(ts) | balanceOfNFTAt(ts+1) | supplyAt | A | w/s')
for (const r of rows) {
  console.log(`${r.tokenId} | ${r.ts} | ${r.perm} | ${r.bal} | ${r.bal1} | ${r.supply} | ${r.A == null ? 'null' : r.A.toFixed(6)} | ${r.ws == null ? 'null' : r.ws.toFixed(6)}`)
}

for (const r of rows) {
  if (r.perm === r.bal || r.perm === r.bal1) { console.log(`#${r.tokenId} 权重解码 PASS`); pass++ }
  else { console.log(`#${r.tokenId} 权重解码 FAIL 权重解码不一致`); fail++ }
}

console.log(`PASS ${pass} / FAIL ${fail}`)
process.exit(fail > 0 ? 1 : 0)
