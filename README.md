# Aero Allocate

Reconstruct your yearly sAERO allocation ledger from public on-chain data. Everything is computed locally in the browser with read-only RPC calls — no wallet connection, no signing.

## Requirements

- Node.js 20+
- An Alchemy API key with access to base / op / arb / eth / ink / robinhood / arc / elysium
- Dependencies: Next.js 16, React 19, Tailwind CSS 4, viem, tsx

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Pages:

- `/` — enter your Alchemy key, wallet address, and year, then click Sync to build the ledger (stored in browser IndexedDB)
- `/ledger/<year>` — view the yearly ledger
- `/nft` — enter a tokenId to view a single-NFT report (not saved to the local ledger)

Other commands: `npm run build`, `npm run start`, `npm run lint`.

## Environment variables

Put this in `.env` at the project root:

```bash
ALCHEMY_KEY=your_alchemy_key
```

CLI scripts load `.env` via `npx tsx --env-file=.env scripts/<name>.mts`. `probe-history.mts` and `verify-math.mts` also accept `RPC_BASE` to point directly at a Base RPC (takes precedence over `ALCHEMY_KEY`).

## CLI scripts (`scripts/`)

All scripts are `.mts` and run directly with `tsx`.

### build-ledger.mts

Builds the ledger JSON.

```bash
npx tsx --env-file=.env scripts/build-ledger.mts 0xYourAddress --year=2026 --tokenIds=30285
```

| Option | Required | Description |
| --- | --- | --- |
| `address` (positional) | No | Used only for the output filename (lowercased); falls back to `token` |
| `--year=YYYY` | Yes | Year to compute |
| `--tokenIds=1,2` | Yes | Comma-separated tokenId list |
| `--chain=base,arc` | No | Comma-separated chain keys; defaults to all chains |
| `--month=2026-12` | No | Compute a single month only |
| `--limit=N` | No | Cap the number of gauge hits |
| `--record=path` | No | Write recorded RPC calls to a JSON file |
| `--replay=path` | No | Replay from a record file without network access (no `ALCHEMY_KEY` needed) |
| `--quiet` | No | Suppress progress output |
| `--debug` | No | Log raw RPC details |

Output goes to `scripts/data/`: `ledger-<address|token>-<timestamp>.json`, and `scripts/data/index.json` is overwritten on each run.

### check-engine.mts

Runs the engine on a fixed sample (base, 2026-12, tokenId 30285 — see `test/fixtures/sample.ts`) and compares that month's totals against `public/data/ledger-2026.json`.

```bash
npx tsx --env-file=.env scripts/check-engine.mts
```

Prints `MATCH` or `DIFF`, exit code 0 / 1. Requires `ALCHEMY_KEY`.

### probe-history.mts

Reads the newest `ledger-*.json` in `scripts/data/`, picks the first pool with fees, prints tokenId, gauge, and yourFees, then queries `gaugeToRewards`, `userRewardCheckpointIndex`, and up to 8 raw `userRewardPointHistory` entries.

```bash
npx tsx --env-file=.env scripts/probe-history.mts
```

Requires `ALCHEMY_KEY` or `RPC_BASE`.

### record-fixture.mts

Records a fixture: fixed base + arc, 2026-12, tokenId from `FIX_TOKEN` (default 30285).

```bash
npx tsx --env-file=.env scripts/record-fixture.mts
```

Writes `test/fixtures/token-<TOKEN>-2026-12.rpc.json` and `test/fixtures/token-<TOKEN>-2026-12.expected.json`. Requires `ALCHEMY_KEY`.

### replay-fixture.mts

Replays a fixture and compares against the expected output; no key needed.

```bash
npx tsx scripts/replay-fixture.mts
```

Reads `test/fixtures/token-<TOKEN>-2026-12.rpc.json` (`FIX_TOKEN`, default 30285) and compares it with `.expected.json` (ignoring `generatedAt`). Prints `MATCH` or the `DIFF` offset, exit code 0 / 1.

### verify-math.mts

Reads the newest ledger in `scripts/data/` and, for every pool with fees in 2026-12, checks that `balanceOfNFTAt` matches bias/slope decay at ts, ts+1, and ts+3600.

```bash
npx tsx --env-file=.env scripts/verify-math.mts
```

Prints a detail table and `PASS n / FAIL m`, exit code 0 / 1. Requires `ALCHEMY_KEY` or `RPC_BASE`.

## Data files

- `public/data/ledger-2026.json` — reference ledger for `check-engine.mts`
- `scripts/data/` — CLI output (`ledger-*.json`, `index.json`)
- `test/fixtures/` — recorded / replayed fixtures

## Notes on methodology

- Calendar-year, monthly buckets; rewards are attributed to the month of the accumulator checkpoint
- USD values use current prices at sync time; idle voting power is time-weighted
- Months with fewer than 3 global checkpoints are flagged `coarse` (low precision)
- Browser data lives only in IndexedDB; unofficial tool, not affiliated with Aero

## License

See [LICENSE](./LICENSE).
