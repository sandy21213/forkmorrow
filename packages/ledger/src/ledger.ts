import { createHash } from 'node:crypto';
import { SOL_MINT } from '@forkmorrow/protocol-adapters';
import type {
  BalanceDiscrepancy,
  DeterministicLedgerEvent,
  LedgerOrderingKey,
  ReconciliationReport,
  WalletLedgerState,
} from './types.js';

export const RECONSTRUCTION_VERSION = '1.0.0';

/**
 * Deterministic comparator: network -> slot -> txIndex -> ixIndex -> innerIxIndex.
 * Never sorts by timestamp or signature lexicographically.
 */
export function compareLedgerOrder(a: LedgerOrderingKey, b: LedgerOrderingKey): number {
  if (a.network !== b.network) return a.network.localeCompare(b.network);
  if (a.slot !== b.slot) return a.slot - b.slot;
  if (a.txIndex !== b.txIndex) return a.txIndex - b.txIndex;
  if (a.ixIndex !== b.ixIndex) return a.ixIndex - b.ixIndex;
  return a.innerIxIndex - b.innerIxIndex;
}

export function sortLedgerEvents<T extends LedgerOrderingKey>(events: T[]): T[] {
  return [...events].sort(compareLedgerOrder);
}

/**
 * Computes a deterministic SHA-256 hash of wallet balances, positions, and liabilities.
 */
export function computeStateHash(
  balances: Record<string, string>,
  positions: Record<string, unknown> = {},
  liabilities: Record<string, string> = {}
): string {
  const sortedBalances = Object.keys(balances)
    .sort()
    .reduce<Record<string, string>>((acc, k) => {
      const val = BigInt(balances[k] ?? '0');
      if (val !== 0n) acc[k] = val.toString();
      return acc;
    }, {});

  const sortedLiabilities = Object.keys(liabilities)
    .sort()
    .reduce<Record<string, string>>((acc, k) => {
      const val = BigInt(liabilities[k] ?? '0');
      if (val !== 0n) acc[k] = val.toString();
      return acc;
    }, {});

  const canonical = JSON.stringify({
    v: RECONSTRUCTION_VERSION,
    balances: sortedBalances,
    positions,
    liabilities: sortedLiabilities,
  });

  return createHash('sha256').update(canonical).digest('hex');
}

export function createInitialLedgerState(
  walletAddress: string,
  network = 'mainnet-beta'
): WalletLedgerState {
  const balances: Record<string, string> = {};
  return {
    walletAddress,
    network,
    slot: 0,
    txIndex: 0,
    balances,
    externalInflows: {},
    externalOutflows: {},
    totalFeesLamports: '0',
    positions: {},
    liabilities: {},
    stateHash: computeStateHash(balances),
  };
}

/**
 * Applies a single deterministic event using exact BigInt arithmetic.
 * Never uses JS floating point. Rejects negative balances unless explicitly allowed as liability.
 */
export function applyLedgerEvent(
  state: WalletLedgerState,
  event: DeterministicLedgerEvent,
  options: { allowNegativeSolStart?: boolean } = {}
): WalletLedgerState {
  const nextBalances = { ...state.balances };
  const nextInflows = { ...state.externalInflows };
  const nextOutflows = { ...state.externalOutflows };
  let totalFees = BigInt(state.totalFeesLamports);

  const amount = BigInt(event.amountBase);
  if (amount < 0n) {
    throw new Error(`Ledger event ${event.id} has negative amountBase: ${event.amountBase}`);
  }

  // Failed transactions still pay fees, but do not transfer assets
  if (!event.succeeded && event.direction !== 'FEE') {
    return {
      ...state,
      slot: Math.max(state.slot, event.slot),
      txIndex: event.txIndex,
      stateHash: computeStateHash(nextBalances, state.positions, state.liabilities),
    };
  }

  const current = BigInt(nextBalances[event.mintAddress] ?? '0');

  if (event.direction === 'INFLOW') {
    nextBalances[event.mintAddress] = (current + amount).toString();
    if (event.isExternalFlow) {
      nextInflows[event.mintAddress] = (
        BigInt(nextInflows[event.mintAddress] ?? '0') + amount
      ).toString();
    }
  } else if (event.direction === 'OUTFLOW') {
    const updated = current - amount;
    if (updated < 0n && !options.allowNegativeSolStart) {
      throw new Error(
        `Insufficient balance for ${event.mintAddress} at slot ${event.slot}: have ${current}, need ${amount}`
      );
    }
    nextBalances[event.mintAddress] = updated.toString();
    if (event.isExternalFlow) {
      nextOutflows[event.mintAddress] = (
        BigInt(nextOutflows[event.mintAddress] ?? '0') + amount
      ).toString();
    }
  } else if (event.direction === 'FEE') {
    const solCurrent = BigInt(nextBalances[SOL_MINT] ?? '0');
    const updated = solCurrent - amount;
    if (updated < 0n && !options.allowNegativeSolStart) {
      throw new Error(
        `Insufficient SOL for fee at slot ${event.slot}: have ${solCurrent}, fee ${amount}`
      );
    }
    nextBalances[SOL_MINT] = updated.toString();
    totalFees += amount;
  }

  return {
    ...state,
    slot: Math.max(state.slot, event.slot),
    txIndex: event.txIndex,
    balances: nextBalances,
    externalInflows: nextInflows,
    externalOutflows: nextOutflows,
    totalFeesLamports: totalFees.toString(),
    stateHash: computeStateHash(nextBalances, state.positions, state.liabilities),
  };
}

export function replayLedgerEvents(
  walletAddress: string,
  events: DeterministicLedgerEvent[],
  network = 'mainnet-beta',
  options: { allowNegativeSolStart?: boolean } = {}
): { finalState: WalletLedgerState; checkpoints: WalletLedgerState[] } {
  const ordered = sortLedgerEvents(events);
  let state = createInitialLedgerState(walletAddress, network);
  const checkpoints: WalletLedgerState[] = [];

  for (const ev of ordered) {
    state = applyLedgerEvent(state, ev, options);
    checkpoints.push(state);
  }

  return { finalState: state, checkpoints };
}

/**
 * Backward reconstruction from a verified later balance snapshot.
 * Reverses inflows/outflows/fees in reverse ledger order to verify consistency.
 */
export function reconstructBackward(
  laterState: WalletLedgerState,
  events: DeterministicLedgerEvent[]
): WalletLedgerState {
  const reverseOrdered = sortLedgerEvents(events).reverse();
  const balances = { ...laterState.balances };

  for (const ev of reverseOrdered) {
    if (!ev.succeeded && ev.direction !== 'FEE') continue;
    const amount = BigInt(ev.amountBase);
    if (ev.direction === 'INFLOW') {
      const cur = BigInt(balances[ev.mintAddress] ?? '0');
      balances[ev.mintAddress] = (cur - amount).toString();
    } else if (ev.direction === 'OUTFLOW') {
      const cur = BigInt(balances[ev.mintAddress] ?? '0');
      balances[ev.mintAddress] = (cur + amount).toString();
    } else if (ev.direction === 'FEE') {
      const cur = BigInt(balances[SOL_MINT] ?? '0');
      balances[SOL_MINT] = (cur + amount).toString();
    }
  }

  return {
    ...laterState,
    slot: 0,
    txIndex: 0,
    balances,
    stateHash: computeStateHash(balances, laterState.positions, laterState.liabilities),
  };
}

/**
 * Compares reconstructed balances against authoritative onchain balances.
 * Never inserts artificial adjustments to force reconciliation.
 */
export function reconcileState(
  reconstructed: WalletLedgerState,
  authoritativeBalances: Record<string, string>,
  slot: number
): ReconciliationReport {
  const allMints = new Set([
    ...Object.keys(reconstructed.balances),
    ...Object.keys(authoritativeBalances),
  ]);

  const discrepancies: BalanceDiscrepancy[] = [];
  let matchedMints = 0;

  for (const mint of allMints) {
    const rec = BigInt(reconstructed.balances[mint] ?? '0');
    const auth = BigInt(authoritativeBalances[mint] ?? '0');
    if (rec === auth) {
      matchedMints++;
    } else {
      discrepancies.push({
        mintAddress: mint,
        reconstructedBase: rec.toString(),
        authoritativeBase: auth.toString(),
        deltaBase: (auth - rec).toString(),
        reason:
          rec === 0n && auth > 0n
            ? 'Missing historical inflow or unindexed pre-cursor history'
            : 'Balance mismatch between reconstructed ledger and authoritative state',
      });
    }
  }

  return {
    walletAddress: reconstructed.walletAddress,
    slot,
    status: discrepancies.length === 0 ? 'RECONCILED' : 'DISCREPANCY_DETECTED',
    matchedMints,
    discrepancies,
    checkedAt: new Date().toISOString(),
  };
}
