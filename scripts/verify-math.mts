import { runLedger, runUnclaimed } from '../lib/ledger/engine'
import { SAMPLE_TOKEN_ID } from './sample'

const TOKEN = process.env.FIX_TOKEN ?? SAMPLE_TOKEN_ID
const YEAR = Number(process.env.FIX_YEAR ?? 2026)
const KEY = process.env.ALCHEMY_KEY
if (!KEY) { console.error('missing ALCHEMY_KEY'); process.exit(1) }

console.log(`year=${YEAR} token=#${TOKEN} note=ledger covers one year only, unclaimed covers since last claim`)

const ledger = await runLedger({ year: YEAR, key: KEY, tokenIds: [TOKEN], onProgress: () => {} })
const uncl = await runUnclaimed({ key: KEY, tokenIds: [TOKEN], onProgress: () => {} })

const ours = new Map<string, number>()
const add = (token: string, amount: string) => ours.set(token, (ours.get(token) ?? 0) + Number(amount))
for (const nft of ledger.nfts) {
  for (const m of Object.values(nft.months)) {
    for (const p of m.pools) {
      for (const f of p.accruedFees) add(f.token, f.amount)
      for (const f of p.accruedIncentives) add(f.token, f.amount)
    }
  }
}

let bad = false
let compared = 0
const yearStart = Math.floor(Date.UTC(YEAR, 0, 1) / 1000)
for (const nft of uncl.nfts) {
  if (nft.lastClaimTs >= yearStart) {
    for (const row of nft.unclaimed) {
      console.log(`[skip] #${nft.tokenId} ${row.tokenSymbol} ours=${ours.get(row.token) ?? 0} unclaimed=${Number(row.amount)} lastClaim=${nft.lastClaimTs}`)
    }
    for (const [token, o] of ours) {
      if (!nft.unclaimed.some((r) => r.token === token)) console.log(`[skip] #${nft.tokenId} ${token} ours=${o} unclaimed=0 lastClaim=${nft.lastClaimTs}`)
    }
    continue
  }
  for (const row of nft.unclaimed) {
    const o = ours.get(row.token) ?? 0
    const u = Number(row.amount)
    const ratio = u > 0 ? o / u : 0
    const ok = ratio >= 0.9 && ratio <= 1.1
    compared++
    console.log(`[${ok ? 'OK' : 'SUSPECT'}] #${nft.tokenId} ${row.tokenSymbol} ours=${o} unclaimed=${u} ratio=${ratio.toFixed(3)}`)
    if (!ok) bad = true
  }
  for (const [token, o] of ours) {
    if (!nft.unclaimed.some((r) => r.token === token)) console.log(`[info] #${nft.tokenId} ${token} ours=${o} unclaimed=0`)
  }
}

if (compared === 0) console.log('RESULT SKIP no comparable rows')
else console.log(bad ? 'RESULT SUSPECT' : 'RESULT OK')
process.exit(bad ? 1 : 0)
