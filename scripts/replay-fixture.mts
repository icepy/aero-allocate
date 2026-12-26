import fs from 'node:fs/promises'
import { runLedger } from '../lib/ledger/engine'
import { SAMPLE_ADDRESS, SAMPLE_TOKEN_ID } from '../test/fixtures/sample'

const ADDR = process.env.FIX_ADDR ?? SAMPLE_ADDRESS
const TOKEN = process.env.FIX_TOKEN ?? SAMPLE_TOKEN_ID

const entries: any[] = JSON.parse(await fs.readFile(`test/fixtures/token-${TOKEN}-2026-12.rpc.json`, 'utf8'))
const replay = new Map<string, string>()
for (const e of entries) {
  const key = e.to === 'raw' ? `raw|${e.fn}` : e.to === 'price' ? `price|${e.fn}` : `${e.to}|${e.fn}|${e.args}`
  replay.set(key, JSON.stringify(e.result))
}

const file = await runLedger({
  address: ADDR, year: 2026, key: 'replay',
  chainFilter: ['base'], monthFilter: '2026-12', tokenIds: [TOKEN],
  replay, onProgress: () => {},
})

const expected = await fs.readFile(`test/fixtures/token-${TOKEN}-2026-12.expected.json`, 'utf8')
const actual = JSON.stringify(file, null, 2)
const norm = (s: string) => s.replace(/"generatedAt": "[^"]*"/, '"generatedAt": "<ts>"')
const a = norm(actual)
const b = norm(expected)

if (a === b) {
  console.log('MATCH')
  process.exit(0)
}

let i = 0
while (i < a.length && i < b.length && a[i] === b[i]) i++
console.log(`DIFF at ${i}`)
console.log('actual  :', JSON.stringify(a.slice(Math.max(0, i - 40), i + 40)))
console.log('expected:', JSON.stringify(b.slice(Math.max(0, i - 40), i + 40)))
process.exit(1)
