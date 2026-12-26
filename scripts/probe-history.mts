import fs from 'node:fs/promises'
import path from 'node:path'
import { encodeFunctionData, parseAbi } from 'viem'

const REGISTRY = '0x7b2A2c12dC5Ea2a31455952a05031C3E4BB28F3E'
const RPC = process.env.RPC_BASE || `https://base-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_KEY}`
const abi = parseAbi([
  'function gaugeToRewards(address) view returns (address)',
  'function userRewardCheckpointIndex(uint256) view returns (uint256)',
  'function userRewardPointHistory(uint256,uint256) view returns (int128,int128,uint48,uint128)',
])

async function rawCall(to: string, fn: string, args: any[] = []): Promise<string> {
  const data = encodeFunctionData({ abi, functionName: fn, args } as any)
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }) })
  const j = await r.json()
  if (j.error) throw new Error(`${fn}: ${j.error.message}`)
  return j.result
}

const DATA_DIR = path.join('scripts', 'data')
const files = (await fs.readdir(DATA_DIR).catch(() => [] as string[]))
  .filter((f) => f.startsWith('ledger-') && f.endsWith('.json'))
  .sort()
  .reverse()
if (!files.length) { console.error('缺少 scripts/data/ledger-*.json'); process.exit(1) }
const ledger = JSON.parse(await fs.readFile(path.join(DATA_DIR, files[0]!), 'utf8'))

const usdcSum = (items: any[] | undefined) => (items ?? []).reduce((s, x) => s + (x.usdc ?? 0), 0)

let picked: { tokenId: string; gauge: string; pool: any } | null = null
for (const nft of ledger.nfts ?? []) {
  const pools = Object.values(nft.months ?? {})
    .flatMap((m: any) => m.pools ?? [])
    .filter((p: any) => (p.yourFees?.length ?? 0) > 0)
  if (!pools.length) continue
  const pool = pools.reduce((best: any, p: any) => (usdcSum(p.yourFees) > usdcSum(best.yourFees) ? p : best), pools[0])
  picked = { tokenId: nft.tokenId, gauge: pool.gauge, pool }
  break
}
if (!picked) { console.error('no pool with fees'); process.exit(1) }

console.log(`tokenId=${picked.tokenId}`)
console.log(`gauge=${picked.gauge}`)
console.log('yourFees:')
console.log(JSON.stringify(picked.pool.yourFees, null, 2))

const vrmHex = await rawCall(REGISTRY, 'gaugeToRewards', [picked.gauge])
console.log(`gaugeToRewards raw=${vrmHex}`)
const vrm = `0x${vrmHex.slice(-40)}`
console.log(`vrm=${vrm}`)

const idxHex = await rawCall(vrm, 'userRewardCheckpointIndex', [BigInt(picked.tokenId)])
console.log(`userRewardCheckpointIndex raw=${idxHex}`)
const idx = Number(BigInt(idxHex))

const n = Math.min(idx, 8)
for (let i = 1; i <= n; i++) {
  const h = await rawCall(vrm, 'userRewardPointHistory', [BigInt(picked.tokenId), BigInt(i)])
  console.log(`history[${i}] raw=${h}`)
}
