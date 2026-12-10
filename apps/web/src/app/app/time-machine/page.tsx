'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { EvidenceBadge } from '@forkmorrow/ui';
import {
  ChunkyButton,
  TactileCard,
  formatBaseAmount,
  formatTokenSymbol,
  humanizeActionTitle,
  SPRING_SMOOTH,
} from '@/components/MotionPrimitives';
import {
  DecisionEditorModal,
  type DecisionEditorEvent,
  type DecisionSubmitPayload,
} from '@/components/DecisionEditorModal';
import {
  ConflictResolverPanel,
  type PausedConflictData,
} from '@/components/ConflictResolverPanel';
import { useWalletWorkspace } from '@/components/WalletWorkspaceProvider';
import {
  Search,
  AlertCircle,
  ExternalLink,
  Wallet,
  ChevronDown,
  ChevronUp,
  GitBranch,
  Sparkles,
} from 'lucide-react';

interface ReconstructedTx {
  raw: {
    signature: string;
    slot: number;
    blockTime: number | null;
    succeeded: boolean;
    feeLamports: string;
    sourceProvider: string;
    accountKeys?: Array<{ pubkey: string }>;
    preBalances?: Array<string | number>;
    preTokenBalances?: Array<{
      mint: string;
      owner?: string;
      uiTokenAmount: { amount: string; decimals: number };
    }>;
  };
  isCounterfactualSupported: boolean;
  unsupportedReason: string | null;
  decodedEvents: Array<{
    eventIdentity?: string;
    ixIndex?: number;
    innerIxIndex?: number;
    succeeded?: boolean;
    attributionStatus?: 'ATTRIBUTED' | 'UNATTRIBUTABLE_MULTI_SWAP';
    unsupportedReason?: string;
    protocolSlug: string;
    actionType: string;
    summary: string;
    isSupportedForCounterfactual?: boolean;
    deltas?: Array<{
      mint: string;
      deltaBase: string;
      decimals: number;
      direction: 'INFLOW' | 'OUTFLOW';
    }>;
  }>;
}

interface ReconstructionResponse {
  walletAddress: string;
  reconstructionCheckpointId?: string;
  decimalsByMint?: Record<string, number>;
  historyWindow: {
    loadedCount: number;
    hasMore: boolean;
    nextCursor: string | null;
    earliestBlockTime: number | null;
    latestBlockTime: number | null;
  };
  startingState: {
    startingStateComplete: boolean;
    startingBalancesBeforeWindow: Record<string, string>;
    missingPreWindowMints: string[];
    reason: string;
  };
  discoveredAccounts: {
    solLamports: string;
    tokenAccounts: Array<{ mint: string; amountBase: string; decimals: number }>;
  };
  transactions: ReconstructedTx[];
  reconciliation: {
    status: string;
    matchedMints: number;
    discrepancies: Array<{ mintAddress: string; deltaBase: string; reason: string }>;
  };
  warnings: string[];
}

const EXAMPLE_MAINNET_WALLET = 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36ZPTg3';

function TimeMachineInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { publicKey, connected } = useWallet();
  const { viewedAddress } = useWalletWorkspace();
  const connectedAddr = publicKey?.toBase58() ?? '';

  // Start empty for guests unless ?wallet= or connected wallet is present
  const [address, setAddress] = useState('');
  const [allTransactions, setAllTransactions] = useState<ReconstructedTx[]>([]);
  const [latestMeta, setLatestMeta] = useState<ReconstructionResponse | null>(null);
  const [expandedSig, setExpandedSig] = useState<string | null>(null);
  const [expandedMultiSig, setExpandedMultiSig] = useState<string | null>(null);
  const [scrubberIdx, setScrubberIdx] = useState<number>(0);
  const [forkPolicy, setForkPolicy] = useState<'STRICT_REPLAY' | 'PROPORTIONAL_REPLAY'>('PROPORTIONAL_REPLAY');
  const [forkingSig, setForkingSig] = useState<string | null>(null);
  const [prepStage, setPrepStage] = useState<string>('');
  const [activeOpId, setActiveOpId] = useState<string | null>(null);
  const [editorTarget, setEditorTarget] = useState<{
    tx: ReconstructedTx;
    sw: ReconstructedTx['decodedEvents'][number];
  } | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [activeOp, setActiveOp] = useState<{
    id: string;
    status: string;
    stage: string;
    pagesChecked: number;
    txCount: number;
    errorMessage?: string | null;
    errorCode?: string | null;
    retryable?: boolean;
    pausedConflictJson?: PausedConflictData | null;
    resultUniverseId?: string | null;
    resultBranchId?: string | null;
  } | null>(null);
  const [lastForkAttempt, setLastForkAttempt] = useState<{
    tx: ReconstructedTx;
    eventIdentity?: string;
    mode: 'SKIP' | 'SCALE_50' | 'CUSTOM' | 'UNCHANGED';
    amountInput?: string;
    customInputAmountBase?: string;
    percentageBasis?: 'ORIGINAL_TRADE' | 'TOTAL_HOLDINGS';
    percentageValue?: string;
    continuationPolicy?: DecisionSubmitPayload['continuationPolicy'];
    operationId?: string;
  } | null>(null);

  const persistActiveOpId = (opId: string | null) => {
    setActiveOpId(opId);
    if (typeof window !== 'undefined') {
      try {
        if (opId) {
          window.sessionStorage.setItem('forkmorrow.activeForkOp', opId);
        } else {
          window.sessionStorage.removeItem('forkmorrow.activeForkOp');
        }
        const url = new URL(window.location.href);
        if (opId) {
          url.searchParams.set('forkOp', opId);
        } else {
          url.searchParams.delete('forkOp');
        }
        window.history.replaceState({}, '', url.toString());
      } catch {
        // ignore storage/history errors
      }
    }
  };

  useEffect(() => {
    const paramWallet = searchParams.get('wallet');
    if (paramWallet) {
      setAddress(paramWallet);
    } else if (viewedAddress && !address) {
      setAddress(viewedAddress);
    } else if (connected && connectedAddr && !address) {
      setAddress(connectedAddr);
    }

    const paramTx = searchParams.get('tx');
    if (paramTx) {
      setExpandedSig(paramTx);
    }

    const paramOp = searchParams.get('forkOp');
    if (paramOp) {
      setActiveOpId(paramOp);
    } else if (typeof window !== 'undefined' && !activeOpId) {
      try {
        const saved = window.sessionStorage.getItem('forkmorrow.activeForkOp');
        if (saved) setActiveOpId(saved);
      } catch {
        // ignore
      }
    }
  }, [searchParams, connected, connectedAddr, address, activeOpId]);

  useEffect(() => {
    if (!activeOpId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const formatStageLabel = (op: NonNullable<typeof activeOp>) => {
      if (op.stage === 'FETCHING_HISTORY') {
        return `Checking earlier transactions (page ${op.pagesChecked}, ${op.txCount} txs)…`;
      }
      if (op.stage === 'SIMULATING') return 'Simulating counterfactual timeline…';
      if (op.stage === 'PERSISTING') return 'Saving your forked universe…';
      return 'Checking verified starting balance & preparing your fork…';
    };

    const poll = async () => {
      try {
        const res = await fetch(`/api/v1/fork-operations/${encodeURIComponent(activeOpId)}`);
        if (!res.ok) {
          if (res.status === 404 || res.status === 403) {
            persistActiveOpId(null);
            setActiveOp(null);
            setForkingSig(null);
          }
          return;
        }
        const json = (await res.json()) as { operation?: NonNullable<typeof activeOp> };
        const op = json.operation;
        if (!op || cancelled) return;
        setActiveOp(op);
        setPrepStage(formatStageLabel(op));

        if (op.status === 'SUCCEEDED' && op.resultUniverseId) {
          persistActiveOpId(null);
          setForkingSig(null);
          setPrepStage('Opening your forked timeline…');
          router.push(
            `/app/universe/${op.resultUniverseId}${op.resultBranchId ? `?branch=${op.resultBranchId}` : ''}`
          );
          return;
        }
        if (op.status === 'PAUSED' && op.pausedConflictJson) {
          setForkingSig(null);
          setPrepStage('');
          return;
        }
        if (op.status === 'FAILED') {
          setForkingSig(null);
          setPrepStage('');
          return;
        }
        if (op.status === 'CANCELLED') {
          persistActiveOpId(null);
          setActiveOp(null);
          setForkingSig(null);
          setPrepStage('');
          return;
        }

        timer = setTimeout(poll, 1000);
      } catch {
        if (!cancelled) timer = setTimeout(poll, 1500);
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeOpId, router]);

  const reconstructMutation = useMutation({
    mutationFn: async (params: { walletAddress: string; cursorToken?: string; append?: boolean }) => {
      const res = await fetch('/api/v1/wallets/reconstruct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address: params.walletAddress,
          limit: 15,
          cursorToken: params.cursorToken,
        }),
      });
      const text = await res.text();
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        throw new Error(
          res.ok
            ? 'Received an invalid response from the server.'
            : `Server error (${res.status}): ${text.slice(0, 120) || 'Backend connection interrupted. Please retry.'}`
        );
      }
      if (!res.ok) {
        throw new Error(
          String(json.message || json.error || 'Could not load wallet history.')
        );
      }
      return { data: json as unknown as ReconstructionResponse, append: Boolean(params.append) };
    },
    onSuccess: ({ data, append }) => {
      setLatestMeta(data);
      setAllTransactions((prev) => (append ? [...prev, ...data.transactions] : data.transactions));
    },
  });

  const forkPersonalMutation = useMutation({
    mutationFn: async (params: {
      tx: ReconstructedTx;
      eventIdentity?: string;
      mode: 'SKIP' | 'SCALE_50' | 'CUSTOM' | 'UNCHANGED';
      amountInput?: string;
      customInputAmountBase?: string;
      percentageBasis?: 'ORIGINAL_TRADE' | 'TOTAL_HOLDINGS';
      percentageValue?: string;
      continuationPolicy?: DecisionSubmitPayload['continuationPolicy'];
      operationId?: string;
    }) => {
      if (!latestMeta) throw new Error('Load a wallet first');
      const effectivePolicy = params.continuationPolicy ?? forkPolicy;
      setLastForkAttempt(params);
      setForkingSig(params.tx.raw.signature);
      setPrepStage('Checking verified starting balance & preparing your fork…');

      const windowSigs = Array.from(
        new Set([params.tx.raw.signature, ...allTransactions.map((t) => t.raw.signature)])
      ).slice(0, 200);

      const res = await fetch('/api/v1/fork-operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(params.operationId ? { operationKey: params.operationId } : {}),
          walletAddress: latestMeta.walletAddress,
          selectedSignature: params.tx.raw.signature,
          selectedEventIdentity: params.eventIdentity,
          mode: params.mode,
          amountInput: params.amountInput,
          customInputAmountBase: params.customInputAmountBase,
          percentageBasis: params.percentageBasis,
          percentageValue: params.percentageValue,
          continuationPolicy: effectivePolicy,
          windowSignatures: windowSigs,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const err = new Error(json.error || 'Could not prepare fork') as Error & { code?: string };
        err.code = json.code;
        throw err;
      }

      const op = json.operation as NonNullable<typeof activeOp>;
      setActiveOp(op);
      setEditorTarget(null);
      persistActiveOpId(op.id);
      return op;
    },
    onSuccess: (op) => {
      if (op.status === 'SUCCEEDED' && op.resultUniverseId) {
        persistActiveOpId(null);
        setForkingSig(null);
        setPrepStage('');
        router.push(
          `/app/universe/${op.resultUniverseId}${op.resultBranchId ? `?branch=${op.resultBranchId}` : ''}`
        );
      }
    },
    onError: () => {
      setForkingSig(null);
      setPrepStage('');
    },
  });

  const resolveConflictMutation = useMutation({
    mutationFn: async (payload: {
      resolutionAction: 'SELL_AVAILABLE' | 'CUSTOM_AMOUNT' | 'SKIP_EVENT' | 'STOP_AND_COMPARE';
      customAmountInput?: string;
    }) => {
      if (!activeOp) throw new Error('No paused operation');
      setResolveError(null);
      const res = await fetch(`/api/v1/fork-operations/${encodeURIComponent(activeOp.id)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not resolve conflict');
      return json as {
        operation: NonNullable<typeof activeOp>;
        universeId: string;
        branchId: string;
        pausedConflict?: PausedConflictData | null;
      };
    },
    onSuccess: (data) => {
      setActiveOp(data.operation);
      if (data.pausedConflict) return;
      persistActiveOpId(null);
      const branchQuery = data.branchId ? `?branch=${data.branchId}` : '';
      router.push(`/app/universe/${data.universeId}${branchQuery}`);
    },
    onError: (err) => {
      setResolveError(err instanceof Error ? err.message : 'Could not resolve conflict');
    },
  });

  const dateRangeLabel = (() => {
    const hw = latestMeta?.historyWindow;
    if (!hw || (!hw.earliestBlockTime && !hw.latestBlockTime)) return 'No dated transactions in window';
    const start = hw.earliestBlockTime ? new Date(hw.earliestBlockTime * 1000).toLocaleDateString() : '-';
    const end = hw.latestBlockTime ? new Date(hw.latestBlockTime * 1000).toLocaleDateString() : '-';
    return `${start} → ${end}`;
  })();

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#FAF8F0]">
            Wallet Time Machine
          </h1>
          <p className="text-sm text-[#B4B6C8]">
            {latestMeta
              ? connected && connectedAddr === latestMeta.walletAddress
                ? `Connected wallet ${latestMeta.walletAddress.slice(0, 4)}…${latestMeta.walletAddress.slice(-4)} · Your forks stay private by default.`
                : `Exploring address ${latestMeta.walletAddress.slice(0, 4)}…${latestMeta.walletAddress.slice(-4)} · Hypothetical forks stay private to your session.`
              : 'Paste any public Solana wallet, review your trades in plain English, and fork any supported swap.'}
          </p>
        </div>
        {latestMeta && <EvidenceBadge level="VERIFIED_HISTORICAL_STATE" />}
      </div>

      {/* Empty-by-default Wallet Input + Explicit Example Action */}
      <TactileCard className="p-4 sm:p-5 space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (address.trim()) {
              reconstructMutation.mutate({ walletAddress: address.trim(), append: false });
            }
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slateMuted absolute left-3.5 top-3.5" />
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Paste a public Solana wallet address (no sign-in required)…"
              aria-label="Solana public wallet address"
              className="w-full rounded-xl border border-white/15 bg-obsidian pl-10 pr-4 py-2.5 text-sm font-mono text-porcelain focus:border-mint focus:outline-none min-h-[44px]"
            />
          </div>
          <ChunkyButton
            type="submit"
            disabled={!address.trim() || reconstructMutation.isPending}
            className="min-h-[44px]"
          >
            {reconstructMutation.isPending ? 'Loading History…' : 'Load Wallet History'}
          </ChunkyButton>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setAddress(EXAMPLE_MAINNET_WALLET);
              reconstructMutation.mutate({ walletAddress: EXAMPLE_MAINNET_WALLET, append: false });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-obsidian px-3 py-1.5 text-slateMuted hover:text-porcelain hover:border-mint/40 transition-colors min-h-[36px]"
          >
            <Sparkles className="w-3.5 h-3.5 text-aurora" />
            <span>Use example wallet</span>
          </button>

          {connected && connectedAddr && (
            <button
              type="button"
              onClick={() => {
                setAddress(connectedAddr);
                reconstructMutation.mutate({ walletAddress: connectedAddr, append: false });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-mint/40 bg-mint/10 px-3 py-1.5 text-mint hover:bg-mint/20 transition-colors min-h-[36px]"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Use connected wallet ({connectedAddr.slice(0, 4)}…{connectedAddr.slice(-4)})</span>
            </button>
          )}
        </div>
      </TactileCard>

      {reconstructMutation.isError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{reconstructMutation.error.message}</span>
        </div>
      )}

      {(forkPersonalMutation.isPending ||
        (activeOp && (activeOp.status === 'PENDING' || activeOp.status === 'RUNNING'))) && (
        <div
          role="status"
          className="rounded-2xl border-2 border-[#75D7FF] bg-[#1C1C2A] p-4 text-sm text-[#FAF8F0] flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <div className="font-extrabold text-[#75D7FF]">Preparing your fork…</div>
            <div className="text-xs text-[#B4B6C8]">
              {prepStage || 'Checking earlier transactions…'}
            </div>
          </div>
          {activeOp && (
            <ChunkyButton
              variant="secondary"
              onClick={async () => {
                await fetch(`/api/v1/fork-operations/${encodeURIComponent(activeOp.id)}/cancel`, {
                  method: 'POST',
                });
                persistActiveOpId(null);
                setActiveOp(null);
                setForkingSig(null);
                setPrepStage('');
              }}
              className="px-3 py-1.5 text-xs"
            >
              Cancel
            </ChunkyButton>
          )}
        </div>
      )}

      {activeOp?.status === 'PAUSED' && activeOp.pausedConflictJson && (
        <ConflictResolverPanel
          conflict={activeOp.pausedConflictJson}
          isResolving={resolveConflictMutation.isPending}
          errorMessage={resolveError}
          onResolve={(payload) => resolveConflictMutation.mutate(payload)}
        />
      )}

      {(forkPersonalMutation.isError || activeOp?.status === 'FAILED') && (
        <div
          role="alert"
          className="rounded-2xl border-2 border-[#FFAA55] bg-[#1C1C2A] p-4 text-sm text-[#FFAA55] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {activeOp?.status === 'FAILED'
                ? activeOp.errorMessage || 'Could not prepare fork.'
                : forkPersonalMutation.error?.message}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {activeOp?.status === 'FAILED' && (
              <ChunkyButton
                variant="secondary"
                onClick={async () => {
                  const res = await fetch(
                    `/api/v1/fork-operations/${encodeURIComponent(activeOp.id)}/retry`,
                    { method: 'POST' }
                  );
                  if (res.ok) {
                    const j = (await res.json()) as { operation?: NonNullable<typeof activeOp> };
                    if (j.operation) setActiveOp(j.operation);
                  }
                }}
                className="px-3 py-1.5 text-xs"
              >
                Retry
              </ChunkyButton>
            )}
            {!activeOp && lastForkAttempt && (
              <ChunkyButton
                variant="secondary"
                onClick={() => forkPersonalMutation.mutate(lastForkAttempt)}
                className="px-3 py-1.5 text-xs"
              >
                Retry
              </ChunkyButton>
            )}
          </div>
        </div>
      )}

      {!latestMeta && !reconstructMutation.isPending && (
        <div className="rounded-2xl border border-dashed border-white/15 bg-graphite/40 p-8 text-center space-y-2">
          <div className="text-sm font-semibold">Ready when you are</div>
          <p className="text-xs text-slateMuted max-w-md mx-auto">
            Paste any public Solana wallet address above-or tap &ldquo;Use example wallet&rdquo;-to
            inspect transactions and try alternate decisions.
          </p>
        </div>
      )}

      {latestMeta && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING_SMOOTH}
          className="space-y-6"
        >
          {/* Separate Scope, History & Balance Reconciliation Indicators */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
            <TactileCard className="p-4">
              <div className="text-xs text-slateMuted">Window Date Range</div>
              <div className="mt-1 text-sm font-semibold text-porcelain">{dateRangeLabel}</div>
            </TactileCard>
            <TactileCard className="p-4">
              <div className="text-xs text-slateMuted">Transactions Loaded</div>
              <div className="mt-1 text-lg font-mono font-bold text-porcelain">
                {allTransactions.length}{' '}
                <span className="text-xs font-normal text-slateMuted">
                  ({latestMeta.historyWindow.hasMore ? 'more history exists' : 'end of history'})
                </span>
              </div>
            </TactileCard>
            <TactileCard className="p-4">
              <div className="text-xs text-slateMuted">Current SOL Balance</div>
              <div className="mt-1 text-lg font-mono font-bold text-mint">
                {(Number(latestMeta.discoveredAccounts.solLamports) / 1e9).toFixed(4)} SOL
              </div>
            </TactileCard>
            <TactileCard className="p-4">
              <div className="text-xs text-slateMuted">Balance Reconciliation</div>
              <div className="mt-1 text-sm font-semibold text-porcelain">
                {latestMeta.reconciliation.status === 'RECONCILED'
                  ? `Matched (${latestMeta.reconciliation.matchedMints} asset balances)`
                  : `${latestMeta.reconciliation.discrepancies.length} discrepancy(ies) vs current`}
              </div>
            </TactileCard>
          </div>

          {/* Continuation Policy Selector for Personal Forks */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-graphite/70 px-4 py-3 text-xs">
            <span className="font-medium text-porcelain">
              When you fork a swap, how should later trades behave?
            </span>
            <select
              aria-label="Continuation policy for forks"
              value={forkPolicy}
              onChange={(e) => setForkPolicy(e.target.value as 'STRICT_REPLAY' | 'PROPORTIONAL_REPLAY')}
              className="rounded-lg border border-white/15 bg-obsidian px-3 py-1.5 text-xs text-porcelain"
            >
              <option value="PROPORTIONAL_REPLAY">Proportional Replay (Resize later trades)</option>
              <option value="STRICT_REPLAY">Strict Replay (Block impossible later trades)</option>
            </select>
          </div>

          {allTransactions.length === 0 ? (
            <div className="rounded-2xl border border-[#2B3340] bg-[#1A2029] p-6 text-center text-sm text-[#89919E]">
              No finalized transactions were returned in this window for this address.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Chronological Timeline Scrubber + 3-Question Inspector Summary */}
              {(() => {
                const safeIdx = Math.min(scrubberIdx, allTransactions.length - 1);
                const scrubbedTx = allTransactions[safeIdx];
                const scrubbedEv = scrubbedTx?.decodedEvents[0];
                const scrubbedHuman = humanizeActionTitle(
                  scrubbedTx?.raw.succeeded ? (scrubbedEv?.actionType ?? 'UNKNOWN') : 'FAILED_TRANSACTION',
                  scrubbedEv?.protocolSlug
                );
                return (
                  <TactileCard className="p-4 sm:p-5 border-[#BDFF69]/40 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <span className="text-[#BDFF69] font-bold">
                        TIMELINE SCRUBBER · TX #{safeIdx + 1} OF {allTransactions.length}
                      </span>
                      <span className="text-[#89919E]">
                        {scrubbedTx?.raw.blockTime
                          ? new Date(scrubbedTx.raw.blockTime * 1000).toLocaleString()
                          : `Slot #${scrubbedTx?.raw.slot ?? '-'}`}
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Chronological transaction scrubber"
                      min={0}
                      max={Math.max(0, allTransactions.length - 1)}
                      value={safeIdx}
                      onChange={(e) => setScrubberIdx(Number(e.target.value))}
                      className="w-full accent-[#BDFF69] cursor-pointer"
                    />
                    <div className="grid gap-3 sm:grid-cols-3 text-xs pt-1">
                      <div className="rounded-xl border border-[#2B3340] bg-[#080B10] p-3">
                        <div className="font-mono text-[10px] uppercase text-[#89919E]">What happened?</div>
                        <div className="font-semibold text-[#EDEDE4] mt-1">{scrubbedHuman.title}</div>
                      </div>
                      <div className="rounded-xl border border-[#2B3340] bg-[#080B10] p-3">
                        <div className="font-mono text-[10px] uppercase text-[#89919E]">What can I change?</div>
                        <div className="font-semibold text-[#BDFF69] mt-1">
                          {scrubbedTx?.isCounterfactualSupported
                            ? 'Swap size, skip, or proportional replay'
                            : scrubbedTx?.unsupportedReason ?? 'Read-only historical record'}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#2B3340] bg-[#080B10] p-3">
                        <div className="font-mono text-[10px] uppercase text-[#89919E]">How reliable?</div>
                        <div className="font-semibold text-[#8C80FF] mt-1">
                          {latestMeta.startingState.startingStateComplete
                            ? 'Verified pre/post balances'
                            : 'Auto-resolves earlier history on fork'}
                        </div>
                      </div>
                    </div>
                  </TactileCard>
                );
              })()}

              <div className="space-y-3">
              {allTransactions.map((tx, txIdx) => {
                const unattributableLeg = tx.decodedEvents.find(
                  (d) => d.attributionStatus === 'UNATTRIBUTABLE_MULTI_SWAP'
                );
                const supportedSwaps = tx.decodedEvents.filter(
                  (d) =>
                    tx.raw.succeeded &&
                    d.isSupportedForCounterfactual !== false &&
                    d.actionType.includes('SWAP') &&
                    (d.deltas?.some((x) => x.direction === 'OUTFLOW') ?? false) &&
                    (d.deltas?.some((x) => x.direction === 'INFLOW') ?? false)
                );
                const primaryEv = supportedSwaps[0] ?? tx.decodedEvents[0];
                const ev = primaryEv;
                const human = humanizeActionTitle(
                  tx.raw.succeeded ? (ev?.actionType ?? 'UNKNOWN') : 'FAILED_TRANSACTION',
                  ev?.protocolSlug
                );
                const isExpanded = expandedSig === tx.raw.signature;
                const isMultiExpanded = expandedMultiSig === tx.raw.signature;
                const isForkingThis = forkingSig === tx.raw.signature;

                return (
                  <TactileCard
                    key={tx.raw.signature}
                    className={`p-4 sm:p-5 space-y-3 ${
                      txIdx === Math.min(scrubberIdx, allTransactions.length - 1)
                        ? 'border-[#BDFF69]'
                        : ''
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-md border ${human.badgeColor}`}
                          >
                            {human.subtitle}
                          </span>
                          {tx.raw.blockTime && (
                            <span className="text-xs text-slateMuted">
                              {new Date(tx.raw.blockTime * 1000).toLocaleString()}
                            </span>
                          )}
                        </div>
                        <div className="text-base font-bold text-porcelain">{human.title}</div>

                        {ev?.deltas && ev.deltas.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-0.5 tabular-nums">
                            {ev.deltas.map((d, dIdx) => (
                              <span
                                key={dIdx}
                                className={`text-xs font-mono px-2.5 py-1 rounded-lg bg-obsidian border border-white/10 ${
                                  d.direction === 'INFLOW' ? 'text-mint' : 'text-porcelain'
                                }`}
                              >
                                {d.direction === 'INFLOW' ? '+' : '-'}
                                {formatBaseAmount(d.deltaBase.replace('-', ''), d.decimals)}{' '}
                                {formatTokenSymbol(d.mint)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="text-xs font-mono text-slateMuted tabular-nums mr-1">
                          Fee {(Number(tx.raw.feeLamports) / 1e9).toFixed(5)} SOL
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSig(isExpanded ? null : tx.raw.signature)
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-white/15 px-3 py-2 text-xs text-slateMuted hover:text-porcelain min-h-[38px]"
                        >
                          <span>Evidence</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Prominent Decision Bar on Supported Trades OR Expandable Multi-Swap List OR Failed Explanation */}
                    {!tx.raw.succeeded ? (
                      <div className="pt-2 border-t border-[#FF6B6B]/40 text-xs font-medium text-[#FF6B6B]">
                        Failed onchain - Fee paid once by fee payer, no tokens moved. Failed transactions cannot be forked.
                      </div>
                    ) : unattributableLeg ? (
                      <div className="pt-2 border-t border-[#FFAA55]/40 text-xs font-medium text-[#FFAA55]">
                        {unattributableLeg.unsupportedReason ??
                          'The transaction contains two swaps, but the available records do not identify the amounts for each swap.'}
                      </div>
                    ) : supportedSwaps.length > 1 ? (
                      <div className="pt-2 border-t border-[#34354A] space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#75D7FF]">
                            <GitBranch className="w-3.5 h-3.5" />
                            Multiple swaps detected ({supportedSwaps.length}) - pick the exact swap to fork:
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMultiSig(isMultiExpanded ? null : tx.raw.signature)
                            }
                            className="inline-flex items-center gap-1 rounded-lg border-2 border-[#75D7FF] bg-[#101018] px-3 py-1.5 text-xs font-bold text-[#75D7FF]"
                          >
                            <span>{isMultiExpanded ? 'Hide swaps' : 'Choose swap to fork'}</span>
                            {isMultiExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>

                        {isMultiExpanded && (
                          <div className="space-y-2 pt-1">
                            {supportedSwaps.map((sw, sIdx) => {
                              const swHuman = humanizeActionTitle(sw.actionType, sw.protocolSlug);
                              const outflow = sw.deltas?.find((d) => d.direction === 'OUTFLOW');
                              const inflow = sw.deltas?.find((d) => d.direction === 'INFLOW');
                              const pairLabel =
                                outflow && inflow
                                  ? `${formatBaseAmount(outflow.deltaBase.replace('-', ''), outflow.decimals)} ${formatTokenSymbol(outflow.mint)} → ${formatBaseAmount(inflow.deltaBase, inflow.decimals)} ${formatTokenSymbol(inflow.mint)}`
                                  : sw.summary;

                              return (
                                <div
                                  key={sw.eventIdentity ?? `${tx.raw.signature}-${sIdx}`}
                                  className="rounded-xl border-2 border-[#34354A] bg-[#101018] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                >
                                  <div className="space-y-0.5 min-w-0">
                                    <div className="text-[11px] font-mono text-[#75D7FF]">
                                      Instruction #{(sw.ixIndex ?? sIdx) + 1} · {sw.protocolSlug} ·{' '}
                                      {swHuman.title}
                                    </div>
                                    <div className="text-xs font-bold text-[#FAF8F0] tabular-nums">
                                      {pairLabel}
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap gap-2 shrink-0">
                                    <ChunkyButton
                                      variant="primary"
                                      disabled={forkPersonalMutation.isPending}
                                      onClick={() => setEditorTarget({ tx, sw })}
                                      className="px-3.5 py-1.5 text-xs min-h-[36px]"
                                    >
                                      What would you have done?
                                    </ChunkyButton>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : tx.isCounterfactualSupported && supportedSwaps.length === 1 ? (
                      <div className="pt-2 border-t border-[#34354A] flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#63FF9D]">
                          <GitBranch className="w-3.5 h-3.5" />
                          Ready to fork this swap:
                        </span>
                        <div className="flex flex-wrap gap-2">
                          <ChunkyButton
                            variant="primary"
                            disabled={forkPersonalMutation.isPending}
                            onClick={() =>
                              setEditorTarget({ tx, sw: supportedSwaps[0]! })
                            }
                            className="px-4 py-2 text-xs min-h-[40px]"
                          >
                            {isForkingThis ? 'Preparing…' : 'What would you have done?'}
                          </ChunkyButton>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-[#34354A] text-xs text-[#B4B6C8]">
                        {tx.unsupportedReason}
                      </div>
                    )}

                    {/* Expandable Technical Evidence */}
                    {isExpanded && (
                      <div className="rounded-xl bg-[#101018] border-2 border-[#34354A] p-3.5 text-xs text-[#B4B6C8] space-y-1.5">
                        <div className="font-mono break-all text-[#75D7FF]">Signature: {tx.raw.signature}</div>
                        <div className="font-mono">
                          Slot #{tx.raw.slot} · Provider: {tx.raw.sourceProvider}
                          {ev?.eventIdentity ? ` · Event: ${ev.eventIdentity}` : ''}
                        </div>
                        {ev?.deltas && ev.deltas.length > 0 && (
                          <div className="space-y-1 pt-1 font-mono text-[11px] break-all">
                            {ev.deltas.map((d, dIdx) => (
                              <div key={dIdx}>
                                Mint {d.mint}: {d.deltaBase} raw units ({d.decimals} decimals)
                              </div>
                            ))}
                          </div>
                        )}
                        <Link
                          href={`/app/transaction/${tx.raw.signature}`}
                          className="inline-flex items-center gap-1 text-[#75D7FF] hover:underline pt-1 font-semibold"
                        >
                          <span>Open Explorer Evidence</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      </div>
                    )}
                  </TactileCard>
                );
              })}
              </div>
            </div>
          )}

          {/* Pagination Control */}
          {latestMeta.historyWindow.hasMore && latestMeta.historyWindow.nextCursor && (
            <div className="flex justify-center pt-2">
              <ChunkyButton
                variant="secondary"
                disabled={reconstructMutation.isPending}
                onClick={() =>
                  reconstructMutation.mutate({
                    walletAddress: latestMeta.walletAddress,
                    cursorToken: latestMeta.historyWindow.nextCursor!,
                    append: true,
                  })
                }
              >
                {reconstructMutation.isPending ? 'Loading more…' : 'Load more history'}
              </ChunkyButton>
            </div>
          )}
        </motion.div>
      )}

      {editorTarget && latestMeta && (() => {
        const { tx, sw } = editorTarget;
        const inputs: Record<string, string> = {};
        const outputs: Record<string, string> = {};
        const decimalsByMint: Record<string, number> = {
          So11111111111111111111111111111111111111112: 9,
        };
        for (const d of sw.deltas ?? []) {
          decimalsByMint[d.mint] = d.decimals;
          const abs = d.deltaBase.replace('-', '');
          if (d.direction === 'OUTFLOW') inputs[d.mint] = abs;
          else outputs[d.mint] = abs;
        }
        const editorEvent: DecisionEditorEvent = {
          id: sw.eventIdentity ?? tx.raw.signature,
          eventIdentity: sw.eventIdentity,
          sequenceIndex: 0,
          slot: tx.raw.slot,
          blockTime: tx.raw.blockTime,
          signature: tx.raw.signature,
          actionType: sw.actionType,
          protocolSlug: sw.protocolSlug,
          isExternalFlow: false,
          inputs,
          outputs,
          feeLamports: tx.raw.feeLamports || '0',
          decimalsByMint,
        };
        const balancesBefore: Record<string, string> = {};
        const verifiedMints: Record<string, boolean> = {};
        const wIdx =
          tx.raw.accountKeys?.findIndex((k) => k.pubkey === latestMeta.walletAddress) ?? -1;
        if (wIdx >= 0 && tx.raw.preBalances?.[wIdx] !== undefined) {
          balancesBefore['So11111111111111111111111111111111111111112'] = BigInt(
            tx.raw.preBalances[wIdx]!
          ).toString();
          verifiedMints['So11111111111111111111111111111111111111112'] = true;
        }
        // Sum all wallet-owned token accounts for the same mint (no fallback to current or trade amount)
        for (const tb of tx.raw.preTokenBalances ?? []) {
          if (tb.owner && tb.owner !== latestMeta.walletAddress) continue;
          const prev = BigInt(balancesBefore[tb.mint] ?? '0');
          balancesBefore[tb.mint] = (prev + BigInt(tb.uiTokenAmount.amount)).toString();
          verifiedMints[tb.mint] = true;
        }
        // Apply preceding decoded swaps in the same transaction when targeting a later instruction
        const targetSwIdx = tx.decodedEvents.findIndex(
          (d) => d.eventIdentity && d.eventIdentity === sw.eventIdentity
        );
        if (targetSwIdx > 0 && tx.raw.succeeded) {
          const isFeePayer = tx.raw.accountKeys?.[0]?.pubkey === latestMeta.walletAddress;
          if (isFeePayer && verifiedMints['So11111111111111111111111111111111111111112']) {
            const fee = BigInt(tx.raw.feeLamports || '0');
            const curSol = BigInt(balancesBefore['So11111111111111111111111111111111111111112'] ?? '0');
            balancesBefore['So11111111111111111111111111111111111111112'] = (
              curSol > fee ? curSol - fee : 0n
            ).toString();
          }
          for (let i = 0; i < targetSwIdx; i++) {
            const prevEv = tx.decodedEvents[i];
            for (const d of prevEv?.deltas ?? []) {
              const cur = BigInt(balancesBefore[d.mint] ?? '0');
              const abs = BigInt(d.deltaBase.replace('-', ''));
              if (d.direction === 'OUTFLOW') {
                balancesBefore[d.mint] = (cur > abs ? cur - abs : 0n).toString();
              } else {
                balancesBefore[d.mint] = (cur + abs).toString();
                verifiedMints[d.mint] = true;
              }
            }
          }
        }
        const primaryInMint =
          Object.keys(inputs)[0] ?? 'So11111111111111111111111111111111111111112';
        const holdingsVerified = Boolean(verifiedMints[primaryInMint]);
        const holdingsUnavailableReason = holdingsVerified
          ? undefined
          : `Historical ${formatTokenSymbol(primaryInMint)} holdings before this instruction could not be verified from transaction pre-balances.`;

        return (
          <DecisionEditorModal
            open={true}
            event={editorEvent}
            balancesBeforeEvent={balancesBefore}
            holdingsVerified={holdingsVerified}
            holdingsUnavailableReason={holdingsUnavailableReason}
            walletAddress={latestMeta.walletAddress}
            selectedSignature={tx.raw.signature}
            isSubmitting={forkPersonalMutation.isPending}
            onClose={() => setEditorTarget(null)}
            onSubmit={(payload) => {
              forkPersonalMutation.mutate({
                tx,
                eventIdentity: sw.eventIdentity,
                ...payload,
              });
            }}
          />
        );
      })()}
    </div>
  );
}

export default function TimeMachinePage() {
  return (
    <Suspense fallback={<div className="text-sm text-slateMuted">Loading Time Machine…</div>}>
      <TimeMachineInner />
    </Suspense>
  );
}
