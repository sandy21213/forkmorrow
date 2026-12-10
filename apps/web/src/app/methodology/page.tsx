import { StaticPublicPage } from '@/components/StaticPublicPage';

export default function MethodologyPage() {
  return (
    <StaticPublicPage
      title="Reconstruction & Simulation Methodology"
      subtitle="Strict separation between verified blockchain state, SVM execution, and market modeling."
      sections={[
        {
          heading: 'Integer & Fixed-Precision Arithmetic',
          body: 'All onchain lamports and SPL/Token-2022 base units use arbitrary-precision BigInt arithmetic. Fiat valuations use fixed-precision Decimal arithmetic. Standard IEEE-754 floating point is never used for authoritative ledger balances.',
        },
        {
          heading: 'Three Evidence Levels',
          body: 'VERIFIED_HISTORICAL_STATE represents finalized Solana records. HISTORICALLY_EXECUTED_SIMULATION represents counterfactuals executed against historical account snapshots and ELF binaries. MARKET_BASED_SIMULATION uses AMM math and CoinGecko OHLCV when historical account archives are unavailable.',
        },
        {
          heading: 'External Capital Flow Separation',
          body: 'Deposits and withdrawals are tracked separately from realized and unrealized trading outcomes so external inflows are never miscounted as investment profit.',
        },
      ]}
    />
  );
}
