import { StaticPublicPage } from '@/components/StaticPublicPage';

export default function HowItWorksPage() {
  return (
    <StaticPublicPage
      title="How Forkmorrow Works"
      subtitle="Revisit. Fork. Explore. Learn. Share."
      sections={[
        {
          heading: '1. Deterministic Wallet Reconstruction',
          body: 'Forkmorrow ingests finalized Solana mainnet transactions across your wallet and associated token accounts, orders them by (network, slot, txIndex, ixIndex, innerIxIndex), and computes BigInt balances with SHA-256 checkpoints.',
        },
        {
          heading: '2. Causal Dependency Graph & Forking',
          body: 'When you skip, resize, or replace a historical swap, Forkmorrow walks the chronological dependency DAG and re-evaluates every downstream event using your chosen continuation policy (Strict, Proportional, Intent-Based, Hold After Fork, or Manual).',
        },
        {
          heading: '3. CoinGecko Long-Tail Valuation',
          body: 'Every token is identified strictly by Solana mint address. Historical valuations respect decision cutoffs to prevent look-ahead bias and explicitly flag unavailable data rather than fabricating prices.',
        },
      ]}
    />
  );
}
