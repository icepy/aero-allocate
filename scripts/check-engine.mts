import fs from 'node:fs/promises'
import { runLedger } from '../lib/ledger/engine'

const KEY = process.env.ALCHEMY_KEY
if (!KEY) { console.error('missing ALCHEMY_KEY'); process.exit(1) }
const ADDR = '0x14a311b2ba1927af0541687178593544cef8cd58'

const file = await runLedger({
  address: ADDR, year: 2026, key: KEY,
  chainFilter: ['base'], monthFilter: '2026-12', tokenIds: ['2059'],
  onProgress: (e) => console.log(e.line ?? e.phase),
})

const nft = file.nfts.find((n) => n.tokenId === '2059')
const mine = (nft?.months['2026-12']?.totals ?? []).map((t) => `${t.symbol}=${t.amount}`).sort()

const ref = JSON.parse(await fs.readFile('public/data/ledger-2026.json', 'utf8'))
const refNft = ref.nfts.find((n: any) => n.tokenId === '2059')
const theirs = (refNft?.months?.['2026-12']?.totals ?? []).map((t: any) => `${t.symbol}=${t.amount}`).sort()

console.log('--- mine ---'); console.log(mine.join('\n') || '(empty)')
console.log('--- ref ---'); console.log(theirs.join('\n') || '(empty)')
const ok = mine.join('|') === theirs.join('|')
console.log(ok ? 'MATCH' : 'DIFF')
process.exit(ok ? 0 : 1)
