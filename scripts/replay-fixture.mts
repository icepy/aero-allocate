import fs from 'node:fs/promises'
import { runLedger } from '../lib/ledger/engine'
import { SAMPLE_TOKEN_ID } from '../test/fixtures/sample'

const TOKEN = process.env.FIX_TOKEN ?? SAMPLE_TOKEN_ID

const entries: any[] = JSON.parse(await fs.readFile(`test/fixtures/token-${TOKEN}-2026-12.rpc.json`, 'utf8'))

function keyOf(e: { chain: string; to: string; fn: string; args: string }) {
  if (!e.chain) throw new Error('fixture entry missing chain')
  if (e.to === 'price') return `price|${e.fn}`
  return `${e.chain}|${e.to}|${e.fn}|${e.args}`
}

const replay = new Map<string, string>()
for (const e of entries) {
  replay.set(keyOf(e), JSON.stringify(e.result))
}

const file = await runLedger({
  year: 2026, key: 'replay',
  chainFilter: ['base','arc'], monthFilter: '2026-12', tokenIds: [TOKEN],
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
