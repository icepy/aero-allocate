import fs from 'node:fs/promises'
import { runLedger } from '../lib/ledger/engine'
import { SAMPLE_ADDRESS, SAMPLE_TOKEN_ID } from '../test/fixtures/sample'

const KEY = process.env.ALCHEMY_KEY
if (!KEY) { console.error('missing ALCHEMY_KEY'); process.exit(1) }

const file = await runLedger({
  address: SAMPLE_ADDRESS, year: 2026, key: KEY,
  chainFilter: ['base'], monthFilter: '2026-12', tokenIds: [SAMPLE_TOKEN_ID],
  onProgress: (e) => console.log(e.line ?? e.phase),
})

const nft = file.nfts.find((n) => n.tokenId === SAMPLE_TOKEN_ID)
const mine = (nft?.months['2026-12']?.totals ?? []).map((t) => `${t.symbol}=${t.amount}`).sort()

const ref = JSON.parse(await fs.readFile('public/data/ledger-2026.json', 'utf8'))
const refNft = ref.nfts.find((n: any) => n.tokenId === SAMPLE_TOKEN_ID)
const theirs = (refNft?.months?.['2026-12']?.totals ?? []).map((t: any) => `${t.symbol}=${t.amount}`).sort()

console.log('--- mine ---'); console.log(mine.join('\n') || '(empty)')
console.log('--- ref ---'); console.log(theirs.join('\n') || '(empty)')
const ok = mine.join('|') === theirs.join('|')
console.log(ok ? 'MATCH' : 'DIFF')
process.exit(ok ? 0 : 1)
