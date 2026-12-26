#!/usr/bin/env node
// scripts/build-ledger.mts
// 薄壳 CLI：只负责解析参数、读写文件、调用 lib/ledger/engine.ts。
// 算法只准住在 lib/ledger；本文件不许出现 ABI 解析、费率精度常量、二分查找等算法符号。

import fs from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { runLedger, type RecordEntry } from '../lib/ledger/engine'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    year: { type: 'string' }, chain: { type: 'string' }, tokenIds: { type: 'string' },
    month: { type: 'string' }, limit: { type: 'string' },
    record: { type: 'string' }, replay: { type: 'string' },
    quiet: { type: 'boolean' }, debug: { type: 'boolean' },
  },
})

const address = positionals[0]
const year = Number(values.year)
const tokenIds = values.tokenIds?.split(',').filter(Boolean)
if (!year || (!address && !tokenIds?.length)) {
  console.error('usage: build-ledger [address] --year=YYYY [--tokenIds=1,2]')
  process.exit(1)
}
const key = process.env.ALCHEMY_KEY
if (!key && !values.replay) { console.error('missing ALCHEMY_KEY'); process.exit(1) }

const OUT_DIR = path.join('scripts', 'data')
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')

let replay: Map<string, string> | undefined
if (values.replay) {
  const raw = JSON.parse(await fs.readFile(values.replay, 'utf8')) as RecordEntry[]
  const replayKey = (e: RecordEntry) =>
    e.to === 'raw' ? `raw|${e.fn}` : e.to === 'price' ? `price|${e.fn}` : `${e.to}|${e.fn}|${e.args}`
  replay = new Map(raw.map((e) => [replayKey(e), JSON.stringify(e.result)]))
}

const entries: RecordEntry[] = []
const file = await runLedger({
  address, year, key: key ?? (values.replay ? 'replay' : ''),
  chainFilter: values.chain?.split(','),
  monthFilter: values.month,
  limit: values.limit ? Number(values.limit) : undefined,
  tokenIds,
  replay,
  record: values.record ? (e) => entries.push(e) : undefined,
  debug: values.debug,
  onProgress: values.quiet ? () => {} : (e) => console.log(e.line ?? e.phase),
})

await fs.mkdir(OUT_DIR, { recursive: true })
const out = path.join(OUT_DIR, `ledger-${address ? address.toLowerCase() : 'token'}-${stamp()}.json`)
await fs.writeFile(out, JSON.stringify(file, null, 2))

if (values.record) await fs.writeFile(values.record, JSON.stringify(entries, null, 2))
await fs.writeFile(path.join(OUT_DIR, 'index.json'), JSON.stringify([{ year, out }], null, 2))

console.log(`written ${out}`)
