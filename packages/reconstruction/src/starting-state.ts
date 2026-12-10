import type { RawSolanaTransaction, SolanaArchivalProvider } from '@forkmorrow/solana';
import { ProtocolAdapterRegistry, SOL_MINT } from '@forkmorrow/protocol-adapters';

export interface ForkStartingStateInput {
  walletAddress: string;
  initialTransactions: RawSolanaTransaction[];
  targetSignature?: string;
  targetEventIdentity?: string;
  /** Optional known verified checkpoint balances right before initialTransactions[0] */
  knownCheckpointBalances?: Record<string, string> | null;
  knownCheckpointSlot?: number | null;
  archivalProvider?: SolanaArchivalProvider;
  fallbackProvider?: SolanaArchivalProvider;
  registry?: ProtocolAdapterRegistry;
  maxBackfillPages?: number;
  maxElapsedMs?: number;
  pageTimeoutMs?: number;
  onProgress?: (info: { stage: string; pagesChecked: number; txCount: number }) => void | Promise<void>;
}

export type StartingStateErrorCode =
  | 'UNSUPPORTED_ATTRIBUTION'
  | 'FAILED_ONCHAIN_EVENT'
  | 'INSUFFICIENT_HISTORY'
  | 'REPEATED_PROVIDER_CURSOR'
  | 'CONTRADICTORY_BALANCES'
  | 'PROVIDER_TRANSIENT_ERROR';

export interface ResolvedForkEvent {
  slot: number;
  txIndex: number;
  blockTime: number | null;
  signature: string;
  eventIdentity: string;
  succeeded: boolean;
  feePayer: string | null;
  actionType: string;
  protocolSlug: string;
  inputs: Record<string, string>;
  outputs: Record<string, string>;
  decimalsByMint: Record<string, number>;
  feeLamports: bigint;
  notes: string;
  isSupportedForCounterfactual: boolean;
  unsupportedReason?: string;
}

export interface ForkStartingStateResult {
  ok: boolean;
  errorCode?: StartingStateErrorCode;
  errorMessage?: string;
  missingMints?: string[];
  startingBalances: Record<string, string>;
  startingStateSource: 'VERIFIED_CHECKPOINT' | 'TX_PRE_BALANCES' | 'BACKFILLED_HISTORY';
  coveredWindow: {
    txCount: number;
    earliestSlot: number | null;
    latestSlot: number | null;
    backfillPagesFetched: number;
  };
  events: ResolvedForkEvent[];
  selectedEvent?: ResolvedForkEvent;
}

/**
 * Extracts authoritative wallet-owned pre-balances directly from a Solana transaction's
 * preBalances and preTokenBalances (never substituting zero for missing accounts unless present).
 */
export function extractTransactionPreBalances(
  tx: RawSolanaTransaction,
  walletAddress: string
): Record<string, string> {
  const balances: Record<string, string> = {};
  const walletIdx = tx.accountKeys.findIndex((k) => k.pubkey === walletAddress);
  if (walletIdx >= 0 && tx.preBalances[walletIdx] !== undefined) {
    balances[SOL_MINT] = BigInt(tx.preBalances[walletIdx]!).toString();
  }
  for (const tb of tx.preTokenBalances) {
    if (tb.owner !== walletAddress) continue;
    const prev = BigInt(balances[tb.mint] ?? '0');
    balances[tb.mint] = (prev + BigInt(tb.uiTokenAmount.amount)).toString();
  }
  return balances;
}

/**
 * Resolves exact spendable balances immediately BEFORE a specific instruction in a transaction
 * (or on an alternate branch). Never substitutes current balances or original trade amounts.
 */
export function resolveBalancesBeforeInstruction(args: {
  walletAddress: string;
  tx: RawSolanaTransaction;
  targetEventIdentity?: string;
  parentBranchBalancesBefore?: Record<string, string> | null;
  registry?: ProtocolAdapterRegistry;
}): {
  balances: Record<string, string>;
  holdingsVerifiedByMint: Record<string, boolean>;
  totalHoldingsVerifiedByMint: Record<string, boolean>;
  accountScope: 'VERIFIED_BRANCH_STATE' | 'SINGLE_TX_ACCOUNTS';
  missingReasonByMint: Record<string, string>;
} {
  const holdingsVerifiedByMint: Record<string, boolean> = {};
  const totalHoldingsVerifiedByMint: Record<string, boolean> = {};
  const missingReasonByMint: Record<string, string> = {};

  if (args.parentBranchBalancesBefore) {
    const balances: Record<string, string> = { ...args.parentBranchBalancesBefore };
    for (const mint of Object.keys(balances)) {
      holdingsVerifiedByMint[mint] = true;
      totalHoldingsVerifiedByMint[mint] = true;
    }
    return {
      balances,
      holdingsVerifiedByMint,
      totalHoldingsVerifiedByMint,
      accountScope: 'VERIFIED_BRANCH_STATE',
      missingReasonByMint,
    };
  }

  const balances: Record<string, string> = {};
  const walletIdx = args.tx.accountKeys.findIndex((k) => k.pubkey === args.walletAddress);
  if (walletIdx >= 0 && args.tx.preBalances[walletIdx] !== undefined) {
    balances[SOL_MINT] = BigInt(args.tx.preBalances[walletIdx]!).toString();
    holdingsVerifiedByMint[SOL_MINT] = true;
    totalHoldingsVerifiedByMint[SOL_MINT] = true;
  } else {
    missingReasonByMint[SOL_MINT] =
      'Historical SOL pre-balance for this wallet is missing in transaction metadata.';
  }

  // Require affirmative evidence that each token account belonged to the wallet (missing owner is NOT proof)
  for (const tb of args.tx.preTokenBalances) {
    if (!tb.owner || tb.owner !== args.walletAddress) continue;
    const prev = BigInt(balances[tb.mint] ?? '0');
    balances[tb.mint] = (prev + BigInt(tb.uiTokenAmount.amount)).toString();
    holdingsVerifiedByMint[tb.mint] = true;
    // A single raw transaction only exposes accounts touched in that transaction, not all wallet token accounts
    totalHoldingsVerifiedByMint[tb.mint] = false;
    missingReasonByMint[tb.mint] =
      'Single-transaction accounts do not establish total wallet holdings across all token accounts.';
  }

  // If targeting a later decoded instruction within the same tx, apply preceding instructions first
  if (args.targetEventIdentity) {
    const registry = args.registry ?? new ProtocolAdapterRegistry();
    const decoded = registry.decodeTransaction(args.tx, args.walletAddress);
    const targetIdx = decoded.findIndex((d) => d.eventIdentity === args.targetEventIdentity);
    const feePayer = args.tx.accountKeys?.[0]?.pubkey ?? null;
    const isFeePayer = feePayer === args.walletAddress;

    if (targetIdx > 0 && args.tx.succeeded) {
      // Deduct tx fee once at instruction 0 if wallet is the fee payer (0 if sponsored)
      if (isFeePayer && holdingsVerifiedByMint[SOL_MINT]) {
        const fee = BigInt(args.tx.feeLamports || '0');
        const curSol = BigInt(balances[SOL_MINT] ?? '0');
        balances[SOL_MINT] = (curSol > fee ? curSol - fee : 0n).toString();
      }
      for (let i = 0; i < targetIdx; i++) {
        const prevEv = decoded[i]!;
        for (const d of prevEv.deltas) {
          const cur = BigInt(balances[d.mint] ?? '0');
          const abs = BigInt(d.deltaBase.replace('-', ''));
          if (d.direction === 'OUTFLOW') {
            balances[d.mint] = (cur > abs ? cur - abs : 0n).toString();
          } else {
            balances[d.mint] = (cur + abs).toString();
            holdingsVerifiedByMint[d.mint] = true;
          }
        }
      }
    }
  }

  return {
    balances,
    holdingsVerifiedByMint,
    totalHoldingsVerifiedByMint,
    accountScope: 'SINGLE_TX_ACCOUNTS',
    missingReasonByMint,
  };
}

function buildEventsFromTxs(
  txs: RawSolanaTransaction[],
  walletAddress: string,
  registry: ProtocolAdapterRegistry
): ResolvedForkEvent[] {
  const sorted = [...txs].sort((a, b) => a.slot - b.slot || a.txIndex - b.txIndex);
  const events: ResolvedForkEvent[] = [];

  for (const raw of sorted) {
    const decodedList = registry.decodeTransaction(raw, walletAddress);
    const evsToUse = decodedList.length > 0 ? decodedList : [null];
    const feePayer = raw.accountKeys?.[0]?.pubkey ?? null;
    const isFeePayer = feePayer === walletAddress;

    for (let idx = 0; idx < evsToUse.length; idx++) {
      const ev = evsToUse[idx];
      const inputs: Record<string, string> = {};
      const outputs: Record<string, string> = {};
      const decimalsByMint: Record<string, number> = { [SOL_MINT]: 9 };

      if (raw.succeeded && ev) {
        const inAcc: Record<string, bigint> = {};
        const outAcc: Record<string, bigint> = {};
        for (const d of ev.deltas) {
          decimalsByMint[d.mint] = d.decimals;
          const amt = BigInt(d.deltaBase);
          const abs = amt < 0n ? -amt : amt;
          if (d.direction === 'OUTFLOW') {
            inAcc[d.mint] = (inAcc[d.mint] ?? 0n) + abs;
          } else {
            outAcc[d.mint] = (outAcc[d.mint] ?? 0n) + abs;
          }
        }
        for (const [k, v] of Object.entries(inAcc)) inputs[k] = v.toString();
        for (const [k, v] of Object.entries(outAcc)) outputs[k] = v.toString();
      }

      const evIdentity =
        ev?.eventIdentity ?? `${raw.signature}:${ev?.ixIndex ?? idx}:${ev?.innerIxIndex ?? -1}`;

      events.push({
        slot: raw.slot,
        txIndex: raw.txIndex,
        blockTime: raw.blockTime,
        signature: raw.signature,
        eventIdentity: evIdentity,
        succeeded: raw.succeeded,
        feePayer,
        actionType: raw.succeeded ? (ev?.actionType ?? 'UNKNOWN') : 'FAILED_TRANSACTION',
        protocolSlug: ev?.protocolSlug ?? 'unknown-program',
        inputs,
        outputs,
        decimalsByMint,
        feeLamports: isFeePayer && idx === 0 ? BigInt(raw.feeLamports || '0') : 0n,
        notes:
          ev?.summary ??
          (raw.succeeded
            ? 'Onchain transaction'
            : 'Failed onchain transaction (fee deducted once to fee payer, no token movement)'),
        isSupportedForCounterfactual: Boolean(ev?.isSupportedForCounterfactual),
        unsupportedReason: ev?.unsupportedReason,
      });
    }
  }
  return events;
}

function replayAndCheckSufficiency(
  startingBalances: Record<string, string>,
  events: ResolvedForkEvent[],
  targetIdentity?: string,
  targetSignature?: string
): { missingMints: string[] } {
  const bal: Record<string, bigint> = {};
  for (const [m, v] of Object.entries(startingBalances)) {
    bal[m] = BigInt(v || '0');
  }
  const missing = new Set<string>();

  for (const ev of events) {
    if (ev.succeeded) {
      for (const [m, amtStr] of Object.entries(ev.inputs)) {
        const have = bal[m] ?? 0n;
        const need = BigInt(amtStr) + (m === SOL_MINT ? ev.feeLamports : 0n);
        if (have < need) missing.add(m);
        bal[m] = have - BigInt(amtStr);
      }
      for (const [m, amtStr] of Object.entries(ev.outputs)) {
        bal[m] = (bal[m] ?? 0n) + BigInt(amtStr);
      }
    }
    if (ev.feeLamports > 0n) {
      const haveSol = bal[SOL_MINT] ?? 0n;
      if (haveSol < ev.feeLamports) missing.add(SOL_MINT);
      bal[SOL_MINT] = haveSol - ev.feeLamports;
    }

    if (
      (targetIdentity && ev.eventIdentity === targetIdentity) ||
      (!targetIdentity && targetSignature && ev.signature === targetSignature)
    ) {
      break;
    }
  }

  return { missingMints: Array.from(missing) };
}

/**
 * Resolves the verified starting balance needed to replay and fork a selected event
 * without forcing users to manually scroll or click "Load more history".
 * 1. Validates event identity and checks attribution/failure before any backfill.
 * 2. Derives starting state from a compatible verified checkpoint OR earliest tx preBalances/preTokenBalances.
 * 3. Automatically fetches bounded earlier pages if still insufficient, guarding against repeated cursors.
 */
export async function resolveForkStartingState(
  input: ForkStartingStateInput
): Promise<ForkStartingStateResult> {
  const registry = input.registry ?? new ProtocolAdapterRegistry();
  const maxPages = input.maxBackfillPages ?? 4;
  const maxMs = input.maxElapsedMs ?? 12_000;
  const startedAt = Date.now();

  const txMap = new Map<string, RawSolanaTransaction>();
  for (const tx of input.initialTransactions) {
    txMap.set(tx.signature, tx);
  }

  let events = buildEventsFromTxs(Array.from(txMap.values()), input.walletAddress, registry);

  // Locate exact selected event without silently substituting a wrong swap in a multi-swap tx
  let selectedEvent: ResolvedForkEvent | undefined;
  if (input.targetEventIdentity) {
    selectedEvent = events.find((e) => e.eventIdentity === input.targetEventIdentity);
    if (!selectedEvent && input.targetSignature) {
      const bySig = events.filter((e) => e.signature === input.targetSignature);
      if (bySig.length === 1) selectedEvent = bySig[0];
    }
  } else if (input.targetSignature) {
    const bySig = events.filter((e) => e.signature === input.targetSignature);
    if (bySig.length === 1) selectedEvent = bySig[0];
  }

  if (selectedEvent) {
    if (!selectedEvent.succeeded) {
      return {
        ok: false,
        errorCode: 'FAILED_ONCHAIN_EVENT',
        errorMessage: 'Failed onchain transactions did not move tokens and cannot be forked.',
        startingBalances: {},
        startingStateSource: 'TX_PRE_BALANCES',
        coveredWindow: { txCount: txMap.size, earliestSlot: null, latestSlot: null, backfillPagesFetched: 0 },
        events,
        selectedEvent,
      };
    }
    if (selectedEvent.unsupportedReason && !selectedEvent.isSupportedForCounterfactual) {
      return {
        ok: false,
        errorCode: 'UNSUPPORTED_ATTRIBUTION',
        errorMessage: selectedEvent.unsupportedReason,
        startingBalances: {},
        startingStateSource: 'TX_PRE_BALANCES',
        coveredWindow: { txCount: txMap.size, earliestSlot: null, latestSlot: null, backfillPagesFetched: 0 },
        events,
        selectedEvent,
      };
    }
  }

  const getWindowSlots = () => {
    const allSlots = Array.from(txMap.values()).map((t) => t.slot);
    return {
      earliestSlot: allSlots.length > 0 ? Math.min(...allSlots) : null,
      latestSlot: allSlots.length > 0 ? Math.max(...allSlots) : null,
    };
  };

  // Helper: derive starting balances from known checkpoint OR earliest transaction's preBalances
  const deriveOpening = (): {
    balances: Record<string, string>;
    source: 'VERIFIED_CHECKPOINT' | 'TX_PRE_BALANCES';
  } => {
    const sortedTxs = Array.from(txMap.values()).sort((a, b) => a.slot - b.slot || a.txIndex - b.txIndex);
    const earliestTx = sortedTxs[0];
    if (
      input.knownCheckpointBalances &&
      input.knownCheckpointSlot !== undefined &&
      input.knownCheckpointSlot !== null &&
      earliestTx &&
      input.knownCheckpointSlot === earliestTx.slot
    ) {
      return { balances: { ...input.knownCheckpointBalances }, source: 'VERIFIED_CHECKPOINT' };
    }
    if (earliestTx) {
      return {
        balances: extractTransactionPreBalances(earliestTx, input.walletAddress),
        source: 'TX_PRE_BALANCES',
      };
    }
    return { balances: {}, source: 'TX_PRE_BALANCES' };
  };

  let opening = deriveOpening();
  let check = replayAndCheckSufficiency(
    opening.balances,
    events,
    selectedEvent?.eventIdentity ?? input.targetEventIdentity,
    input.targetSignature
  );

  // If pre-window history is still insufficient, run bounded automatic backfill
  let backfillPagesFetched = 0;
  if (check.missingMints.length > 0 && (input.archivalProvider || input.fallbackProvider)) {
    let provider = input.archivalProvider ?? input.fallbackProvider!;
    let usedFallback = !input.archivalProvider;
    const initialSorted = Array.from(txMap.values()).sort((a, b) => a.slot - b.slot || a.txIndex - b.txIndex);
    let boundarySlot: number | undefined = initialSorted[0]?.slot;
    let boundaryTxIndex: number | undefined = initialSorted[0]?.txIndex;
    let boundarySignature: string | undefined = initialSorted[0]?.signature;
    let providerCursorToken: string | undefined = undefined;
    let activeProviderName: string | undefined = undefined;
    const seenCursors = new Set<string>();

    while (
      check.missingMints.length > 0 &&
      backfillPagesFetched < maxPages &&
      Date.now() - startedAt < maxMs
    ) {
      let page;
      try {
        page = await provider.fetchTransactions(input.walletAddress, {
          limit: 20,
          sortOrder: 'desc',
          beforeSignature: boundarySignature,
          maxSlot: boundarySlot,
          cursorToken: providerCursorToken,
          timeoutMs: input.pageTimeoutMs ?? 8000,
        });
      } catch (err) {
        if (!usedFallback && input.fallbackProvider && input.fallbackProvider !== provider) {
          usedFallback = true;
          provider = input.fallbackProvider;
          providerCursorToken = undefined;
          activeProviderName = undefined;
          continue;
        }
        return {
          ok: false,
          errorCode: 'PROVIDER_TRANSIENT_ERROR',
          errorMessage: `Provider error while checking earlier transactions: ${err instanceof Error ? err.message : String(err)}`,
          missingMints: check.missingMints,
          startingBalances: opening.balances,
          startingStateSource: opening.source,
          coveredWindow: { txCount: txMap.size, ...getWindowSlots(), backfillPagesFetched },
          events,
          selectedEvent,
        };
      }

      backfillPagesFetched++;
      const prevEarliestSlot = boundarySlot;
      const prevEarliestTxIndex = boundaryTxIndex;

      let addedCount = 0;
      for (const tx of page.transactions) {
        if (!txMap.has(tx.signature)) {
          txMap.set(tx.signature, tx);
          addedCount++;
        }
      }

      const sortedAfter = Array.from(txMap.values()).sort((a, b) => a.slot - b.slot || a.txIndex - b.txIndex);
      const newEarliest = sortedAfter[0];
      const madeBackwardProgress = Boolean(
        newEarliest &&
          (prevEarliestSlot === undefined ||
            newEarliest.slot < prevEarliestSlot ||
            (newEarliest.slot === prevEarliestSlot && newEarliest.txIndex < (prevEarliestTxIndex ?? Infinity)))
      );

      events = buildEventsFromTxs(sortedAfter, input.walletAddress, registry);
      opening = deriveOpening();
      check = replayAndCheckSufficiency(
        opening.balances,
        events,
        selectedEvent?.eventIdentity ?? input.targetEventIdentity,
        input.targetSignature
      );

      await input.onProgress?.({
        stage: 'FETCHING_HISTORY',
        pagesChecked: backfillPagesFetched,
        txCount: txMap.size,
      });

      if (check.missingMints.length === 0) {
        return {
          ok: true,
          startingBalances: opening.balances,
          startingStateSource: 'BACKFILLED_HISTORY',
          coveredWindow: { txCount: txMap.size, ...getWindowSlots(), backfillPagesFetched },
          events,
          selectedEvent: events.find((e) => e.eventIdentity === selectedEvent?.eventIdentity) ?? selectedEvent,
        };
      }

      if (page.nextCursor) {
        const cursorKey = `${page.sourceProvider}:${page.nextCursor}`;
        if (seenCursors.has(cursorKey) || (addedCount === 0 && !madeBackwardProgress)) {
          return {
            ok: false,
            errorCode: 'REPEATED_PROVIDER_CURSOR',
            errorMessage: `Provider returned repeated cursor or made no backward progress while resolving opening balance for ${check.missingMints.join(', ')}.`,
            missingMints: check.missingMints,
            startingBalances: opening.balances,
            startingStateSource: 'BACKFILLED_HISTORY',
            coveredWindow: { txCount: txMap.size, ...getWindowSlots(), backfillPagesFetched },
            events,
            selectedEvent,
          };
        }
        seenCursors.add(cursorKey);

        if (!activeProviderName || activeProviderName === page.sourceProvider) {
          activeProviderName = page.sourceProvider;
          providerCursorToken = page.nextCursor;
        } else {
          // Provider changed (e.g. Helius fell back to Standard RPC): do not reuse old cursorToken
          activeProviderName = page.sourceProvider;
          providerCursorToken = undefined;
        }
      } else {
        providerCursorToken = undefined;
      }

      boundarySlot = newEarliest?.slot;
      boundaryTxIndex = newEarliest?.txIndex;
      boundarySignature = newEarliest?.signature;

      if (!page.hasMore) break;
      if (addedCount === 0 && !madeBackwardProgress && !page.nextCursor) break;
    }
  }

  if (check.missingMints.length > 0) {
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_HISTORY',
      errorMessage: `Archival history could not establish the opening balance for ${check.missingMints.join(', ')} before this decision.`,
      missingMints: check.missingMints,
      startingBalances: opening.balances,
      startingStateSource: opening.source,
      coveredWindow: { txCount: txMap.size, ...getWindowSlots(), backfillPagesFetched },
      events,
      selectedEvent,
    };
  }

  return {
    ok: true,
    startingBalances: opening.balances,
    startingStateSource: backfillPagesFetched > 0 ? 'BACKFILLED_HISTORY' : opening.source,
    coveredWindow: { txCount: txMap.size, ...getWindowSlots(), backfillPagesFetched },
    events,
    selectedEvent,
  };
}
