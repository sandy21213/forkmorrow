'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { EvidenceBadge, type EvidenceLevelType } from '@forkmorrow/ui';
import {
  getTokenDecimals,
  type BranchRecord,
} from '@/components/BranchingTimeline';
import { ForkAtlasDiagram } from '@/components/ForkAtlasDiagram';
import type { ExplorerBranchRecord } from '@/lib/reality-layout';
import { compareBranches, type ComparableBranch } from '@/lib/compare';
import {
  ChunkyButton,
  TactileCard,
  formatBaseAmount,
  formatTokenSymbol,
  humanizeActionTitle,
} from '@/components/MotionPrimitives';
import { ArrowLeftRight, GitBranch, List, Share2 } from 'lucide-react';
import { ShareOnXButton, buildForkXPost } from '@/components/ShareOnXButton';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';

const SOL_MINT = 'So11111111111111111111111111111111111111112';

function UniverseDetailInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawViewParam = (searchParams.get('view') ?? '').toLowerCase();
  const initialViewMode: 'EXPLORE' | 'TIMELINE' | 'COMPARE' =
    rawViewParam === 'timeline'
      ? 'TIMELINE'
      : rawViewParam === 'compare'
        ? 'COMPARE'
        : 'EXPLORE';
  const [viewMode, setViewMode] = useState<'EXPLORE' | 'TIMELINE' | 'COMPARE'>(initialViewMode);
  const [showAllBranches, setShowAllBranches] = useState<boolean>(false);
  const [previewAsRecipient, setPreviewAsRecipient] = useState<boolean>(false);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    searchParams.get('branch') ?? ''
  );
  const rawEventParam = searchParams.get('event');
  const [hasExplicitEvent, setHasExplicitEvent] = useState<boolean>(
    rawEventParam !== null && rawEventParam !== ''
  );
  const [selectedEventSeq, setSelectedEventSeq] = useState<number>(
    Number(rawEventParam ?? 0)
  );

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['universe', id, previewAsRecipient],
    queryFn: async () => {
      const url = `/api/v1/universes/${id}${previewAsRecipient ? '?previewAs=recipient' : ''}`;
      const res = await fetch(url);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load universe');
      return json as {
        id: string;
        name: string;
        isPublic: boolean;
        isIllustrative: boolean;
        isOwner?: boolean;
        isRecipientPreview?: boolean;
        isAddressMasked?: boolean;
        isBalancesMasked?: boolean;
        canFork?: boolean;
        forkBlockedReason?: string | null;
        wallet: { address: string };
        decimalsByMint?: Record<string, number>;
        branches: BranchRecord[];
      };
    },
    retry: false,
  });

  const branches = data?.branches ?? [];
  const decimalsByMint = data?.decimalsByMint ?? {};

  useEffect(() => {
    if (branches.length > 0 && !selectedBranchId) {
      const latestAlt = [...branches].reverse().find((b) => !b.isBaseline) ?? branches[0];
      if (latestAlt) setSelectedBranchId(latestAlt.id);
    }
  }, [branches, selectedBranchId]);

  const handleSelectBranchAndEvent = (branchId: string, sequenceIndex: number) => {
    setSelectedBranchId(branchId);
    setSelectedEventSeq(sequenceIndex);
    setHasExplicitEvent(true);
    const params = new URLSearchParams(searchParams.toString());
    params.set('branch', branchId);
    params.set('event', String(sequenceIndex));
    router.replace(`/app/universe/${id}?${params.toString()}`, { scroll: false });
  };

  const handleSelectViewMode = (mode: 'EXPLORE' | 'TIMELINE' | 'COMPARE') => {
    setViewMode(mode);
    const params = new URLSearchParams(searchParams.toString());
    params.set('view', mode.toLowerCase());
    if (selectedBranchId) params.set('branch', selectedBranchId);
    if (hasExplicitEvent) params.set('event', String(selectedEventSeq));
    router.replace(`/app/universe/${id}?${params.toString()}`, { scroll: false });
  };

  const shareMutation = useMutation({
    mutationFn: async (nextPublic: boolean) => {
      const res = await fetch(`/api/v1/universes/${id}/share`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPublic: nextPublic }),
      });
      if (!res.ok) throw new Error('Only the universe owner can change sharing');
      return res.json();
    },
    onSuccess: () => refetch(),
  });

  const forkMutation = useMutation({
    mutationFn: async (params: {
      parentBranchId: string;
      targetEventId: string;
      mode: 'SKIP' | 'SCALE_50';
      policy: 'STRICT_REPLAY' | 'PROPORTIONAL_REPLAY' | 'HOLD_AFTER_FORK';
    }) => {
      const res = await fetch(`/api/v1/universes/${id}/fork`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parentBranchId: params.parentBranchId,
          name: params.mode === 'SKIP' ? 'Skipped Swap' : 'Bought Half (50%)',
          continuationPolicy: params.policy,
          modifications: [
            params.mode === 'SKIP'
              ? {
                  targetEventId: params.targetEventId,
                  modificationType: 'SKIP',
                  note: 'Skipped this swap in alternate timeline.',
                }
              : {
                  targetEventId: params.targetEventId,
                  modificationType: 'SCALE_INPUT',
                  scaleRatio: 0.5,
                  note: 'Bought half (50% of original swap size).',
                },
          ],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Fork simulation failed');
      return json as { universeId?: string; branch: { id: string } };
    },
    onSuccess: async (res) => {
      if (res.universeId && res.universeId !== id) {
        router.push(`/app/universe/${res.universeId}?branch=${res.branch?.id ?? ''}&event=${selectedEventSeq}`);
        return;
      }
      await refetch();
      if (res.branch?.id) {
        handleSelectBranchAndEvent(res.branch.id, selectedEventSeq);
      }
    },
  });

  if (isLoading) return <div className="text-sm text-slateMuted">Loading universe…</div>;
  if (error || !data?.id) {
    return (
      <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-6 text-sm text-amber-200">
        {error instanceof Error ? error.message : 'Universe not found or private.'}
      </div>
    );
  }

  const baseline = branches.find((b) => b.isBaseline) ?? branches[0];
  const activeBranch = branches.find((b) => b.id === selectedBranchId) ??
    [...branches].reverse().find((b) => !b.isBaseline) ??
    baseline;

  const latestRun = activeBranch?.simulationRuns?.[0];
  const summary = latestRun?.result?.summaryJson;
  const finalBalances = latestRun?.result?.finalBalancesJson ?? null;
  const manifest = latestRun?.manifest;

  // Backward-compatible derivation of first changed & first affected events (never misreport when data is older)
  const firstChanged =
    activeBranch?.events.find((e) => e.id === summary?.firstChangedEventId) ??
    activeBranch?.events.find((e) => e.sequenceIndex === summary?.firstChangedSequenceIndex) ??
    activeBranch?.events.find((e) => e.isModified);

  const brokenDep = activeBranch?.dependencies?.find(
    (d) => !d.isSatisfied || (d.resolution && d.resolution !== 'PROCEED')
  );

  const firstAffected =
    activeBranch?.events.find((e) => e.id === summary?.firstAffectedDownstreamEventId) ??
    activeBranch?.events.find((e) => e.sequenceIndex === summary?.firstAffectedSequenceIndex) ??
    (brokenDep
      ? activeBranch?.events.find((e) => e.id === brokenDep.targetEventId)
      : undefined) ??
    activeBranch?.events.find(
      (e) => e.status === 'FAILED_DEPENDENCY' || (e.status === 'SCALED' && e.id !== firstChanged?.id)
    );

  const brokenWarning = latestRun?.warnings?.find((w) => w.code === 'BROKEN_DEPENDENCY');
  const hasFailedDeps =
    Boolean(firstAffected) ||
    (latestRun?.result?.failedEventsCount ?? 0) > 0 ||
    Boolean(brokenWarning);

  const firstAffectedText =
    summary?.firstAffectedReason ??
    brokenWarning?.message ??
    (firstAffected
      ? `${humanizeActionTitle(firstAffected.actionType).title} was affected (${firstAffected.status}).`
      : hasFailedDeps
        ? 'A downstream trade was blocked by insufficient balance after your earlier change.'
        : activeBranch?.isBaseline
          ? 'This is the unmodified baseline timeline.'
          : 'All subsequent transactions remained valid under your new balances.');

  const safeAssumptions = Array.isArray(manifest?.assumptionsJson)
    ? (manifest.assumptionsJson as string[])
    : [];

  const compareHref = `/app/compare?universeId=${data.id}${
    baseline ? `&branchA=${baseline.id}` : ''
  }${activeBranch && activeBranch.id !== baseline?.id ? `&branchB=${activeBranch.id}` : ''}${
    hasExplicitEvent ? `&event=${selectedEventSeq}` : ''
  }`;

  const baselineSolRaw =
    summary?.baselineBalances?.[SOL_MINT] ??
    baseline?.simulationRuns?.[0]?.result?.finalBalancesJson?.[SOL_MINT] ??
    null;
  const altSolRaw = finalBalances?.[SOL_MINT] ?? null;
  const shareText = buildForkXPost({
    branchName: activeBranch?.name ?? data.name,
    baselineName: baseline?.name,
    baselineSol: baselineSolRaw ? `${formatBaseAmount(baselineSolRaw, 9)} SOL` : null,
    alternativeSol: altSolRaw ? `${formatBaseAmount(altSolRaw, 9)} SOL` : null,
    isBalancesMasked: data.isBalancesMasked,
  });

  return (
    <div className="space-y-6 min-w-0">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <EvidenceBadge
              level={
                data.isIllustrative
                  ? 'ILLUSTRATIVE_DEMO'
                  : (activeBranch?.evidenceLevel ?? 'MARKET_BASED_SIMULATION')
              }
            />
            <span className="text-xs font-mono text-slateMuted">
              {data.isPublic ? 'Shared' : 'Private'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight break-words">{data.name}</h1>
          <p className="text-xs font-mono text-slateMuted break-all mt-0.5">
            Wallet: {data.wallet.address}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link href={compareHref}>
            <ChunkyButton variant="primary" className="px-4 py-2 text-xs">
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Compare Side by Side</span>
            </ChunkyButton>
          </Link>
          <ShareOnXButton text={shareText} accentColor="#75D7FF" />
          {!data.isIllustrative && (
            <>
              {(data.isOwner || previewAsRecipient) && (
                <ChunkyButton
                  variant={previewAsRecipient ? 'aurora' : 'ghost'}
                  onClick={() => setPreviewAsRecipient((v) => !v)}
                  className="px-3.5 py-2 text-xs"
                >
                  <span>{previewAsRecipient ? 'Exit Recipient Preview' : 'Preview as recipient'}</span>
                </ChunkyButton>
              )}
              <ChunkyButton
                variant="secondary"
                onClick={() => shareMutation.mutate(!data.isPublic)}
                className="px-3.5 py-2 text-xs"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{data.isPublic ? 'Make Private' : 'Share Universe'}</span>
              </ChunkyButton>
            </>
          )}
        </div>
      </div>

      {data.isRecipientPreview && (
        <div className="rounded-xl border-2 border-[#75D7FF] bg-[#1C1C2A] p-3.5 text-xs text-[#75D7FF] font-semibold">
          Recipient preview - showing the exact server-masked response your shared-link viewers receive.
        </div>
      )}

      {/* Lead Result Summary + Structured Inspector */}
      {activeBranch && !activeBranch.isBaseline && (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-fm-divider bg-fm-panel p-5 space-y-1.5">
            <div className="text-[11px] font-mono font-bold uppercase text-fm-muted">1. Your change</div>
            <div className="text-sm font-extrabold text-fm-ink">{activeBranch.name}</div>
            <div className="text-xs text-fm-muted">
              {firstChanged?.notes ?? `Policy: ${activeBranch.continuationPolicy}`}
            </div>
          </div>

          <div className="rounded-2xl border border-fm-divider bg-fm-panel p-5 space-y-1.5">
            <div className="text-[11px] font-mono font-bold uppercase text-fm-muted">
              2. First consequence
            </div>
            <div className="text-sm font-extrabold text-fm-ink">
              {firstAffected
                ? humanizeActionTitle(firstAffected.actionType).title
                : hasFailedDeps
                  ? 'Downstream trade blocked'
                  : 'No downstream trade broke'}
            </div>
            <div className="text-xs text-fm-muted">{firstAffectedText}</div>
            {firstAffected && baseline && (
              <div className="pt-1.5">
                <Link
                  href={`/app/compare?universeId=${data.id}&branchA=${baseline.id}&branchB=${activeBranch.id}&event=${firstAffected.sequenceIndex}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-fm-divider bg-fm-elevated px-2.5 py-1 text-[11px] font-bold text-fm-ink hover:border-fm-focus"
                >
                  Jump to first consequence (Step #{firstAffected.sequenceIndex + 1})
                </Link>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-fm-divider bg-fm-panel p-5 space-y-2 tabular-nums">
            <div className="text-[11px] font-mono font-bold uppercase text-fm-muted">
              3. Ending token balances
            </div>
            {data?.isBalancesMasked ? (
              <div className="text-xs font-mono text-fm-muted">
                Balances hidden by creator&apos;s share privacy settings.
              </div>
            ) : finalBalances === null ? (
              <div className="text-xs text-fm-muted">
                Limited state: ending balances were not recorded for this legacy simulation run.
              </div>
            ) : Object.entries(finalBalances).length === 0 ? (
              <div className="text-xs text-fm-muted">0 tokens remaining</div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {Object.entries(finalBalances).map(([mint, amt]) => (
                  <span
                    key={mint}
                    className="rounded-lg border border-fm-divider bg-fm-elevated px-2.5 py-1 text-xs font-mono text-fm-ink"
                  >
                    {formatBaseAmount(amt, getTokenDecimals(mint, decimalsByMint))}{' '}
                    {formatTokenSymbol(mint)}
                  </span>
                ))}
              </div>
            )}
            <div className="space-y-1 text-[11px] text-fm-muted">
              <div>
                {latestRun?.result?.netValueUsd
                  ? `Est. USD Value: $${Number(latestRun.result.netValueUsd).toLocaleString()}`
                  : 'Historical USD value unavailable; exact token quantities shown above.'}
              </div>
              <CoinGeckoAttribution variant="inline" />
            </div>
          </div>
        </div>
      )}

      {forkMutation.isError && (
        <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
          {forkMutation.error.message}
        </div>
      )}

      {/* Single-View Switcher: Explore | Timeline | Compare */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Universe view modes"
          className="inline-flex items-center gap-1 rounded-xl border border-fm-divider bg-fm-panel p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'EXPLORE'}
            data-testid="universe-tab-explore"
            onClick={() => handleSelectViewMode('EXPLORE')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold ${
              viewMode === 'EXPLORE' ? 'bg-[#BDFF69] text-[#080B10]' : 'text-fm-muted hover:text-fm-ink'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>Explore</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'TIMELINE'}
            data-testid="universe-tab-timeline"
            onClick={() => handleSelectViewMode('TIMELINE')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold ${
              viewMode === 'TIMELINE' ? 'bg-[#BDFF69] text-[#080B10]' : 'text-fm-muted hover:text-fm-ink'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Timeline</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'COMPARE'}
            data-testid="universe-tab-compare"
            onClick={() => handleSelectViewMode('COMPARE')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold ${
              viewMode === 'COMPARE' ? 'bg-[#BDFF69] text-[#080B10]' : 'text-fm-muted hover:text-fm-ink'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Compare</span>
          </button>
        </div>

        {branches.length > 2 && viewMode === 'EXPLORE' && (
          <button
            type="button"
            onClick={() => setShowAllBranches((v) => !v)}
            className="min-h-[40px] rounded-xl border border-fm-divider bg-fm-panel px-3 py-1.5 text-xs font-semibold text-fm-ink hover:border-fm-focus"
          >
            {showAllBranches ? 'Focus selected branch' : `Show all branches (${branches.length})`}
          </button>
        )}
      </div>

      {/* Exactly ONE main view rendered at a time */}
      {viewMode === 'EXPLORE' && branches.length > 0 && (
        <div data-testid="universe-view-explore">
          <ForkAtlasDiagram
            variant="inspector"
            branches={
              (showAllBranches || branches.length <= 2
                ? branches
                : branches.filter((b) => b.isBaseline || b.id === activeBranch?.id)) as unknown as ExplorerBranchRecord[]
            }
            selectedBranchId={activeBranch?.id ?? ''}
            selectedEventSeq={selectedEventSeq}
            decimalsByMint={decimalsByMint}
            provenanceCaption={
              data.isIllustrative
                ? 'Simulation using demo history.'
                : 'Recorded transaction vs. simulated alternative.'
            }
            onSelectBranchAndEvent={handleSelectBranchAndEvent}
          />
        </div>
      )}

      {viewMode === 'TIMELINE' && activeBranch && (
        <section
          data-testid="universe-view-timeline"
          aria-label="Chronological timeline"
          className="rounded-2xl border border-fm-divider bg-fm-panel p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold text-fm-ink">{activeBranch.name}</h2>
              <EvidenceBadge level={activeBranch.evidenceLevel} compact />
            </div>
            {branches.length > 1 && (
              <select
                aria-label="Select branch in timeline"
                value={activeBranch.id}
                onChange={(e) => handleSelectBranchAndEvent(e.target.value, selectedEventSeq)}
                className="min-h-[40px] rounded-xl border border-fm-divider bg-fm-elevated px-3 py-1.5 text-xs font-semibold text-fm-ink"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <ol className="space-y-2.5">
            {activeBranch.events.map((ev) => {
              const isSelected = ev.sequenceIndex === selectedEventSeq;
              const isFailedOnchain = ev.status === 'FAILED_ONCHAIN' || ev.actionType === 'FAILED_TRANSACTION';
              const isBroken = ev.status === 'FAILED_DEPENDENCY';
              const canModify =
                (data.canFork ?? true) &&
                !isFailedOnchain &&
                (ev.actionType.includes('SWAP') || ev.actionType.includes('JUPITER') || ev.actionType.includes('RAYDIUM'));
              const statusLabel = isFailedOnchain
                ? 'Failed onchain'
                : isBroken
                  ? 'Blocked in simulation'
                  : ev.status === 'SKIPPED'
                    ? 'Skipped by you'
                    : ev.status.replace(/_/g, ' ');

              return (
                <li
                  key={ev.id}
                  className={`rounded-xl border p-3.5 transition-colors ${
                    isSelected
                      ? 'border-fm-focus bg-fm-elevated ring-2 ring-fm-focus/40'
                      : 'border-fm-divider bg-fm-elevated'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectBranchAndEvent(activeBranch.id, ev.sequenceIndex)}
                      aria-pressed={isSelected}
                      className="text-left flex-1 space-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-fm-focus rounded"
                    >
                      <div className="flex items-center gap-2 text-xs font-mono text-fm-muted">
                        <span>Step #{ev.sequenceIndex + 1}</span>
                        <span>·</span>
                        <span className="font-bold text-fm-ink">{statusLabel}</span>
                      </div>
                      <div className="text-sm font-bold text-fm-ink">
                        {humanizeActionTitle(ev.actionType).title}
                      </div>
                      {ev.notes && <p className="text-xs text-fm-muted">{ev.notes}</p>}
                    </button>

                    {canModify && (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={forkMutation.isPending}
                          onClick={() =>
                            forkMutation.mutate({
                              parentBranchId: activeBranch.id,
                              targetEventId: ev.id,
                              mode: 'SKIP',
                              policy: 'STRICT_REPLAY',
                            })
                          }
                          className="min-h-[36px] rounded-lg border border-fm-divider bg-fm-panel px-2.5 py-1 text-xs font-semibold text-fm-ink hover:border-fm-focus disabled:opacity-50"
                        >
                          Skip swap
                        </button>
                        <button
                          type="button"
                          disabled={forkMutation.isPending}
                          onClick={() =>
                            forkMutation.mutate({
                              parentBranchId: activeBranch.id,
                              targetEventId: ev.id,
                              mode: 'SCALE_50',
                              policy: 'PROPORTIONAL_REPLAY',
                            })
                          }
                          className="min-h-[36px] rounded-lg bg-[#BDFF69] px-2.5 py-1 text-xs font-bold text-[#080B10] hover:opacity-95 disabled:opacity-50"
                        >
                          Buy half
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {viewMode === 'COMPARE' && (
        <section
          data-testid="universe-view-compare"
          aria-label="Branch comparison"
          className="rounded-2xl border border-fm-divider bg-fm-panel p-5 space-y-4"
        >
          {(() => {
            const branchA = baseline;
            const branchB =
              activeBranch && activeBranch.id !== baseline?.id
                ? activeBranch
                : branches.find((b) => b.id !== baseline?.id) ?? baseline;
            const report = compareBranches(
              branchA as ComparableBranch | undefined,
              branchB as ComparableBranch | undefined,
              { selectedEventSeq, decimalsByMint },
            );
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-fm-muted">
                      Comparing at Step #{selectedEventSeq + 1}
                    </p>
                    <h2 className="text-base font-extrabold text-fm-ink">{report.headline}</h2>
                  </div>
                  <Link
                    href={compareHref}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#BDFF69] px-3.5 py-1.5 text-xs font-bold text-[#080B10]"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    Open full compare
                  </Link>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-fm-divider bg-fm-elevated p-3.5 space-y-1.5">
                    <div className="text-xs font-bold text-fm-muted">{branchA?.name ?? 'Branch A'}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {report.balancesAtSelectedEvent.a ? (
                        Object.entries(report.balancesAtSelectedEvent.a).map(([mint, amt]) => (
                          <span
                            key={mint}
                            className="rounded border border-fm-divider bg-fm-panel px-2 py-0.5 font-mono text-xs text-fm-ink"
                          >
                            {formatBaseAmount(amt, getTokenDecimals(mint, decimalsByMint))}{' '}
                            {formatTokenSymbol(mint)}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-fm-muted">Balance snapshot unavailable</span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-fm-divider bg-fm-elevated p-3.5 space-y-1.5">
                    <div className="text-xs font-bold text-fm-muted">{branchB?.name ?? 'Branch B'}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {report.balancesAtSelectedEvent.b ? (
                        Object.entries(report.balancesAtSelectedEvent.b).map(([mint, amt]) => (
                          <span
                            key={mint}
                            className="rounded border border-fm-divider bg-fm-panel px-2 py-0.5 font-mono text-xs text-fm-ink"
                          >
                            {formatBaseAmount(amt, getTokenDecimals(mint, decimalsByMint))}{' '}
                            {formatTokenSymbol(mint)}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-fm-muted">Balance snapshot unavailable</span>
                      )}
                    </div>
                  </div>
                </div>
              </>
            );
          })()}
        </section>
      )}

      {/* Nearby Structured Event Inspector - immediately below the active view */}
      {(() => {
        const baselineEv = baseline?.events.find((e) => e.sequenceIndex === selectedEventSeq);
        const branchEv = activeBranch?.events.find((e) => e.sequenceIndex === selectedEventSeq);
        if (!baselineEv && !branchEv) return null;
        return (
          <section
            aria-label="Event inspector"
            className="rounded-2xl border border-fm-divider bg-fm-panel p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-fm-ink">
                Inspector · Step #{selectedEventSeq + 1}
              </h2>
              <span className="text-xs font-mono text-fm-muted">
                {activeBranch?.name ?? 'Baseline'}
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-3 text-xs">
              <div className="rounded-xl border border-fm-divider bg-fm-elevated p-3 space-y-1">
                <div className="font-bold text-fm-muted">Original action</div>
                <div className="font-semibold text-fm-ink">
                  {baselineEv ? humanizeActionTitle(baselineEv.actionType).title : 'Not in baseline'}
                </div>
                {(() => {
                  const firstIn = Object.entries(baselineEv?.inputAssetsJson ?? {})[0];
                  if (!firstIn) return null;
                  const [mint, amount] = firstIn;
                  return (
                    <div className="font-mono text-fm-muted">
                      {formatBaseAmount(amount, getTokenDecimals(mint, decimalsByMint))}{' '}
                      {formatTokenSymbol(mint)}
                    </div>
                  );
                })()}
              </div>
              <div className="rounded-xl border border-fm-divider bg-fm-elevated p-3 space-y-1">
                <div className="font-bold text-fm-muted">Your change</div>
                <div className="font-semibold text-fm-ink">
                  {branchEv ? branchEv.status.replace(/_/g, ' ') : 'Unchanged'}
                </div>
                <div className="text-fm-muted">
                  {branchEv?.notes || (branchEv?.isModified ? 'Modified in this branch' : 'Same as recorded history')}
                </div>
              </div>
              <div className="rounded-xl border border-fm-divider bg-fm-elevated p-3 space-y-1">
                <div className="font-bold text-fm-muted">First consequence</div>
                <div className="text-fm-ink">{firstAffectedText}</div>
              </div>
            </div>
            <details className="rounded-xl border border-fm-divider bg-fm-elevated px-3 py-2 text-xs">
              <summary className="cursor-pointer font-semibold text-fm-ink">
                View evidence
              </summary>
              <div className="mt-2 space-y-1 font-mono text-[11px] text-fm-muted break-all">
                <div>Signature: {branchEv?.originalSignature || baselineEv?.originalSignature || 'Simulated / N/A'}</div>
                {safeAssumptions.length > 0 && (
                  <div>Assumptions: {safeAssumptions.join(' · ')}</div>
                )}
              </div>
            </details>
          </section>
        );
      })()}

      {/* Assumptions & Evidence Footer */}
      {manifest && (
        <TactileCard className="p-5 space-y-3">
          <div className="text-xs font-mono uppercase text-slateMuted">
            Simulation Assumptions &amp; Evidence
          </div>
          {safeAssumptions.length > 0 && (
            <ul className="space-y-1 text-xs text-slateMuted list-disc list-inside">
              {safeAssumptions.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          )}
          {manifest.startingStateHash && manifest.resultingStateHash && (
            <div className="text-[11px] font-mono text-slateMuted break-all">
              Starting State Hash: {manifest.startingStateHash.slice(0, 16)}… · Resulting State Hash:{' '}
              {manifest.resultingStateHash.slice(0, 16)}…
            </div>
          )}
        </TactileCard>
      )}
    </div>
  );
}

export default function UniverseDetailPage() {
  return (
    <Suspense fallback={<div className="text-sm text-slateMuted">Loading universe…</div>}>
      <UniverseDetailInner />
    </Suspense>
  );
}
