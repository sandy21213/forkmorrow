export interface LedgerOrderingKey {
  network: string;
  slot: number;
  txIndex: number;
  ixIndex: number;
  innerIxIndex: number;
}

export type LedgerEventDirection = 'INFLOW' | 'OUTFLOW' | 'FEE' | 'NEUTRAL';

export interface DeterministicLedgerEvent extends LedgerOrderingKey {
  id: string;
  signature: string;
  blockTime: number | null;
  eventType: string;
  mintAddress: string;
  decimals: number;
  amountBase: string; // unsigned BigInt string
  direction: LedgerEventDirection;
  isExternalFlow: boolean;
  protocolSlug: string;
  succeeded: boolean;
  evidenceLevel: 'VERIFIED_HISTORICAL_STATE';
  metadata?: Record<string, unknown>;
}

export interface WalletLedgerState {
  walletAddress: string;
  network: string;
  slot: number;
  txIndex: number;
  balances: Record<string, string>; // mintAddress -> BigInt string
  externalInflows: Record<string, string>; // mintAddress -> BigInt string
  externalOutflows: Record<string, string>; // mintAddress -> BigInt string
  totalFeesLamports: string; // BigInt string
  positions: Record<string, unknown>;
  liabilities: Record<string, string>;
  stateHash: string;
}

export interface BalanceDiscrepancy {
  mintAddress: string;
  reconstructedBase: string;
  authoritativeBase: string;
  deltaBase: string; // authoritative - reconstructed
  reason: string;
}

export interface ReconciliationReport {
  walletAddress: string;
  slot: number;
  status: 'RECONCILED' | 'DISCREPANCY_DETECTED';
  matchedMints: number;
  discrepancies: BalanceDiscrepancy[];
  checkedAt: string;
}
