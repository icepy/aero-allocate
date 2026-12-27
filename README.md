# Aero Allocate

Browser-side ledger for sAERO voting-power allocation and rewards. All computation runs locally against read-only RPC calls; no wallet connection or signing is required.

## Tech stack

- Next.js 16 (App Router, Turbopack, `cacheComponents`, `partialPrefetching`)
- React 19
- Tailwind CSS 4 (`@tailwindcss/turbopack`)
- viem 2
- TypeScript 5
- tsx (CLI scripts)

## Requirements

- Node.js 20+
- An Alchemy API key with access to `base`, `op`, `arb`, `eth`, `ink`, `robinhood`, `arc`, `elysium`

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Other commands:

```bash
npm run build
npm run start
npm run lint
```

## Environment variables

Create `.env` at the project root:

```bash
ALCHEMY_KEY=your_alchemy_key
```

CLI scripts load it with `npx tsx --env-file=.env scripts/<name>.mts`.

`probe-history.mts` also accepts `RPC_BASE` to point directly at a Base RPC (takes precedence over `ALCHEMY_KEY`).

## Project structure

```text
app/
  page.tsx                     Home: key/address setup, sync, year records
  ledger/[year]/page.tsx       Ledger route (Suspense wrapper)
  ledger/[year]/ledger-view.tsx  Ledger detail UI
  nft/page.tsx                 Single-NFT token id entry
  nft/[tokenId]/page.tsx       Not implemented (returns notFound)
  _components/
    modal.tsx                  Generic modal
    nft-card.tsx               NFT selector card + shared types
    version-warning.tsx        Schema-version mismatch banner
  support-modal.tsx            Support modal
  globals.css                  Theme tokens (light/dark)
lib/
  ledger/
    engine.ts                  Core engine: runLedger, runUnclaimed, Chain
    discover.ts                Enumerate owned sAERO token ids
    compose.ts                 Merge per-NFT reports into a LedgerFile
  store.ts                     IndexedDB persistence
  format.ts                    TokenAmount type, fmtUsdc, mergeBySymbol
  qr.ts                        Minimal QR encoder (byte mode, ECC L, v1-9)
  abis/                        Contract ABIs
scripts/                       CLI tools (.mts)
test/fixtures/                 Recorded RPC fixtures + expected outputs
```

## Pages

### `/` — Home

- Stores the Alchemy key and wallet address in IndexedDB (`meta` store).
- Sync flow:
  1. `openBaseChain` initializes the Base chain connection.
  2. `discoverOwned` enumerates owned sAERO token ids via `balanceOf` / `tokenOfOwnerByIndex`.
  3. For each token id, `runLedger` computes the yearly report.
  4. `compose` merges the per-NFT reports into a single `LedgerFile`.
  5. `putSnapshot` saves the ledger; `putYear` records status/total.
- Year records can be retried, deleted, or opened in the ledger view.
- On load, all stored snapshot versions are checked against `LEDGER_VERSION`. If any snapshot is missing `version` or has a different version, a red banner is shown at the top of the page with a button to delete the local database (`resetAll`) and sync again.

### `/ledger/[year]` — Ledger detail

- Reads the snapshot for the year from IndexedDB.
- If the snapshot `version` does not equal `LEDGER_VERSION`, the page shows the same schema-update banner and refuses to render the stale data; the reset button clears IndexedDB and returns to `/`.
- Displays:
  - Yearly rewards summary (fees, incentives, active months, avg/month, best month, top chain, top token)
  - Monthly reward trend (stacked bars, click to switch month)
  - Top tokens received this year (donut + list; tokens aggregated by `symbol.toUpperCase()`; top 8 shown, remainder collapsed into `Other N` which opens a modal with the full list)
  - Per-month allocation details: NFT selector, summary table, pool reward ranking, pools table, token composition (with chain badge per row)
- Chain colors: `base` uses deep blue `#154afa`; other chains use light colors.

### `/nft` — Single-NFT entry

- Enter a numeric token id and navigate to `/nft/<id>`.
- `/nft/[tokenId]` currently returns `notFound()`.

## Data model

### `LedgerFile` (version `LEDGER_VERSION`, currently `3`)

```ts
interface LedgerFile {
  version: typeof LEDGER_VERSION
  address?: string
  year: number
  generatedAt: string
  coverage: { chain: string; pools: number; ok: boolean; error?: string }[]
  nfts: NftOut[]
  yearAccruedUsdc: number
}
```

`NftOut` contains `tokenId`, `held`, `yearTotals: TokenAmount[]`, and `months: Record<string, MonthOut>` keyed by `YYYY-MM`.

`MonthOut` contains `coarse`, `idlePower`, `assignedAvg`, `poolCount`, `pools: PoolOut[]`, `totals: TokenAmount[]`, `totalUsdc`.

`PoolOut` contains `chain`, `chainId`, `gauge`, `pool`, `symbol`, `vrm`, `weight`, `shareOfMonth`, `accruedFees`, `accruedIncentives`.

### `UnclaimedFile` (version `UNCLAIMED_VERSION`, currently `1`)

Returned by `runUnclaimed`; contains `version`, `generatedAt`, `coverage`, `nfts: UnclaimedNft[]`.

### Version constants

Exported from `lib/ledger/engine.ts`:

```ts
export const LEDGER_VERSION = 3 as const
export const UNCLAIMED_VERSION = 1 as const
```

Both `LedgerFile.version` and `UnclaimedFile.version` are typed as `typeof` these constants. When the ledger table structure changes, bump `LEDGER_VERSION`; the UI version check will then prompt users to clear local data.

## IndexedDB (`lib/store.ts`)

Database name: `aero-allocate`.

| Store | Key path | Purpose |
| --- | --- | --- |
| `meta` | `k` | `alchemyKey`, `currentAddress` |
| `years` | `year` | `YearRecord` (status, generatedAt, totalUsdc) |
| `snapshots` | `year` | `SnapshotRecord` (`{ year, data: LedgerFile }`) |
| `progress` | `id` | `ProgressRecord` (`id = "<year>|<chain>"`) |

Key functions:

- `getKey` / `setKey` / `clearKey`
- `getAddress` / `setAddress`
- `listYears` / `putYear` / `removeYear`
- `getSnapshot` / `putSnapshot` / `listSnapshotVersions`
- `getProgress` / `putProgress` / `clearProgress`
- `resetAll` — clears `years`, `snapshots`, `progress`

`listSnapshotVersions()` returns `{ year, version }[]`, where `version` is `null` if the stored snapshot has no numeric `version` field.

## Engine (`lib/ledger/engine.ts`)

### `runLedger(opts: RunOptions): Promise<LedgerFile>`

Computes a yearly ledger for the given token ids.

| Option | Description |
| --- | --- |
| `year` | Calendar year to compute |
| `key` | Alchemy API key |
| `tokenIds` | Token ids to include |
| `chainFilter` | Optional chain key list; defaults to all chains |
| `monthFilter` | Optional single month (`YYYY-MM`) |
| `limit` | Cap gauge hits |
| `signal` | `AbortSignal` for cancellation |
| `onProgress` | Progress callback (`ProgressEvent`) |
| `debug` | Log raw RPC details |
| `record` | Record RPC calls (`RecordEntry`) |
| `replay` | Replay recorded RPC calls without network |

### `runUnclaimed(opts: UnclaimedOptions): Promise<UnclaimedFile>`

Computes unclaimed fees/incentives since the last claim for the given token ids.

### `Chain` / `openBaseChain`

`Chain` batches `eth_call` requests (batch size 25, concurrency 1), caches reads, retries 429/5xx with backoff, and supports abort. `openBaseChain(key, opts)` initializes a Base connection.

### `discoverOwned(base, address, signal)`

Reads `balanceOf` and `tokenOfOwnerByIndex` on the VotingEscrow contract to enumerate owned token ids and a `held` map.

### `compose(reports, address, year, discovery)`

Flattens per-NFT reports, attaches `held` from discovery, and returns a `LedgerFile` with `version: LEDGER_VERSION`.

## CLI scripts (`scripts/`)

All scripts are `.mts` and run with `tsx`.

### `build-ledger.mts`

Builds a ledger JSON file.

```bash
npx tsx --env-file=.env scripts/build-ledger.mts 0xYourAddress --year=2026 --tokenIds=30285
```

| Option | Required | Description |
| --- | --- | --- |
| `address` (positional) | No | Used only for the output filename (lowercased); falls back to `token` |
| `--year=YYYY` | Yes | Year to compute |
| `--tokenIds=1,2` | Yes | Comma-separated token id list |
| `--chain=base,arc` | No | Comma-separated chain keys; defaults to all chains |
| `--month=2026-12` | No | Compute a single month only |
| `--limit=N` | No | Cap the number of gauge hits |
| `--record=path` | No | Write recorded RPC calls to a JSON file |
| `--replay=path` | No | Replay from a record file without network access (no `ALCHEMY_KEY` needed) |
| `--quiet` | No | Suppress progress output |
| `--debug` | No | Log raw RPC details |

Output goes to `scripts/data/`: `ledger-<address|token>-<timestamp>.json`, and `scripts/data/index.json` is overwritten on each run.

### `probe-history.mts`

Reads the newest `ledger-*.json` in `scripts/data/`, picks the first pool with fees, prints tokenId, gauge, and `yourFees`, then queries `gaugeToRewards`, `userRewardCheckpointIndex`, and up to 8 raw `userRewardPointHistory` entries.

```bash
npx tsx --env-file=.env scripts/probe-history.mts
```

Requires `ALCHEMY_KEY` or `RPC_BASE`.

### `record-fixture.mts`

Records a fixture: fixed `base` + `arc`, year 2026, token id from `FIX_TOKEN` (default `30285`).

```bash
npx tsx --env-file=.env scripts/record-fixture.mts
```

Writes `test/fixtures/token-<TOKEN>-2026-12.rpc.json` and `test/fixtures/token-<TOKEN>-2026-12.expected.json`. Requires `ALCHEMY_KEY`.

### `replay-fixture.mts`

Replays a fixture and compares against the expected output; no key needed.

```bash
npx tsx scripts/replay-fixture.mts
```

Reads `test/fixtures/token-<TOKEN>-2026-12.rpc.json` (`FIX_TOKEN`, default `30285`) and compares it with `.expected.json` (ignoring `generatedAt`). Prints `MATCH` or the `DIFF` offset, exit code 0 / 1.

### `verify-math.mts`

Runs `runLedger` and `runUnclaimed` for a token id and compares yearly accrued amounts against unclaimed amounts (ratio within 0.9–1.1).

```bash
npx tsx --env-file=.env scripts/verify-math.mts
```

Environment: `ALCHEMY_KEY` (required), `FIX_TOKEN` (default `30285`), `FIX_YEAR` (default `2026`). Prints `RESULT OK` / `RESULT SUSPECT` / `RESULT SKIP`, exit code 0 / 1.

### `sample.ts`

Shared sample constants: `SAMPLE_ADDRESS`, `SAMPLE_TOKEN_ID`.

## Data files

- `scripts/data/` — CLI output (`ledger-*.json`, `index.json`)
- `test/fixtures/` — recorded RPC fixtures and expected outputs (`token-1024`, `token-30285`)

## Methodology notes

- Calendar-year, monthly buckets; rewards are attributed to the month of the accumulator checkpoint.
- USD values use current prices at sync time; idle voting power is time-weighted.
- Months with fewer than 3 global checkpoints are flagged `coarse` (low precision).
- Browser data lives only in IndexedDB; unofficial tool, not affiliated with Aero.

## License

See [LICENSE](./LICENSE).
