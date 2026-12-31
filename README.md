# AeroScope

Browser-side **sAERO Allocation Intelligence & Ledger** across 8 chains (`base`, `op`, `arb`, `eth`, `ink`, `robinhood`, `arc`, `elysium`). All computation runs locally in the browser against read-only RPC calls — no wallet connection, no signing, and no backend required.

Repository: [https://github.com/icepy/aero-scope](https://github.com/icepy/aero-scope)

## Features

- **Annual Ledger (`/`, `/ledger/[year]`)**: Sync owned sAERO NFTs for a wallet address by calendar year; inspect monthly fees, incentives, APR, pool weights, and token breakdown.
- **Historical Analytics (`/analytics/[year]`)**: Independent single-NFT analytics layer built on top of Ledger JSON — normalized daily rewards, monthly/yearly APR, multichain allocation migration, pool entry/exit & turnover, reward attribution, concentration metrics, and rule-based historical insights with verifiable source evidence.
- **Single-NFT Inspector (`/nft`, `/nft/[tokenId]`)**: Query and analyze any sAERO NFT by `tokenId` and calendar year without connecting a wallet; cached in an isolated IndexedDB store (`nft_snapshots`) separate from the wallet ledger.
- **Live Pool Screener (`/screener`)**: Real-time read-only scan across all 8 chains, tiered by 48h rewards (past 48h actual fees via exact VRM checkpoint integration + next 48h scheduled incentives) and current voting power depth.
- **Bilingual UI (EN / 中文)** & local-only IndexedDB persistence.

## Tech Stack

- Next.js 16 (App Router, Turbopack, `cacheComponents`, `partialPrefetching`)
- React 19
- Tailwind CSS 4 (`@tailwindcss/turbopack`)
- viem 2
- TypeScript 5
- tsx (CLI scripts & tests)

## Requirements

- Node.js 20+
- An Alchemy API key with access to `base`, `op`, `arb`, `eth`, `ink`, `robinhood`, `arc`, `elysium`

## Getting Started

```bash
git clone https://github.com/icepy/aero-scope.git
cd aero-scope
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Other commands:

```bash
npm run build
npm run start
npm run lint
npx tsc --noEmit
npx tsx --test test/analytics-sample-baseline.test.ts
```

## Environment Variables (CLI Scripts)

The web app stores your Alchemy API key locally in IndexedDB. CLI scripts read `.env` at the project root:

```bash
ALCHEMY_KEY=your_alchemy_key
```

Run any script with:

```bash
npx tsx --env-file=.env scripts/<name>.mts
```

`probe-history.mts` also accepts `RPC_BASE` to point directly at a Base RPC (takes precedence over `ALCHEMY_KEY`).

## Project Structure

```text
app/
  page.tsx                        Annual Ledger home: API key/address setup, sync, year records
  ledger/[year]/
    page.tsx                      Ledger route (Suspense wrapper)
    ledger-view.tsx               Annual & monthly ledger detail UI
  analytics/[year]/
    page.tsx                      Analytics route (Suspense wrapper)
    analytics-view.tsx            Single-NFT Historical Analytics UI
  nft/
    page.tsx                      Single-NFT query entry, sync runner, cached NFT list
    token-id-form.tsx             Token ID + year selector form & isolated sync
    nft-header.tsx                NFT page header
    [tokenId]/
      page.tsx                    Single-NFT detail route
      nft-report-view.tsx         Renders cached single-NFT analytics report
  screener/
    page.tsx                      8-chain 48h live pool screener UI
  dev/
    dbtools/page.tsx              Local IndexedDB inspection & editing tools
    spike/page.tsx                Dev scratch page
  _components/
    app-header.tsx                Global 3-tab navigation header
    modal.tsx                     Generic modal
    nft-card.tsx                  NFT selector card + shared types
    version-warning.tsx           Schema-version mismatch banner
  support-modal.tsx               Support modal
  globals.css                     Theme tokens (light/dark)
lib/
  ledger/
    engine.ts                     Core engine: runLedger, runUnclaimed, Chain, LEDGER_VERSION
    discover.ts                   Enumerate owned sAERO token ids on Base
    compose.ts                    Merge per-NFT reports into a LedgerFile
  analytics/
    index.ts                      Independent single-NFT analytics computation & insights
  screener.ts                     8-chain live screener (exact VRM checkpoint integration)
  store.ts                        IndexedDB persistence (wallet ledger + isolated nft_snapshots)
  i18n.ts                         EN / ZH localization
  format.ts                       TokenAmount formatting, fmtUsdc, mergeBySymbol
  qr.ts                           Minimal QR encoder (byte mode, ECC L, v1-9)
  abis/                           Contract ABIs (ERC20, Gauge, Voter, VotingEscrow, VRM)
scripts/                          CLI tools (.mts / .ts)
test/
  analytics-sample-baseline.test.ts  Automated baseline verification for Analytics
  data/                           Real Ledger JSON sample(s)
  fixtures/                       Recorded RPC fixtures + expected outputs
```

## Pages

### `/` — Annual Ledger Home

- Stores the Alchemy API key and wallet address in IndexedDB (`meta` store).
- Sync flow:
  1. `openBaseChain` initializes the Base chain connection.
  2. `discoverOwned` enumerates owned sAERO token ids via `balanceOf` / `tokenOfOwnerByIndex`.
  3. `runLedger` computes the yearly report across all 8 chains with CU rate-limiting (`240 CU/s` default).
  4. `compose` merges per-NFT reports into a `LedgerFile`.
  5. `putSnapshot` saves the ledger; `putYear` records sync status and total USD.
- On load, stored snapshot versions are checked against `LEDGER_VERSION`. Any mismatch displays a schema-update banner with a one-click reset (`resetAll`).

### `/ledger/[year]` — Ledger Detail

- Reads the year's `LedgerFile` snapshot from IndexedDB (blocks rendering if `version !== LEDGER_VERSION`).
- Displays yearly rewards summary, portfolio APR, monthly reward trend, top tokens received, per-month NFT/pool/token breakdown, and a direct link to `/analytics/[year]`.

### `/analytics/[year]` — Historical Analytics

- Consumes the wallet's cached `LedgerFile` snapshot and runs `buildNftAnalyticsReport` (`lib/analytics/index.ts`) for each NFT.
- Classifies months (`pre_launch` / `inactive` / `partial` / `full`), distinguishes observation coverage vs. holding coverage, separates priced vs. unpriced rewards, and computes daily rewards, monthly/yearly APR, chain & pool allocation share, entry/exit, turnover, concentration (Top 1/3/5, HHI), and evidence-backed historical insights.

### `/nft` & `/nft/[tokenId]` — Single-NFT Inspector

- Enter any sAERO `tokenId` and calendar year on `/nft`.
- If a matching snapshot already exists in `nft_snapshots`, opens `/nft/[tokenId]?year=YYYY` immediately; otherwise syncs on `/nft` and appends the result to the local saved list.
- Detail pages (`/nft/[tokenId]`) are read-only renderers of cached snapshots.

### `/screener` — Live Pool Screener

- Read-only scan across all 8 chains (`base`, `op`, `arb`, `eth`, `ink`, `robinhood`, `arc`, `elysium`).
- Tiers pools by 48h total rewards (`>= $1,000` sorted by APR; `$100–$1,000` sorted by lowest voting power depth) and estimates 48h yield per 10k VP.

## Data Model & Versions

Exported from `lib/ledger/engine.ts` and `lib/analytics/index.ts`:

```ts
export const LEDGER_VERSION = 5 as const
export const UNCLAIMED_VERSION = 1 as const
export const ANALYTICS_SCHEMA_VERSION = 1 as const
```

- `LedgerFile`: `version`, `address?`, `year`, `generatedAt`, `coverage`, `nfts` (`NftOut[]`), `portfolio` (`Record<string, PortfolioMonth>`), `yearAccruedUsdc`, `aeroPriceToken`, `aeroPrice`, `aeroPriceTs`, `yearApr`, `unpricedTokens?`, `syncTs?`.
- `MonthOut`: `coarse`, `idlePower`, `assignedAvg`, `apr`, `lockedAvg`, `lockedFallback`, `poolCount`, `pools`, `totals`, `totalUsdc`, `windowStart?`, `windowEnd?`, `windowSecs?`, `principalUsd?`, `principalSource?`.
- `UnclaimedFile`: `version`, `generatedAt`, `coverage`, `nfts` (`UnclaimedNft[]`).

## IndexedDB (`lib/store.ts`)

Database name: `aero-allocate` (kept stable to preserve existing local user snapshots).

| Store | Key path | Purpose |
| --- | --- | --- |
| `meta` | `k` | `alchemyKey`, `currentAddress` |
| `years` | `year` | `YearRecord` (status, generatedAt, totalUsdc) |
| `snapshots` | `year` | `SnapshotRecord` (`{ year, data: LedgerFile }`) |
| `progress` | `id` | `ProgressRecord` (`id = "<year>|<chain>"`) |
| `nft_snapshots` | `id` | `NftSnapshotRecord` (isolated single-NFT cache, `id = "<tokenId>\|<year>"`) |

## CLI Scripts (`scripts/`)

| Script | Purpose | Example |
| --- | --- | --- |
| `build-ledger.mts` | Build a yearly ledger JSON (supports `--record` / `--replay`, `--chain`, `--month`, `--limit`) | `npx tsx --env-file=.env scripts/build-ledger.mts 0xAddr --year=2026 --tokenIds=30285` |
| `saero-holders.mts` | Inspect Base sAERO holder count, total locked AERO (permanent vs timed), concentration & buckets (`--top`, `--out`, `--cu`, `--no-nft-api`) | `npx tsx --env-file=.env scripts/saero-holders.mts` |
| `record-fixture.mts` | Record RPC fixture (`base` + `arc`, `FIX_TOKEN` default `30285`) | `npx tsx --env-file=.env scripts/record-fixture.mts` |
| `replay-fixture.mts` | Offline replay fixture verification (no key needed) | `npx tsx scripts/replay-fixture.mts` |
| `verify-math.mts` | Cross-check `runLedger` accrued totals vs `runUnclaimed` | `npx tsx --env-file=.env scripts/verify-math.mts` |
| `probe-history.mts` | Inspect raw VRM `userRewardPointHistory` for the newest ledger output | `npx tsx --env-file=.env scripts/probe-history.mts` |
| `sync-markets.ts` | Sync static market/pool seed data | `npx tsx scripts/sync-markets.ts` |

## Methodology Notes

- New sAERO protocol launch timestamp: `2026-10-21T00:00:00Z` (`LAUNCH_TS`). Months prior to launch are excluded from active trend comparisons; October 2026 is classified as a partial launch month.
- Calendar-year, 12 monthly buckets (`YYYY-01`–`YYYY-12`); rewards are attributed to the month of the accumulator checkpoint.
- USD values use spot prices at sync time via DefiLlama Coins API; tokens without price/decimals are tracked separately in `unpricedTokens` and never counted as `$0`.
- Months with fewer than 3 global checkpoints are flagged `coarse` (low resolution, not empty).
- Unofficial open-source tool, not affiliated with Aero.

## License

See [LICENSE](./LICENSE).
