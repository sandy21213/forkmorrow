import type { RawSolanaTransaction } from '@forkmorrow/solana';

export type SupportLevel = 'FULL' | 'PARTIAL' | 'OBSERVABLE_ONLY' | 'UNSUPPORTED';

export interface ProtocolCompatibility {
  slug: string;
  name: string;
  category: string;
  programIds: string[];
  adapterVersion: string;
  decodeSupport: SupportLevel;
  counterfactualSupport: SupportLevel;
  historicalStateSupport: SupportLevel;
  notes: string;
}

export interface DecodedAssetDelta {
  mint: string;
  deltaBase: string; // signed BigInt string
  decimals: number;
  direction: 'INFLOW' | 'OUTFLOW';
  isExternalFlow: boolean;
}

export interface DecodedInstructionEvent {
  eventIdentity?: string;
  succeeded?: boolean;
  attributionStatus?: 'ATTRIBUTED' | 'UNATTRIBUTABLE_MULTI_SWAP';
  unsupportedReason?: string;
  protocolSlug: string;
  adapterVersion: string;
  actionType: string;
  summary: string;
  programId: string;
  ixIndex: number;
  innerIxIndex: number;
  deltas: DecodedAssetDelta[];
  isSupportedForCounterfactual: boolean;
  metadata?: Record<string, unknown>;
}

export interface ProtocolAdapter {
  readonly compatibility: ProtocolCompatibility;
  canDecode(programIds: string[]): boolean;
  decodeTransaction(
    tx: RawSolanaTransaction,
    walletAddress: string
  ): DecodedInstructionEvent[];
}
