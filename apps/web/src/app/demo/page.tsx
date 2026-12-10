'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { PublicNav } from '@/components/Shell';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';
import { RealityExplorer } from '@/components/RealityExplorer';
import type { BranchRecord } from '@/components/BranchingTimeline';
import {
  getBranchDecisionKey,
  orderGuidedBranches,
  parseGuidedExplorerParams,
  resolveBranchByDecisionKey,
  serializeGuidedExplorerParams,
  type ExplorerBranchRecord,
} from '@/lib/reality-layout';
import {
  ChunkyButton,
  TactileCard,
  formatBaseAmount,
  formatTokenSymbol,
  humanizeActionTitle,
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
import { createInteractionId, getOrCreateVisitId, trackAnalyticsEvent } from '@/lib/analytics';
import { EvidenceBadge, type EvidenceLevelType } from '@forkmorrow/ui';
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Play,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';

const SOL_MINT = 'So11111111111111111111111111111111111111112';

interface DemoEvent {
  id: string;
  eventIdentity?: string | null;
  sequenceIndex: number;
  slot: string;
  blockTime?: string | null;
  actionType: string;
  protocolSlug?: string | null;
  status: string;
  evidenceLevel: EvidenceLevelType;
  inputAssetsJson?: Record<string, string> | null;
  outputAssetsJson?: Record<string, string> | null;
  decimalsByMintJson?: Record<string, number> | null;
  feeLamports?: string;
  notes: string | null;
  valuationUsd: string | null;
}

interface DemoBranch {
  id: string;
  name: string;
  isBaseline: boolean;
  initialBalancesJson?: Record<string, string> | null;
  continuationPolicy: string;
  evidenceLevel: EvidenceLevelType;
  events: DemoEvent[];
}

export default function DemoPage() {
  const [amountInput, setAmountInput] = useState('2');
  const [prediction, setPrediction] = useState<'NONE' | 'FULL_SALE' | 'BREAKS'>('NONE');
  const [revealed, setRevealed] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  const [privateResult, setPrivateResult] = useState<{
    universeId: string;
    branchId: string;
    firstMod: Record<string, unknown>;
    pausedConflict: PausedConflictData | null;
    baselineBalances: Record<string, string>;
    alternativeBalances: Record<string, string>;
    stoppedEarlySeq: number | null;
  } | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);

  const [explorerBranchId, setExplorerBranchId] = useState<string>('');
  const [requestedKeyOrId, setRequestedKeyOrId] = useState<string | null>(null);
  const [urlInitialized, setUrlInitialized] = useState<boolean>(false);
  const [explorerEventSeq, setExplorerEventSeq] = useState<number>(1);
  const [consequenceRevealed, setConsequenceRevealed] = useState<boolean>(false);
  const [staleLinkNotice, setStaleLinkNotice] = useState<boolean>(false);

  useEffect(() => {
    const visitId = getOrCreateVisitId();
    trackAnalyticsEvent('demo_started', `demo_start_${visitId}`, { surface: 'demo' });

    const applySearch = (searchStr: string) => {
      const parsed = parseGuidedExplorerParams(searchStr);
      setRequestedKeyOrId(parsed.reality);
      setExplorerBranchId(''); // re-resolve against branches
      if (parsed.reality === 'BUY_LESS_STRICT' || parsed.reality === 'BUY_LESS_HOLD' || parsed.reality === 'BUY_LESS') {
        setAmountInput('5');
      } else if (parsed.reality === 'SKIP_STRICT' || parsed.reality === 'SKIP') {
        setAmountInput('0');
      }
      if (parsed.eventSeq !== null) {
        setExplorerEventSeq(parsed.eventSeq);
      }
      setConsequenceRevealed(parsed.reveal ?? true);
      setUrlInitialized(true);
      if (parsed.openEditor) {
        setEditorOpen(true);
      }
    };

    if (typeof window !== 'undefined') {
      applySearch(window.location.search);
      const onPopState = () => applySearch(window.location.search);
      window.addEventListener('popstate', onPopState);
      return () => window.removeEventListener('popstate', onPopState);
    }
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: ['demo-universe'],
    queryFn: async () => {
      const res = await fetch('/api/v1/demo/universe');
      if (!res.ok) throw new Error('Failed to load demo universe');
      return res.json() as Promise<{
        universe: {
          id: string;
          name: string;
          description: string;
          wallet: { address: string };
          decimalsByMint?: Record<string, number>;
          branches: DemoBranch[];
        };
      }>;
    },
  });

  const universe = data?.universe;
  const branches = useMemo(
    () =>
      orderGuidedBranches(
        (universe?.branches ?? []) as unknown as ExplorerBranchRecord[]
      ) as unknown as DemoBranch[],
    [universe?.branches]
  );
  const baseline = branches.find((b) => b.isBaseline) ?? branches[0];

  useEffect(() => {
    if (!urlInitialized || branches.length === 0) return;
    if (explorerBranchId && branches.some((b) => b.id === explorerBranchId)) return;

    const resolved = resolveBranchByDecisionKey(
      branches as unknown as ExplorerBranchRecord[],
      requestedKeyOrId
    );
    if (resolved.branch) {
      setExplorerBranchId(resolved.branch.id);
      if (resolved.recoveredFromStaleLink && requestedKeyOrId) {
        setStaleLinkNotice(true);
      }
    }
  }, [urlInitialized, branches, explorerBranchId, requestedKeyOrId]);
  const targetEvent = useMemo(
    () =>
      baseline?.events.find((e) => e.actionType.includes('SWAP')) ?? baseline?.events[1] ?? null,
    [baseline]
  );

  const editorEvent: DecisionEditorEvent | null = useMemo(() => {
    if (!targetEvent) return null;
    return {
      id: targetEvent.id,
      eventIdentity: targetEvent.eventIdentity ?? undefined,
      sequenceIndex: targetEvent.sequenceIndex,
      slot: Number(targetEvent.slot),
      blockTime: targetEvent.blockTime ? Math.floor(new Date(targetEvent.blockTime).getTime() / 1000) : null,
      actionType: targetEvent.actionType,
      protocolSlug: targetEvent.protocolSlug ?? 'jupiter-v6',
      isExternalFlow: false,
      inputs: targetEvent.inputAssetsJson ?? { [SOL_MINT]: '10000000000' },
      outputs: targetEvent.outputAssetsJson ?? {},
      feeLamports: String(targetEvent.feeLamports ?? '10000'),
      decimalsByMint: {
        ...(universe?.decimalsByMint ?? {}),
        ...(targetEvent.decimalsByMintJson ?? {}),
      },
      notes: targetEvent.notes ?? undefined,
    };
  }, [targetEvent, universe?.decimalsByMint]);

  const balancesBeforeTarget: Record<string, string> = useMemo(
    () => baseline?.initialBalancesJson ?? { [SOL_MINT]: '15000000000' },
    [baseline]
  );

  const forkMutation = useMutation({
    mutationFn: async (payload: {
      customInputAmountBase?: string;
      amountStr?: string;
      continuationPolicy:
        | 'STRICT_REPLAY'
        | 'PROPORTIONAL_REPLAY'
        | 'HOLD_AFTER_FORK'
        | 'MANUAL_TIMELINE';
      mode: 'SKIP' | 'SCALE_50' | 'CUSTOM' | 'UNCHANGED';
    }) => {
      if (!universe || !baseline || !targetEvent) throw new Error('Demo not loaded');
      let customBase = payload.customInputAmountBase;
      if (!customBase && payload.amountStr !== undefined) {
        const previewIx = createInteractionId();
        const previewRes = await fetch('/api/v1/decisions/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            universeId: universe.id,
            parentBranchId: baseline.id,
            event: editorEvent,
            balancesBeforeEvent: balancesBeforeTarget,
            amountInput: payload.amountStr,
          }),
        });
        const pj = (await previewRes.json()) as {
          preview?: { valid: boolean; proposedInputBase: string; errorMessage?: string };
        };
        if (!previewRes.ok || !pj.preview?.valid) {
          throw new Error(pj.preview?.errorMessage || 'Invalid amount');
        }
        customBase = pj.preview.proposedInputBase;
        trackAnalyticsEvent('valid_decision_preview', previewIx, {
          surface: 'demo',
        });
      }

      const mod =
        payload.mode === 'SKIP' || customBase === '0'
          ? {
              targetEventId: targetEvent.id,
              targetEventIdentity: targetEvent.eventIdentity ?? undefined,
              modificationType: 'SKIP',
              note: 'Skipped BONK swap in interactive demo',
            }
          : {
              targetEventId: targetEvent.id,
              targetEventIdentity: targetEvent.eventIdentity ?? undefined,
              modificationType: 'SCALE_INPUT',
              customInputAmountBase: customBase ?? '2000000000',
            };

      const label =
        mod.modificationType === 'SKIP'
          ? 'Skipped BONK swap'
          : `Spent ${payload.amountStr ?? amountInput} SOL`;

      const res = await fetch(`/api/v1/universes/${universe.id}/fork`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parentBranchId: baseline.id,
          name: label,
          continuationPolicy: payload.continuationPolicy,
          modifications: [mod],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Fork failed');

      trackAnalyticsEvent('consequence_revealed', createInteractionId(), {
        surface: 'demo',
        hasConflict: Boolean(json.pausedConflict),
      });
      if (!json.pausedConflict) {
        trackAnalyticsEvent('replay_completed', createInteractionId(), {
          surface: 'demo',
          stoppedEarly: false,
        });
      }
      return { json, mod };
    },
    onSuccess: ({ json, mod }) => {
      setEditorOpen(false);
      setRevealed(true);
      setResolveError(null);
      setPrivateResult({
        universeId: json.universeId,
        branchId: json.branch?.id,
        firstMod: mod,
        pausedConflict: json.pausedConflict ?? null,
        baselineBalances: json.output?.comparison?.baselineBalances ?? {},
        alternativeBalances: json.output?.comparison?.alternativeBalances ?? {},
        stoppedEarlySeq: json.stoppedEarlySequenceIndex ?? null,
      });
    },
  });

  const resolveDemoConflictMutation = useMutation({
    mutationFn: async (payload: {
      resolutionAction: 'SELL_AVAILABLE' | 'CUSTOM_AMOUNT' | 'SKIP_EVENT' | 'STOP_AND_COMPARE';
      customAmountInput?: string;
    }) => {
      if (!privateResult || !privateResult.pausedConflict) {
        throw new Error('No paused conflict');
      }
      setResolveError(null);
      const conflict = privateResult.pausedConflict;

      const res = await fetch(
        `/api/v1/universes/${privateResult.universeId}/branches/${privateResult.branchId}/resolve-conflict`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            conflictSequenceIndex: conflict.sequenceIndex,
            conflictEventIdentity: conflict.eventIdentity,
            missingMint: conflict.missingMint,
            decimals: conflict.decimals,
            availableAfterFeesBase: conflict.availableAfterFeesBase,
            resolutionAction: payload.resolutionAction,
            customAmountInput: payload.customAmountInput,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not resolve conflict');
      trackAnalyticsEvent('second_decision_completed', createInteractionId(), {
        surface: 'demo',
        actionKind: payload.resolutionAction,
      });
      if (!json.pausedConflict) {
        trackAnalyticsEvent('replay_completed', createInteractionId(), {
          surface: 'demo',
          stoppedEarly: payload.resolutionAction === 'STOP_AND_COMPARE',
        });
      }
      return json;
    },
    onSuccess: (json) => {
      setPrivateResult((prev) =>
        prev
          ? {
              ...prev,
              branchId: json.branch?.id ?? prev.branchId,
              pausedConflict: json.pausedConflict ?? null,
              baselineBalances: json.output?.comparison?.baselineBalances ?? prev.baselineBalances,
              alternativeBalances:
                json.output?.comparison?.alternativeBalances ?? prev.alternativeBalances,
              stoppedEarlySeq: json.stoppedEarlySequenceIndex ?? prev.stoppedEarlySeq,
            }
          : prev
      );
    },
    onError: (err) => {
      setResolveError(err instanceof Error ? err.message : 'Resolution failed');
    },
  });

  return (
    <div className="min-h-screen flex flex-col bg-[#080B10] text-[#EDEDE4]">
      <PublicNav />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase text-[#63FF9D] mb-2">
              <GitBranch className="w-3.5 h-3.5" />
              <span>Playable Solana Example · Private Guest Session · Zero Wallet Needed</span>
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-[#FAF8F0]">
              You spent 10 SOL. How much would you spend instead?
            </h1>
            <p className="mt-1.5 text-sm text-[#B4B6C8] max-w-2xl">
              Try any SOL amount below. Your custom branch stays private to your browser session while
              the shared 4-branch example remains unchanged for everyone else.
            </p>
          </div>
          <EvidenceBadge level="ILLUSTRATIVE_DEMO" />
        </div>

        {/* Playable Decision Studio */}
        <TactileCard className="p-5 sm:p-6 border-[#63FF9D] space-y-5">
          <div className="grid gap-4 md:grid-cols-12 items-end">
            <div className="md:col-span-5 space-y-2">
              <label
                htmlFor="demo-sol-amount"
                className="block text-xs font-bold text-[#75D7FF]"
              >
                1. Enter SOL to spend instead of 10 SOL
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="demo-sol-amount"
                  type="text"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-28 rounded-xl border-2 border-[#75D7FF] bg-[#101018] px-3 py-2 text-base font-mono font-extrabold text-[#FAF8F0]"
                />
                {[
                  { label: '0% (Skip)', val: '0' },
                  { label: '2 SOL', val: '2' },
                  { label: '50% (5 SOL)', val: '5' },
                  { label: '100% (10 SOL)', val: '10' },
                ].map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => setAmountInput(q.val)}
                    className={`rounded-xl border-2 px-3 py-2 text-xs font-extrabold transition-colors ${
                      amountInput === q.val
                        ? 'border-[#63FF9D] bg-[#63FF9D] text-[#101018]'
                        : 'border-[#34354A] bg-[#101018] text-[#FAF8F0] hover:border-[#63FF9D]'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-4 space-y-2">
              <div className="text-xs font-bold text-[#AC8AFF]">
                2. Optional prediction: Will your later 52M BONK sale still go through?
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'BREAKS', label: 'No, it breaks' },
                  { id: 'FULL_SALE', label: 'Yes, full sale' },
                  { id: 'NONE', label: 'Just reveal' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPrediction(opt.id as typeof prediction)}
                    className={`rounded-lg border px-2 py-2 text-[11px] font-bold ${
                      prediction === opt.id
                        ? 'border-[#AC8AFF] bg-[#AC8AFF] text-[#101018]'
                        : 'border-[#34354A] bg-[#101018] text-[#B4B6C8]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-3 flex flex-col gap-2">
              <ChunkyButton
                variant="primary"
                disabled={isLoading || forkMutation.isPending || !targetEvent}
                onClick={() =>
                  forkMutation.mutate({
                    amountStr: amountInput,
                    mode: amountInput === '0' ? 'SKIP' : 'CUSTOM',
                    continuationPolicy: 'MANUAL_TIMELINE',
                  })
                }
                className="w-full"
              >
                <Play className="w-4 h-4" />
                <span>{forkMutation.isPending ? 'Simulating…' : 'Test & Reveal Outcome'}</span>
              </ChunkyButton>
              <button
                type="button"
                onClick={() => setEditorOpen(true)}
                disabled={!editorEvent}
                className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#75D7FF] hover:underline"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Open full decision editor</span>
              </button>
            </div>
          </div>

          {forkMutation.isError && (
            <div
              role="alert"
              className="rounded-xl border border-[#FF6B6B] bg-[#101018] p-3 text-xs font-bold text-[#FF6B6B]"
            >
              {forkMutation.error instanceof Error
                ? forkMutation.error.message
                : 'Could not run simulation'}
            </div>
          )}
        </TactileCard>

        {/* Private Consequence + Interactive Pause Resolver */}
        {revealed && privateResult && (
          <div className="space-y-4">
            {prediction !== 'NONE' && (
              <div className="rounded-xl border-2 border-[#75D7FF] bg-[#1C1C2A] p-4 text-xs font-bold text-[#FAF8F0]">
                {privateResult.pausedConflict
                  ? prediction === 'BREAKS'
                    ? 'Spot on! Buying less BONK meant your timeline did not hold the 52M BONK needed for the later sale.'
                    : 'Not quite - buying less BONK meant you held fewer tokens when the 52M BONK sale arrived.'
                  : 'Your timeline had enough BONK for the later trade to execute.'}
              </div>
            )}

            {privateResult.pausedConflict && (
              <ConflictResolverPanel
                conflict={privateResult.pausedConflict}
                isResolving={resolveDemoConflictMutation.isPending}
                errorMessage={resolveError}
                onResolve={(payload) => resolveDemoConflictMutation.mutate(payload)}
              />
            )}

            <TactileCard className="p-5 border-[#AC8AFF] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-sm font-extrabold text-[#63FF9D]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {privateResult.stoppedEarlySeq !== null
                      ? `Balances Through Step #${privateResult.stoppedEarlySeq + 1}`
                      : 'Your Private Alternate Balances vs. Original'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/app/compare?universeId=${privateResult.universeId}&branchB=${privateResult.branchId}`}>
                    <ChunkyButton variant="secondary" className="px-3.5 py-2 text-xs">
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      <span>Open in Compare</span>
                    </ChunkyButton>
                  </Link>
                  <Link href="/app/time-machine">
                    <ChunkyButton variant="primary" className="px-3.5 py-2 text-xs">
                      <span>Try this with my wallet</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </ChunkyButton>
                  </Link>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2 tabular-nums text-xs">
                <div className="rounded-xl border border-[#63FF9D] bg-[#101018] p-4 space-y-2">
                  <div className="font-mono font-bold text-[#63FF9D]">ORIGINAL REALITY</div>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(privateResult.baselineBalances).map(([mint, amt]) => (
                      <span
                        key={mint}
                        className="rounded-lg border border-[#34354A] bg-[#1C1C2A] px-2.5 py-1 font-mono font-bold"
                      >
                        {formatBaseAmount(
                          amt,
                          mint === SOL_MINT ? 9 : mint.startsWith('DezX') ? 5 : 6
                        )}{' '}
                        {formatTokenSymbol(mint)}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[#AC8AFF] bg-[#101018] p-4 space-y-2">
                  <div className="font-mono font-bold text-[#AC8AFF]">YOUR PRIVATE ALTERNATE</div>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(privateResult.alternativeBalances).map(([mint, amt]) => (
                      <span
                        key={mint}
                        className="rounded-lg border border-[#AC8AFF] bg-[#1C1C2A] px-2.5 py-1 font-mono font-bold"
                      >
                        {formatBaseAmount(
                          amt,
                          mint === SOL_MINT ? 9 : mint.startsWith('DezX') ? 5 : 6
                        )}{' '}
                        {formatTokenSymbol(mint)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </TactileCard>
          </div>
        )}

        {/* Shared Immutable 4-Branch Example Explorer */}
        <div className="space-y-2">
          {staleLinkNotice && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FF7657] bg-[#1A2029] px-4 py-2.5 text-xs text-[#EDEDE4]"
            >
              <span>
                That saved reality link is no longer available. Showing the original BONK example instead.
              </span>
              <button
                type="button"
                onClick={() => {
                  setStaleLinkNotice(false);
                  if (baseline) {
                    setExplorerBranchId(baseline.id);
                    setExplorerEventSeq(1);
                    window.history.replaceState(null, '', '/demo?decision=ORIGINAL&event=1');
                  }
                }}
                className="font-mono font-bold text-[#BDFF69] hover:underline"
              >
                Reset to Original
              </button>
            </div>
          )}
          <div className="flex items-center justify-between text-xs text-[#89919E]">
            <span className="inline-flex items-center gap-1.5 font-mono font-bold uppercase text-[#BDFF69]">
              <Sparkles className="w-3.5 h-3.5" />
              Shared 4-Branch Reference Example (Immutable)
            </span>
            {universe && (
              <div className="flex flex-wrap items-center gap-4">
                <CoinGeckoAttribution variant="inline" />
                <Link
                  href={`/app/compare?universeId=${universe.id}`}
                  className="font-bold text-[#BDFF69] hover:underline"
                >
                  Compare all 4 example branches →
                </Link>
              </div>
            )}
          </div>
          {isLoading ? (
            <div className="flex h-[380px] items-center justify-center rounded-2xl border border-[#2B3340] bg-[#080B10] text-sm font-mono text-[#89919E]">
              Loading Reality Explorer…
            </div>
          ) : (
            <RealityExplorer
              branches={branches as unknown as BranchRecord[]}
              selectedBranchId={explorerBranchId || (baseline?.id ?? '')}
              selectedEventSeq={explorerEventSeq}
              decimalsByMint={universe?.decimalsByMint ?? {}}
              mode="inspector"
              enableRevealGate={true}
              consequenceRevealed={consequenceRevealed}
              provenanceCaption="Simulation using demo history."
              onTryAnotherAmount={() => setEditorOpen(true)}
              onRevealConsequence={(seq) => {
                setConsequenceRevealed(true);
                setExplorerEventSeq(seq);
                const curBranch = branches.find((b) => b.id === explorerBranchId) ?? baseline;
                const dKey = curBranch
                  ? getBranchDecisionKey(curBranch as unknown as ExplorerBranchRecord)
                  : null;
                if (typeof window !== 'undefined' && curBranch) {
                  const qs = serializeGuidedExplorerParams({
                    reality: dKey ?? curBranch.id,
                    event: seq,
                    reveal: true,
                  });
                  window.history.pushState(null, '', `/demo?${qs}`);
                }
              }}
              onSelectBranchAndEvent={(branchId, seq) => {
                const branchChanged = branchId !== explorerBranchId;
                const nextReveal = branchChanged ? false : consequenceRevealed;
                setExplorerBranchId(branchId);
                setExplorerEventSeq(seq);
                if (branchChanged) setConsequenceRevealed(false);
                const matchedBranch = branches.find((b) => b.id === branchId);
                const dKey = matchedBranch
                  ? getBranchDecisionKey(matchedBranch as unknown as ExplorerBranchRecord)
                  : null;
                if (typeof window !== 'undefined') {
                  const qs = serializeGuidedExplorerParams({
                    reality: dKey ?? branchId,
                    event: seq,
                    reveal: nextReveal,
                  });
                  if (branchChanged) {
                    window.history.pushState(null, '', `/demo?${qs}`);
                  } else {
                    window.history.replaceState(null, '', `/demo?${qs}`);
                  }
                }
              }}
            />
          )}
        </div>
      </main>

      <DecisionEditorModal
        open={editorOpen}
        event={editorEvent}
        balancesBeforeEvent={balancesBeforeTarget}
        holdingsVerified={true}
        universeId={universe?.id}
        parentBranchId={baseline?.id}
        isSubmitting={forkMutation.isPending}
        onClose={() => setEditorOpen(false)}
        onSubmit={(payload: DecisionSubmitPayload) => {
          forkMutation.mutate({
            customInputAmountBase: payload.customInputAmountBase,
            amountStr: payload.amountInput,
            continuationPolicy: payload.continuationPolicy,
            mode: payload.mode,
          });
        }}
      />
    </div>
  );
}
