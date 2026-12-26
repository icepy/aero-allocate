import fs from 'node:fs/promises'
import { runLedger } from '../lib/ledger/engine'
import { SAMPLE_ADDRESS, SAMPLE_TOKEN_ID } from '../test/fixtures/sample'

const ADDR = process.env.FIX_ADDR ?? SAMPLE_ADDRESS
const TOKEN = process.env.FIX_TOKEN ?? SAMPLE_TOKEN_ID

const KEY = process.env.ALCHEMY_KEY
if (!KEY) { console.error('missing ALCHEMY_KEY'); process.exit(1) }
const entries: any[] = []
const file = await runLedger({
  address: ADDR, year: 2026, key: KEY,
  chainFilter: ['base'], monthFilter: '2026-12', tokenIds: [TOKEN],
  record: (e) => entries.push(e), onProgress: () => {},
})
await fs.mkdir('test/fixtures', { recursive: true })
await fs.writeFile(`test/fixtures/token-${TOKEN}-2026-12.rpc.json`, JSON.stringify(entries, null, 2))
await fs.writeFile(`test/fixtures/token-${TOKEN}-2026-12.expected.json`, JSON.stringify(file, null, 2))
