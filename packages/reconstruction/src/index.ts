import { createHash } from 'node:crypto';
export * from './starting-state.js';
import type {
  DiscoveredWalletAccounts,
  RawSolanaTransaction,
  SolanaArchivalProvider,
} from '@forkmorrow/solana';
import {
  ProtocolAdapterRegistry,
  SOL_MINT,
  type DecodedInstructionEvent,
} from '@forkmorrow/protocol-adapters';
import {
  applyLedgerEvent,
  createInitialLedgerState,
  reconcileState,
  reconstructBackward,
  sortLedgerEvents,
  type DeterministicLedgerEvent,
  type ReconciliationReport,
  type WalletLedgerState,
} from '@forkmorrow/ledger';

export interface ReconstructedTransactionRecord {
  raw: RawSolanaTransaction;
  feePayer: string | null;
  decodedEvents: DecodedInstructionEvent[];
  ledgerEvents: DeterministicLedgerEvent[];
  payloadHash: string;
  isCounterfactualSupported: boolean;
  unsupportedReason: string | null;
}

export interface HistoryWindowScope {
  loadedCount: number;
  hasMore: boolean;
  nextCursor: string | null;
  earliestSlot: number | null;
  latestSlot: number | null;
  earliestBlockTime: number | null;
  latestBlockTime: number | null;
}

export interface StartingStateAssessment {
  startingStateComplete: boolean;
  startingBalancesBeforeWindow: Record<string, string>;
  missingPreWindowMints: string[];
  reason: string;
}

export interface WalletReconstructionOutput {
  walletAddress: string;
  network: string;
  discoveredAccounts: DiscoveredWalletAccounts;
  historyWindow: HistoryWindowScope;
  startingState: StartingStateAssessment;
  transactions: ReconstructedTransactionRecord[];
  finalState: WalletLedgerState;
  checkpoints: WalletLedgerState[];
  reconciliation: ReconciliationReport;
  matchedAssetRatioPct: number;
  warnings: string[];
}

export class WalletReconstructionService {
  constructor(
    private readonly archivalProvider: SolanaArchivalProvider,
    private readonly fallbackProvider: SolanaArchivalProvider,
    private readonly registry = new ProtocolAdapterRegistry()
  ) {}

  async reconstructWallet(
    walletAddress: string,
    options: { maxTransactions?: number; cursorToken?: string; network?: string } = {}
  ): Promise<WalletReconstructionOutput> {
    const network = options.network ?? 'mainnet-beta';
    const maxTransactions = Math.min(options.maxTransactions ?? 25, 100);
    const warnings: string[] = [];

    // 1. Discover current accounts (SOL, SPL, Token-2022, Stake)
    const discoveredAccounts = await this.archivalProvider.discoverWalletAccounts(walletAddress);

    // 2. Paginate raw transactions within the scoped window
    const rawTransactions: RawSolanaTransaction[] = [];
    let cursorToken: string | undefined = options.cursorToken;
    let hasMore = true;

    while (hasMore && rawTransactions.length < maxTransactions) {
      let page;
      try {
        page = await this.archivalProvider.fetchTransactions(walletAddress, {
          limit: Math.min(50, maxTransactions - rawTransactions.length),
          cursorToken,
          sortOrder: 'asc',
        });
      } catch (err) {
        warnings.push(
          `Primary archival provider failed (${err instanceof Error ? err.message : String(err)}); falling back to standard RPC.`
        );
        page = await this.fallbackProvider.fetchTransactions(walletAddress, {
          limit: Math.min(25, maxTransactions - rawTransactions.length),
          cursorToken,
          sortOrder: 'asc',
        });
      }

      rawTransactions.push(...page.transactions);
      cursorToken = page.nextCursor;
      hasMore = page.hasMore && Boolean(cursorToken);
      if (page.transactions.length === 0) break;
    }

    if (hasMore) {
      warnings.push(
        `Showing ${rawTransactions.length} transactions in this window; older or additional history exists and can be loaded with pagination.`
      );
    }

    // 3. Decode each transaction into deterministic ledger events
    const records: ReconstructedTransactionRecord[] = [];
    const allLedgerEvents: DeterministicLedgerEvent[] = [];

    for (const tx of rawTransactions) {
      const decodedEvents = this.registry.decodeTransaction(tx, walletAddress);
      const txLedgerEvents: DeterministicLedgerEvent[] = [];

      const feePayer = tx.accountKeys[0]?.pubkey ?? null;
      const isFeePayer = feePayer === walletAddress;
      if (isFeePayer && BigInt(tx.feeLamports) > 0n) {
        txLedgerEvents.push({
          id: `${tx.signature}:fee`,
          signature: tx.signature,
          network,
          slot: tx.slot,
          txIndex: tx.txIndex,
          ixIndex: -1,
          innerIxIndex: -1,
          blockTime: tx.blockTime,
          eventType: 'NETWORK_FEE',
          mintAddress: SOL_MINT,
          decimals: 9,
          amountBase: tx.feeLamports,
          direction: 'FEE',
          isExternalFlow: false,
          protocolSlug: 'system-program',
          succeeded: tx.succeeded,
          evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
        });
      }

      for (const ev of decodedEvents) {
        if (!ev.eventIdentity) {
          ev.eventIdentity = `${tx.signature}:${ev.ixIndex}:${ev.innerIxIndex}`;
        }
        ev.succeeded = tx.succeeded;
        if (!tx.succeeded) continue;
        ev.deltas.forEach((delta, idx) => {
          const absAmount =
            BigInt(delta.deltaBase) < 0n ? (-BigInt(delta.deltaBase)).toString() : delta.deltaBase;
          txLedgerEvents.push({
            id: `${ev.eventIdentity}:${idx}`,
            signature: tx.signature,
            network,
            slot: tx.slot,
            txIndex: tx.txIndex,
            ixIndex: ev.ixIndex,
            innerIxIndex: ev.innerIxIndex,
            blockTime: tx.blockTime,
            eventType: ev.actionType,
            mintAddress: delta.mint,
            decimals: delta.decimals,
            amountBase: absAmount,
            direction: delta.direction,
            isExternalFlow: delta.isExternalFlow,
            protocolSlug: ev.protocolSlug,
            succeeded: tx.succeeded,
            evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
            metadata: ev.metadata,
          });
        });
      }

      const supportedEv = decodedEvents.find(
        (ev) =>
          tx.succeeded &&
          ev.isSupportedForCounterfactual &&
          ev.actionType.includes('SWAP') &&
          ev.deltas.some((d) => d.direction === 'OUTFLOW') &&
          ev.deltas.some((d) => d.direction === 'INFLOW')
      );
      const primary = decodedEvents[0];
      const hasSwapDeltas = Boolean(supportedEv);

      let unsupportedReason: string | null = null;
      if (!hasSwapDeltas) {
        if (!tx.succeeded) {
          unsupportedReason = 'Failed transactions did not move tokens (fee deducted once to fee payer) and cannot be forked into an alternate swap.';
        } else if (primary?.actionType.startsWith('EXTERNAL_')) {
          unsupportedReason = 'External deposits and transfers are kept fixed so capital flows are not confused with trades.';
        } else {
          unsupportedReason = 'Only finalized swaps with identifiable input and output balances can be forked right now.';
        }
      }

      const payloadHash = createHash('sha256').update(JSON.stringify(tx)).digest('hex');

      records.push({
        raw: tx,
        feePayer,
        decodedEvents,
        ledgerEvents: txLedgerEvents,
        payloadHash,
        isCounterfactualSupported: hasSwapDeltas,
        unsupportedReason,
      });
      allLedgerEvents.push(...txLedgerEvents);
    }

    // 4. Deterministic replay from initial state
    const orderedEvents = sortLedgerEvents(allLedgerEvents);
    let state = createInitialLedgerState(walletAddress, network);
    const checkpoints: WalletLedgerState[] = [];

    for (const ev of orderedEvents) {
      state = applyLedgerEvent(state, ev, { allowNegativeSolStart: true });
      checkpoints.push(state);
    }

    // 5. Reconcile against authoritative discovered balances
    const authoritativeBalances: Record<string, string> = {
      [SOL_MINT]: discoveredAccounts.solLamports,
    };
    for (const ta of discoveredAccounts.tokenAccounts) {
      const prev = BigInt(authoritativeBalances[ta.mint] ?? '0');
      authoritativeBalances[ta.mint] = (prev + BigInt(ta.amountBase)).toString();
    }

    const reconciliation = reconcileState(state, authoritativeBalances, state.slot);
    const totalMints = Object.keys(authoritativeBalances).length;
    const matchedAssetRatioPct =
      totalMints === 0
        ? 100
        : Math.round((reconciliation.matchedMints / totalMints) * 10000) / 100;

    // 6. Assess starting state immediately before the loaded window
    const backwardState = reconstructBackward(
      { ...state, balances: { ...authoritativeBalances } },
      orderedEvents
    );
    const startingBalancesBeforeWindow: Record<string, string> = {};
    const missingPreWindowMints: string[] = [];
    for (const [mint, balStr] of Object.entries(backwardState.balances)) {
      const bal = BigInt(balStr);
      if (bal > 0n) {
        startingBalancesBeforeWindow[mint] = bal.toString();
      } else if (bal < 0n) {
        missingPreWindowMints.push(mint);
      }
    }

    const startingStateComplete = !hasMore && missingPreWindowMints.length === 0;
    const startingState: StartingStateAssessment = {
      startingStateComplete,
      startingBalancesBeforeWindow,
      missingPreWindowMints,
      reason: startingStateComplete
        ? 'Starting balances before the loaded window were verified by backward reconstruction.'
        : hasMore
          ? 'Additional earlier transactions exist outside this window; starting balances are scoped to the loaded window.'
          : 'Some pre-window inflows could not be verified from available records.',
    };

    const slots = rawTransactions.map((t) => t.slot);
    const times = rawTransactions.map((t) => t.blockTime).filter((t): t is number => t !== null);

    return {
      walletAddress,
      network,
      discoveredAccounts,
      historyWindow: {
        loadedCount: rawTransactions.length,
        hasMore,
        nextCursor: cursorToken ?? null,
        earliestSlot: slots.length > 0 ? Math.min(...slots) : null,
        latestSlot: slots.length > 0 ? Math.max(...slots) : null,
        earliestBlockTime: times.length > 0 ? Math.min(...times) : null,
        latestBlockTime: times.length > 0 ? Math.max(...times) : null,
      },
      startingState,
      transactions: records,
      finalState: state,
      checkpoints,
      reconciliation,
      matchedAssetRatioPct,
      warnings,
    };
  }
}
