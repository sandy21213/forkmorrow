# Forkmorrow

**If I changed this transaction, what would happen next?**

Forkmorrow is an interactive, read-only Solana counterfactual timeline explorer, multi-wallet workspace, and Blind Replay platform. Connect a Solana wallet (or watch any public address, or start immediately in the guest example) to inspect historical transactions, change a past swap or decision, and trace the exact downstream consequences across your wallet's timeline.

Market data powered by [CoinGecko](https://www.coingecko.com/en/api).

---

## Main Features & Usefulness

- **The Fork Atlas**: A signature interactive diagram that draws your recorded transaction history as a solid path, splits at the decision you change, and aligns both timelines to the exact same later date—showing whether a downstream trade executes, resizes, stays on hold, or hits a balance shortfall (`Needed`, `Available`, `Short by`).
- **Custom Decision Editor**: Go beyond "Skip" or "Buy half." Enter any custom token amount or percentage (`0%`, `25%`, `50%`, `75%`, `100%`, or `% of holdings` when server-verified historical balances exist) using exact integer base-unit arithmetic (`BigInt`) and preview execution assumptions before saving.
- **Interactive Downstream Conflict Resolution**: Choose *"Ask me when a later trade can't happen"* to pause at the first incompatible future transaction, inspect why it broke, and decide whether to sell what remains, enter another amount, skip that trade, or stop and compare.
- **Multi-Wallet Workspace**: Organize multiple Solana addresses with private nicknames (`Main`, `Trading`, `Vault`), separate your active signing wallet from your account identity and viewed wallet, watch read-only public addresses without signing, and compare cross-wallet activity with snapshot-compatibility guards.
- **Multiverse Library & Side-by-Side Compare**: Reopen saved stories with branch sketches and outcome labels, switch between `Explore`, `Timeline`, and `Compare` views, and share reloadable deep links while keeping private wallet addresses and balances masked when shared.
- **Blind Replay**: Test your market judgment on historical cutoff scenarios with Outcomes concealed until you commit your decision, complete with decision-time CoinGecko price & pool liquidity context and friend challenges.
- **Light & Dark Editorial Themes**: Purpose-built, flat-color (zero-gradient) Light ("editorial atlas") and Dark ("timeline instrument") themes that respect System / Light / Dark preferences.

---

## Screenshots

### Fork Atlas — Before Reveal (Light Mode)
![Fork Atlas Before Reveal in Light Mode](docs/screenshots/fork-atlas-light.png)

### Fork Atlas — Revealed Consequence (Dark Mode)
![Fork Atlas After Reveal in Dark Mode](docs/screenshots/fork-atlas-revealed-dark.png)

### Multiverse Library
![Multiverse Library with Branch Sketches](docs/screenshots/multiverse-library.png)

### Open Universe — Explore View
![Open Universe Explore View](docs/screenshots/open-universe-explore.png)

---

## How CoinGecko API is Used

Forkmorrow uses the CoinGecko API (`packages/coingecko` and `packages/valuation`) as its mint-keyed market and historical valuation layer, with visible attribution wherever CoinGecko prices or USD estimates are displayed:

- **Mint-Keyed Solana Token Metadata & Decimals**: Queries `/onchain/networks/solana/tokens/{mint}` (and GeckoTerminal public fallback when no Pro key is configured) to resolve verified symbols, names, decimals, FDV, 24h volume, and top pool addresses directly by SPL mint address.
- **Batch Spot Pricing**: Fetches up to 30 Solana token prices per call via `/onchain/simple/networks/solana/token_price/{mints}` for wallet overviews and timeline summaries.
- **Pool Liquidity Discovery**: Queries `/onchain/networks/solana/tokens/{mint}/pools` to surface pool reserves, DEX slugs, and 24h volume for swap modeling and Blind Replay context.
- **No-Look-Ahead Historical OHLCV**: Queries `/onchain/networks/solana/tokens/{mint}/ohlcv/{timeframe}` with `before_timestamp` cutoffs and strict timestamp filtering so simulations never leak future price information into past decisions.
- **Resilience & Quota Safety**: Implements per-endpoint TTL caching, negative caching on `404` responses, in-flight request deduplication, sliding-window rate-limit throttling, exponential backoff on `429` responses, and a circuit breaker.

---

## How Solana is Used

Forkmorrow is strictly **read-only** with respect to your real wallet—it never builds, signs, or broadcasts onchain transactions:

- **Archival Ingestion & Protocol Decoding**: Reads finalized Solana transaction history through Helius (`getTransactionsForAddress`) and standard archival RPC adapters (`packages/solana`, `packages/protocol-adapters`), decoding SPL Token movements, Jupiter, Raydium, Orca, and Pump.fun swaps, plus exact instruction positions inside multi-swap transactions.
- **Deterministic Base-Unit Ledger**: Converts every instruction into an event-sourced ledger (`packages/ledger`, `packages/reconstruction`) using `BigInt` base units, verified mint decimals, actual fee-payer accounting (including sponsored fees), and original onchain success/failure status.
- **Automatic Bounded History Recovery**: When a selected swap lacks an established opening balance, the backend automatically walks earlier history within bounded limits, reconciles checkpoints against observed pre/post balances, and persists durable, resumable fork operations.
- **Wallet Standard Authentication & Multi-Wallet Linking**: Connects to browser Solana wallets via Wallet Standard (`@solana/wallet-adapter-*`) and verifies Ed25519 message signatures server-side for sign-in and secondary wallet linking, while keeping `Watch a public address` completely signature-free.

---

## What Was Built From 1 Dec Onwards

- **The Fork Atlas & Editorial Redesign**: Built the shared `ForkAtlasDiagram` and `RealityExplorer` components used at three scales across the homepage hero, Multiverse library sketches, and full open-universe workspace, alongside a flat-color Light/Dark theme system (`ThemeProvider` + semantic CSS tokens).
- **Reveal-Gated Guided Demo & Stable Reality Identity**: Unified homepage and `/demo` scenario state (`reality-layout.ts`) so `Strict`, `Hold`, and `Skip` realities, `reveal=0/1` gating, and browser Back/refresh navigation stay synchronized without spoiling unrevealed consequences.
- **Multi-Wallet Workspace & Trustworthy Snapshot Aggregation**: Added multi-wallet management (`/app/wallets`) separating active signer, authenticated account, and viewed wallet; enforced common-cutoff snapshot compatibility and mint-grouped activity deduplication so mismatched snapshots never produce misleading combined totals.
- **Custom Decision Editor & Conflict Resolver**: Implemented exact decimal/base-unit decision editing (`DecisionEditorModal`), stale-preview invalidation, server-authoritative `holdingsVerified` checks, and interactive downstream conflict resolution (`ConflictResolverPanel`) across both personal timelines and the public demo.
- **Automatic History Recovery & Durable Fork Operations**: Separated browsing pagination from fork preparation, added bounded multi-page recovery in `starting-state.ts`, and persisted resumable preparation jobs that survive page refreshes.
- **Privacy-Preserving Sharing, Failed Tx & Multi-Swap Identity**: Prevented derivative copies from unmasking a source owner's hidden wallet data, preserved onchain failed transactions with single fee attribution, and carried exact `(signature, instructionIndex, innerIndex)` event identities end to end.
- **CoinGecko Attribution & Automated Verification**: Added direct clickable CoinGecko attribution across all valuation and market-data surfaces and expanded automated coverage to 75+ Vitest tests plus Playwright mobile/desktop browser regressions.

---

## Setup Steps

### Prerequisites

- **Node.js** `20+`
- **pnpm** `9+` (`corepack enable`)
- **PostgreSQL** (Neon or local Postgres)

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` (never commit `.env.local` or real secrets):

```bash
cp .env.example .env.local
```

Fill in at minimum:
- `DATABASE_URL` and `DIRECT_URL` (PostgreSQL connection strings)
- `AUTH_SECRET` (random secret string for session/challenge signing)
- Optional: `COINGECKO_API_KEY` (falls back to CoinGecko/GeckoTerminal public endpoints when omitted)
- Optional: `HELIUS_API_KEY` / `SOLANA_RPC_URL` (for live wallet history ingestion)

### 3. Prepare the database

```bash
pnpm --filter @forkmorrow/database db:generate
pnpm --filter @forkmorrow/database db:push
pnpm --filter @forkmorrow/database db:seed
```

### 4. Run locally

```bash
pnpm dev
```

- **Web App**: `http://localhost:3000` (Guest demo at `/demo`, Wallets at `/app/wallets`, Multiverse at `/app/multiverse`)
- **Backend API**: `http://localhost:4000` (OpenAPI spec at `/api/v1/openapi.json`)
- **SVM Engine**: `http://localhost:4001`

### 5. Verify tests, types, and production build

```bash
pnpm typecheck
pnpm test
pnpm build
```
