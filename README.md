# Aero Allocate

**Reconstruct your yearly sAERO allocation ledger from public on-chain data.**

Aero Allocate is a browser-based, non-custodial analytics tool for Aero (Velodrome-style ve(3,3) DEX) voters. Paste an Alchemy API key and a wallet address, pick a year, and the app rebuilds a month-by-month ledger of where your sAERO voting power went — which pools you voted for, how much voting power was assigned vs. idle, and the fees and incentives those votes earned, valued in USD.

Everything is computed locally in your browser. No wallet connection, no signature, no server-side account, no data leaves your machine except the read-only RPC calls to Alchemy.

---

## Features

- **Yearly allocation ledger** — one snapshot per wallet per year, with monthly breakdowns.
- **Voting power attribution** — time-weighted `Assigned Avg` vs. `Idle Voting Power` for every month, derived from on-chain checkpoints.
- **Pool-level detail** — every gauge/pool you allocated to, with fees and incentives earned per token and per chain.
- **Reward valuation** — token amounts converted to USD using current prices; stablecoins are recognized directly.
- **Multi-chain support** — Base, Optimism, Arbitrum, Ethereum, Ink, Robinhood, Arc, and Elysium.
- **NFT-aware** — tracks each voting-escrow NFT (`tokenId`) separately, including held/claimed status and verification flags.
- **Monthly reward trend** — stacked fee vs. incentive bars, clickable to switch months.
- **Local-first storage** — API key, address, and snapshots live in IndexedDB in your browser only.
- **Resumable, cancellable sync** — live progress log, cancel anytime; interrupted syncs are cleared cleanly.
- **No wallet required** — read-only. Aero Allocate never asks you to sign or send a transaction.

---

## How it works

1. **Scan** — for the chosen address and year, the app discovers voting-escrow NFTs and their allocated gauges across supported chains.
2. **Timeline** — it reads global and per-user reward checkpoints to reconstruct voting power over time.
3. **Months** — for each month it computes assigned voting power, idle voting power, and per-pool fee/incentive shares.
4. **Price** — token amounts are converted to USD.
5. **Snapshot** — the finished ledger is stored locally and opened at `/ledger/<year>`.

Rewards are attributed to the **accumulator month** (the month in which the reward accumulator checkpoint falls), and USD values use **current prices** at sync time. Idle voting power is **time-weighted**. Months with fewer than three global checkpoints are flagged **Low precision** because weight attribution is imprecise.

---

## Getting started

### Requirements

- Node.js 20+
- An [Alchemy](https://www.alchemy.com) API key with access to the supported chains

### Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Usage

1. Paste your **Alchemy API key** and save it (stored only in this browser).
2. Enter a **wallet address** (`0x…`) and choose a **year**.
3. Click **Sync** and watch the progress log. You can cancel at any time.
4. When the sync finishes, open the year card to view the full ledger.
5. Use **Change address** to switch wallets — this clears synced data for the current address.

---

## What you'll see

- **Yearly Rewards** — total USD value of fees and incentives for the year.
- **Monthly Reward Trend** — stacked bars split into Fees and Incentives.
- **Allocation Details** — per-month, per-NFT breakdown:
  - Idle Voting Power and Assigned Avg
  - Pool Reward Ranking
  - Token Composition
  - Pool Details (fees, incentives, share)
  - Year Totals and Contract Total Unclaimed
- **Status badges** — `Held`, `Claimed` / `Unclaimed`, `Verified` / `Unverified`, and `SUSPECT` when on-chain data looks inconsistent.

---

## CLI scripts

The same ledger engine is available as a command-line tool for batch or offline use.

```bash
# Build a ledger JSON for an address and year
ALCHEMY_KEY=your_key node scripts/build-ledger.mjs 0xYourAddress --year=2026

# Optional flags: --chain=base --tokenIds=1,2 --gauge=0x.. --limit=N --probe-only
# Set DEBUG_RPC=1 to log individual RPC failures
```

Outputs are written to `scripts/data/`: the ledger as `ledger-<address>-<timestamp>.json`, and the index as `index.json` (overwritten on each run).

Other scripts:

- `scripts/check-engine.mts` — sanity-check the TypeScript ledger engine.
- `scripts/verify-math.mts` — verify reward math against known values. 本脚本只做解码交叉验证，不校验账本金额。

---

## Tech stack

- **Next.js 16** (App Router) + **React 19**
- **TypeScript**
- **Tailwind CSS 4**
- **viem** for on-chain reads
- **IndexedDB** for local persistence

---

## Privacy & security

- Your Alchemy API key and wallet address are stored **only in your browser's IndexedDB**.
- No backend, no analytics, no wallet connection, no transaction signing.
- All computation happens client-side; the only network traffic is read-only RPC calls to Alchemy.
- Aero Allocate is an **unofficial** tool built from public on-chain data and is not affiliated with Aero.

---

## Disclaimer

This tool is provided for informational purposes only. Reward figures are reconstructed from public on-chain data and may differ from official distributions due to checkpoint timing, price assumptions, or data availability. Always verify against the source contracts before relying on the numbers.

---

## License

See [LICENSE](./LICENSE).
