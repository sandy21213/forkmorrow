import { Decimal } from 'decimal.js';
import type { DeterministicLedgerEvent } from '@forkmorrow/ledger';

export interface DecisionDnaProfile {
  totalVerifiedTransactions: number;
  distinctTokensInteracted: number;
  distinctProtocolsUsed: number;
  totalNetworkFeesSol: string;
  activeDaysCount: number;
  swapCount: number;
  externalTransferCount: number;
  failedTransactionCount: number;
  topProtocols: Array<{ protocolSlug: string; count: number }>;
  observableNotes: string[];
}

/**
 * Computes observable onchain behavioral metrics without inferring emotions or intent.
 */
export function computeDecisionDna(events: DeterministicLedgerEvent[]): DecisionDnaProfile {
  const txSignatures = new Set<string>();
  const failedTxs = new Set<string>();
  const tokens = new Set<string>();
  const protocols = new Map<string, number>();
  const activeDays = new Set<string>();
  let totalFeesLamports = 0n;
  let swapCount = 0;
  let externalTransferCount = 0;

  for (const ev of events) {
    txSignatures.add(ev.signature);
    if (!ev.succeeded) failedTxs.add(ev.signature);
    tokens.add(ev.mintAddress);
    if (ev.protocolSlug && ev.direction !== 'FEE') {
      protocols.set(ev.protocolSlug, (protocols.get(ev.protocolSlug) ?? 0) + 1);
    }
    if (ev.blockTime) {
      activeDays.add(new Date(ev.blockTime * 1000).toISOString().slice(0, 10));
    }
    if (ev.direction === 'FEE') {
      totalFeesLamports += BigInt(ev.amountBase);
    }
    if (ev.eventType.includes('SWAP')) swapCount++;
    if (ev.isExternalFlow) externalTransferCount++;
  }

  const totalFeesSol = new Decimal(totalFeesLamports.toString()).div(1_000_000_000).toFixed(6);
  const topProtocols = Array.from(protocols.entries())
    .map(([protocolSlug, count]) => ({ protocolSlug, count }))
    .sort((a, b) => b.count - a.count);

  const observableNotes: string[] = [];
  if (txSignatures.size > 0) {
    observableNotes.push(
      `Observed ${txSignatures.size} finalized transactions across ${activeDays.size || 1} active day(s).`
    );
  }
  if (tokens.size > 0) {
    observableNotes.push(`Interacted with ${tokens.size} distinct mint address(es).`);
  }
  if (failedTxs.size > 0) {
    observableNotes.push(`${failedTxs.size} transaction(s) failed onchain but still incurred network fees.`);
  }

  return {
    totalVerifiedTransactions: txSignatures.size,
    distinctTokensInteracted: tokens.size,
    distinctProtocolsUsed: protocols.size,
    totalNetworkFeesSol: totalFeesSol,
    activeDaysCount: activeDays.size,
    swapCount,
    externalTransferCount,
    failedTransactionCount: failedTxs.size,
    topProtocols,
    observableNotes,
  };
}
