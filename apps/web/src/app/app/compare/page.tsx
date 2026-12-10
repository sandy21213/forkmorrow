'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { EvidenceBadge } from '@forkmorrow/ui';
import { ShareOnXButton, buildForkXPost } from '@/components/ShareOnXButton';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';
import { getTokenDecimals, type BranchRecord } from '@/components/BranchingTimeline';
import { compareBranches } from '@/lib/compare';
import {
  ChunkyButton,
  TactileCard,
  formatBaseAmount,
  formatTokenSymbol,
  humanizeActionTitle,
} from '@/components/MotionPrimitives';
import {
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Lock,
  Pause,
  Play,
  RefreshCw,
  SearchX,
  SkipBack,
  SkipForward,
} from 'lucide-react';

class ApiStatusError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

interface UniverseDetailPayload {
  id: string;
  name: string;
  isIllustrative: boolean;
  isAddressMasked?: boolean;
  isBalancesMasked?: boolean;
  wallet: { address: string };
  decimalsByMint?: Record<string, number>;
  branches: Array<
    BranchRecord & {
      initialBalancesJson?: Record<string, string> | null;
    }
  >;
}

function formatBalanceChips(
  balances: Record<string, string> | null | undefined,
  decimalsByMint: Record<string, number>,
  masked?: boolean,
  borderClass = 'border-[#34354A]'
) {
  if (masked) {
    return (
      <div className="text-xs font-mono text-[#FFAA55]">
        Balances hidden by creator&apos;s share privacy settings.
      </div>
    );
  }
  if (!balances) {
    return (
      <div className="text-xs text-[#FFAA55]">
        Balance snapshot unavailable at this point.
      </div>
    );
  }
  const entries = Object.entries(balances);
  if (entries.length === 0) {
    return <div className="text-xs text-[#B4B6C8]">0 tokens held</div>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {entries.map(([mint, amt]) => (
        <span
          key={mint}
          className={`rounded-lg border-2 ${borderClass} bg-[#101018] px-2.5 py-1 text-xs font-mono text-[#FAF8F0]`}
        >
          {formatBaseAmount(amt, getTokenDecimals(mint, decimalsByMint))}{' '}
          {formatTokenSymbol(mint)}
        </span>
      ))}
    </div>
  );
}

function CompareInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlUniverseId = searchParams.get('universeId') ?? '';
  const urlBranchA = searchParams.get('branchA') ?? '';
  const urlBranchB = searchParams.get('branchB') ?? '';
  const rawEventParam = searchParams.get('event');
  const parsedUrlEvent =
    rawEventParam !== null && rawEventParam !== '' && Number.isFinite(Number(rawEventParam))
      ? Number(rawEventParam)
      : null;

  const [selectedUniverseId, setSelectedUniverseId] = useState<string>(urlUniverseId);
  const [branchAId, setBranchAId] = useState<string>(urlBranchA);
  const [branchBId, setBranchBId] = useState<string>(urlBranchB);
  const [explicitEventSeq, setExplicitEventSeq] = useState<number | null>(parsedUrlEvent);
  const [showDetails, setShowDetails] = useState(false);

  // Sync state when URL searchParams change (e.g. direct links, reload, browser Back/Forward)
  useEffect(() => {
    setSelectedUniverseId(urlUniverseId);
    setBranchAId(urlBranchA);
    setBranchBId(urlBranchB);
    setExplicitEventSeq(parsedUrlEvent);
  }, [urlUniverseId, urlBranchA, urlBranchB, parsedUrlEvent]);

  const listQuery = useQuery({
    queryKey: ['universes-for-compare'],
    queryFn: async () => {
      const res = await fetch('/api/v1/universes');
      if (!res.ok) throw new ApiStatusError(res.status, 'Could not load universes list.');
      return res.json();
    },
  });

  const universes = (listQuery.data?.universes ?? []) as Array<{
    id: string;
    name: string;
    isIllustrative: boolean;
  }>;

  // Only pick a default universe when no universeId is in the URL
  useEffect(() => {
    if (!selectedUniverseId && !urlUniverseId && universes.length > 0) {
      const defaultU = universes[0];
      if (defaultU) setSelectedUniverseId(defaultU.id);
    }
  }, [selectedUniverseId, urlUniverseId, universes]);

  const detailQuery = useQuery({
    queryKey: ['compare-universe', selectedUniverseId],
    enabled: Boolean(selectedUniverseId),
    retry: 1,
    queryFn: async () => {
      const res = await fetch(`/api/v1/universes/${selectedUniverseId}`);
      if (!res.ok) {
        let msg = `Failed to load universe (${res.status})`;
        try {
          const j = (await res.json()) as { error?: string };
          if (j.error) msg = j.error;
        } catch {
          // ignore parse failure
        }
        throw new ApiStatusError(res.status, msg);
      }
      return res.json() as Promise<UniverseDetailPayload>;
    },
  });

  const universe = detailQuery.data;
  const branches = useMemo(() => universe?.branches ?? [], [universe]);
  const decimalsByMint = universe?.decimalsByMint ?? {};

  const syncUrl = useCallback(
    (uId: string, aId: string, bId: string, evSeq: number | null) => {
      const p = new URLSearchParams();
      if (uId) p.set('universeId', uId);
      if (aId) p.set('branchA', aId);
      if (bId) p.set('branchB', bId);
      if (evSeq !== null) p.set('event', String(evSeq));
      router.push(`/app/compare?${p.toString()}`, { scroll: false });
    },
    [router]
  );

  // Resolve defaults once branches arrive, preserving valid URL-selected branch IDs
  const resolvedBranchA = useMemo(() => {
    if (branches.length === 0) return undefined;
    return (
      branches.find((b) => b.id === branchAId) ??
      branches.find((b) => b.isBaseline) ??
      branches[0]
    );
  }, [branches, branchAId]);

  const resolvedBranchB = useMemo(() => {
    if (branches.length === 0) return undefined;
    return (
      branches.find((b) => b.id === branchBId) ??
      [...branches].reverse().find((b) => b.id !== resolvedBranchA?.id) ??
      branches[1] ??
      branches[0]
    );
  }, [branches, branchBId, resolvedBranchA]);

  const report = useMemo(
    () =>
      compareBranches(resolvedBranchA, resolvedBranchB, {
        selectedEventSeq: explicitEventSeq ?? undefined,
        decimalsByMint,
      }),
    [resolvedBranchA, resolvedBranchB, explicitEventSeq, decimalsByMint]
  );

  const stoppedEarlySeq = useMemo(() => {
    const sumB = resolvedBranchB?.simulationRuns?.[0]?.result?.summaryJson as
      | { stoppedEarlySequenceIndex?: number | null }
      | undefined;
    const sumA = resolvedBranchA?.simulationRuns?.[0]?.result?.summaryJson as
      | { stoppedEarlySequenceIndex?: number | null }
      | undefined;
    return typeof sumB?.stoppedEarlySequenceIndex === 'number'
      ? sumB.stoppedEarlySequenceIndex
      : typeof sumA?.stoppedEarlySequenceIndex === 'number'
        ? sumA.stoppedEarlySequenceIndex
        : null;
  }, [resolvedBranchA, resolvedBranchB]);

  const effectiveEventSeq =
    explicitEventSeq ?? stoppedEarlySeq ?? report.firstDivergence?.sequenceIndex ?? 0;

  const firstConsequenceRow = useMemo(() => {
    const seqFromSummary =
      (
        resolvedBranchB?.simulationRuns?.[0]?.result?.summaryJson as
          | { firstAffectedSequenceIndex?: number | null }
          | undefined
      )?.firstAffectedSequenceIndex ??
      (
        resolvedBranchA?.simulationRuns?.[0]?.result?.summaryJson as
          | { firstAffectedSequenceIndex?: number | null }
          | undefined
      )?.firstAffectedSequenceIndex;

    if (typeof seqFromSummary === 'number') {
      const matched = report.alignedRows.find((r) => r.sequenceIndex === seqFromSummary);
      if (matched) return matched;
    }

    // Fallback: follow persisted TimelineDependency on older branches lacking summaryJson consequence index
    const depTargetId =
      resolvedBranchB?.dependencies?.find((d) => !d.isSatisfied || d.resolution !== 'PROCEED')
        ?.targetEventId ??
      resolvedBranchA?.dependencies?.find((d) => !d.isSatisfied || d.resolution !== 'PROCEED')
        ?.targetEventId;
    if (depTargetId) {
      const depRow = report.alignedRows.find(
        (r) => r.eventB?.id === depTargetId || r.eventA?.id === depTargetId
      );
      if (depRow) return depRow;
    }

    return (
      report.alignedRows.find(
        (r) =>
          r.differed &&
          !r.eventA?.isModified &&
          !r.eventB?.isModified &&
          (r.eventB?.status === 'FAILED_DEPENDENCY' ||
            r.eventB?.status === 'SCALED' ||
            r.eventA?.status === 'FAILED_DEPENDENCY' ||
            r.eventA?.status === 'SCALED' ||
            r.sequenceIndex > (report.firstDivergence?.sequenceIndex ?? -1))
      ) ?? null
    );
  }, [report.alignedRows, report.firstDivergence, resolvedBranchA, resolvedBranchB]);

  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    if (!isPlaying || report.alignedRows.length === 0) return;
    const currentIdx = report.alignedRows.findIndex((r) => r.sequenceIndex === effectiveEventSeq);
    const nextRow = report.alignedRows[currentIdx + 1];
    if (!nextRow) {
      setIsPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      setExplicitEventSeq(nextRow.sequenceIndex);
      if (resolvedBranchA && resolvedBranchB) {
        syncUrl(selectedUniverseId, resolvedBranchA.id, resolvedBranchB.id, nextRow.sequenceIndex);
      }
      if (firstConsequenceRow && nextRow.sequenceIndex === firstConsequenceRow.sequenceIndex) {
        setIsPlaying(false);
      }
    }, 850);
    return () => clearTimeout(timer);
  }, [
    isPlaying,
    report.alignedRows,
    effectiveEventSeq,
    firstConsequenceRow,
    resolvedBranchA,
    resolvedBranchB,
    selectedUniverseId,
    syncUrl,
  ]);

  const errStatus =
    detailQuery.error instanceof ApiStatusError ? detailQuery.error.status : null;

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#FAF8F0]">
            Compare Timelines
          </h1>
          <p className="text-sm text-[#B4B6C8]">
            Compare any two branches side by side-baseline vs. alternate, or two alternatives.
          </p>
        </div>

        {universes.length > 0 && (
          <select
            aria-label="Select universe to compare"
            value={selectedUniverseId}
            onChange={(e) => {
              const nextU = e.target.value;
              setSelectedUniverseId(nextU);
              setBranchAId('');
              setBranchBId('');
              setExplicitEventSeq(null);
              syncUrl(nextU, '', '', null);
            }}
            className="rounded-xl border-2 border-[#34354A] bg-[#1C1C2A] px-3.5 py-2 text-sm text-[#FAF8F0] max-w-xs"
          >
            {universes.map((u) => (
              <option key={u.id} value={u.id}>
                {u.isIllustrative ? `[Original example] ${u.name}` : u.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {universe?.isIllustrative && (
        <div className="flex flex-wrap items-center gap-2">
          <EvidenceBadge level="ILLUSTRATIVE_DEMO" />
          <span className="text-xs text-[#B4B6C8]">
            Original example. Explore any real wallet in Time Machine anytime.
          </span>
        </div>
      )}

      {/* Distinct Loading, Access Denied, Missing, Failed Request, and <2 Branches States */}
      {!selectedUniverseId && listQuery.isLoading ? (
        <TactileCard className="p-6 text-center text-sm text-[#B4B6C8]">
          Loading available universes…
        </TactileCard>
      ) : detailQuery.isLoading ? (
        <TactileCard className="p-6 text-center space-y-2">
          <div className="text-sm font-bold text-[#FAF8F0]">Loading universe comparison…</div>
          <div className="text-xs text-[#B4B6C8]">
            Fetching branches and reconstructed events for comparison.
          </div>
        </TactileCard>
      ) : detailQuery.isError && errStatus === 403 ? (
        <TactileCard className="p-6 text-center space-y-3 border-[#FFAA55]">
          <Lock className="w-6 h-6 text-[#FFAA55] mx-auto" />
          <div className="text-sm font-bold text-[#FAF8F0]">Access denied to this private universe</div>
          <p className="text-xs text-[#B4B6C8] max-w-md mx-auto">
            {detailQuery.error.message} Connect the owner wallet to view it, or open your Multiverse.
          </p>
          <div className="flex justify-center gap-3 pt-1">
            <ChunkyButton variant="secondary" onClick={() => detailQuery.refetch()} className="text-xs px-3 py-2">
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </ChunkyButton>
            <Link href="/app/multiverse">
              <ChunkyButton variant="primary" className="text-xs px-3 py-2">
                <span>Back to Multiverse</span>
              </ChunkyButton>
            </Link>
          </div>
        </TactileCard>
      ) : detailQuery.isError && errStatus === 404 ? (
        <TactileCard className="p-6 text-center space-y-3 border-[#FFAA55]">
          <SearchX className="w-6 h-6 text-[#FFAA55] mx-auto" />
          <div className="text-sm font-bold text-[#FAF8F0]">Universe not found</div>
          <p className="text-xs text-[#B4B6C8]">
            The universe <span className="font-mono">{selectedUniverseId}</span> does not exist or was removed.
          </p>
          <Link href="/app/multiverse">
            <ChunkyButton variant="primary" className="text-xs px-3.5 py-2">
              <span>Browse Multiverse</span>
            </ChunkyButton>
          </Link>
        </TactileCard>
      ) : detailQuery.isError ? (
        <TactileCard className="p-6 text-center space-y-3 border-[#FF6B6B]">
          <AlertTriangle className="w-6 h-6 text-[#FF6B6B] mx-auto" />
          <div className="text-sm font-bold text-[#FAF8F0]">Could not load comparison</div>
          <p className="text-xs text-[#B4B6C8]">{detailQuery.error.message}</p>
          <ChunkyButton variant="primary" onClick={() => detailQuery.refetch()} className="text-xs px-4 py-2">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry (Keep Selection)</span>
          </ChunkyButton>
        </TactileCard>
      ) : detailQuery.isSuccess && branches.length < 2 ? (
        <TactileCard className="p-6 text-center space-y-3">
          <div className="text-sm font-bold text-[#FAF8F0]">
            This universe needs at least two branches to compare
          </div>
          <p className="text-xs text-[#B4B6C8]">
            Fork any supported swap from this timeline first, then return here to compare outcomes.
          </p>
          <Link
            href={`/app/universe/${selectedUniverseId}`}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#63FF9D] hover:underline"
          >
            <span>Open universe to create a fork</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </TactileCard>
      ) : detailQuery.isSuccess && resolvedBranchA && resolvedBranchB ? (
        <>
          {/* Branch Selectors */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="branch-a-select" className="block text-xs font-bold text-[#63FF9D] mb-1">
                Left Timeline (A)
              </label>
              <select
                id="branch-a-select"
                aria-label="Left timeline branch"
                value={resolvedBranchA.id}
                onChange={(e) => {
                  const nextA = e.target.value;
                  setBranchAId(nextA);
                  setExplicitEventSeq(null);
                  syncUrl(selectedUniverseId, nextA, resolvedBranchB.id, null);
                }}
                className="w-full rounded-xl border-2 border-[#63FF9D] bg-[#1C1C2A] px-3.5 py-2.5 text-sm font-bold text-[#FAF8F0]"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="branch-b-select" className="block text-xs font-bold text-[#AC8AFF] mb-1">
                Right Timeline (B)
              </label>
              <select
                id="branch-b-select"
                aria-label="Right timeline branch"
                value={resolvedBranchB.id}
                onChange={(e) => {
                  const nextB = e.target.value;
                  setBranchBId(nextB);
                  setExplicitEventSeq(null);
                  syncUrl(selectedUniverseId, resolvedBranchA.id, nextB, null);
                }}
                className="w-full rounded-xl border-2 border-[#AC8AFF] bg-[#1C1C2A] px-3.5 py-2.5 text-sm font-bold text-[#FAF8F0]"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Computed Comparison Callout (strictly A vs B) */}
          <TactileCard
            className={`p-5 flex flex-wrap items-start justify-between gap-3 ${
              report.outcome === 'IDENTICAL'
                ? 'border-[#75D7FF]'
                : report.outcome === 'INSUFFICIENT_EVIDENCE'
                  ? 'border-[#FFAA55]'
                  : 'border-[#FFAA55]'
            }`}
          >
            <div className="flex items-start gap-3 flex-1 min-w-[240px]">
              <AlertTriangle
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  report.outcome === 'IDENTICAL' ? 'text-[#75D7FF]' : 'text-[#FFAA55]'
                }`}
              />
              <div className="space-y-1">
                <div
                  className={`text-xs font-mono font-bold uppercase ${
                    report.outcome === 'IDENTICAL' ? 'text-[#75D7FF]' : 'text-[#FFAA55]'
                  }`}
                >
                  {report.outcome === 'IDENTICAL'
                    ? 'Identical Outcomes'
                    : report.outcome === 'INSUFFICIENT_EVIDENCE'
                      ? 'Insufficient Evidence'
                      : 'Branch A vs Branch B Divergence'}
                </div>
                <p className="text-sm font-medium text-[#FAF8F0]">{report.headline}</p>
              </div>
            </div>
            <ShareOnXButton
              accentColor="#FFAA55"
              text={buildForkXPost({
                branchName: resolvedBranchB.name,
                baselineName: resolvedBranchA.name,
                baselineSol: report.endingBalances.a?.['So11111111111111111111111111111111111111112']
                  ? `${formatBaseAmount(report.endingBalances.a['So11111111111111111111111111111111111111112'], 9)} SOL`
                  : null,
                alternativeSol: report.endingBalances.b?.['So11111111111111111111111111111111111111112']
                  ? `${formatBaseAmount(report.endingBalances.b['So11111111111111111111111111111111111111112'], 9)} SOL`
                  : null,
                isBalancesMasked: universe?.isBalancesMasked,
              })}
            />
          </TactileCard>

          {/* Ending Token Balances Side by Side */}
          <div className="grid gap-4 md:grid-cols-2 tabular-nums">
            <TactileCard className="p-5 space-y-3 border-[#63FF9D]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#63FF9D] truncate">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {resolvedBranchA.name}
                </span>
                <EvidenceBadge level={resolvedBranchA.evidenceLevel} compact />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#B4B6C8]">
                  Balances After Event #{effectiveEventSeq + 1}
                </div>
                {formatBalanceChips(
                  report.balancesAtSelectedEvent.a,
                  decimalsByMint,
                  universe?.isBalancesMasked,
                  'border-[#63FF9D]/60'
                )}
              </div>
              <div className="pt-2 border-t border-[#34354A] space-y-1">
                <div className="text-xs font-semibold text-[#B4B6C8]">
                  {stoppedEarlySeq !== null
                    ? `Through this event (Step #${stoppedEarlySeq + 1})`
                    : 'Ending Token Quantities'}
                </div>
                {formatBalanceChips(
                  report.endingBalances.a,
                  decimalsByMint,
                  universe?.isBalancesMasked,
                  'border-[#63FF9D]'
                )}
              </div>
            </TactileCard>

            <TactileCard className="p-5 space-y-3 border-[#AC8AFF]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-[#AC8AFF] truncate">
                  {resolvedBranchB.name}
                </span>
                <EvidenceBadge level={resolvedBranchB.evidenceLevel} compact />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#B4B6C8]">
                  Balances After Event #{effectiveEventSeq + 1}
                </div>
                {formatBalanceChips(
                  report.balancesAtSelectedEvent.b,
                  decimalsByMint,
                  universe?.isBalancesMasked,
                  'border-[#AC8AFF]/60'
                )}
              </div>
              <div className="pt-2 border-t border-[#34354A] space-y-1">
                <div className="text-xs font-semibold text-[#B4B6C8]">
                  {stoppedEarlySeq !== null
                    ? `Through this event (Step #${stoppedEarlySeq + 1})`
                    : 'Ending Token Quantities'}
                </div>
                {formatBalanceChips(
                  report.endingBalances.b,
                  decimalsByMint,
                  universe?.isBalancesMasked,
                  'border-[#AC8AFF]'
                )}
              </div>
            </TactileCard>
          </div>

          {/* Event-by-Event Aligned Comparison by Stable Identity */}
          <TactileCard className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-mono font-bold uppercase text-[#B4B6C8]">
                Event-by-Event Alignment (Click any row to inspect balances at that step)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    const idx = report.alignedRows.findIndex((r) => r.sequenceIndex === effectiveEventSeq);
                    const prev = report.alignedRows[Math.max(0, idx - 1)];
                    if (prev) {
                      setExplicitEventSeq(prev.sequenceIndex);
                      syncUrl(selectedUniverseId, resolvedBranchA.id, resolvedBranchB.id, prev.sequenceIndex);
                    }
                  }}
                  disabled={report.alignedRows.findIndex((r) => r.sequenceIndex === effectiveEventSeq) <= 0}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#34354A] bg-[#101018] px-2.5 py-1 text-xs font-bold text-[#FAF8F0] disabled:opacity-40"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                  <span>Previous event</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  disabled={report.alignedRows.length <= 1}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#63FF9D] bg-[#101018] px-2.5 py-1 text-xs font-bold text-[#63FF9D] disabled:opacity-40"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    const idx = report.alignedRows.findIndex((r) => r.sequenceIndex === effectiveEventSeq);
                    const next = report.alignedRows[Math.min(report.alignedRows.length - 1, idx + 1)];
                    if (next) {
                      setExplicitEventSeq(next.sequenceIndex);
                      syncUrl(selectedUniverseId, resolvedBranchA.id, resolvedBranchB.id, next.sequenceIndex);
                    }
                  }}
                  disabled={
                    report.alignedRows.findIndex((r) => r.sequenceIndex === effectiveEventSeq) >=
                    report.alignedRows.length - 1
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[#34354A] bg-[#101018] px-2.5 py-1 text-xs font-bold text-[#FAF8F0] disabled:opacity-40"
                >
                  <span>Next event</span>
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
                {firstConsequenceRow && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setExplicitEventSeq(firstConsequenceRow.sequenceIndex);
                      syncUrl(
                        selectedUniverseId,
                        resolvedBranchA.id,
                        resolvedBranchB.id,
                        firstConsequenceRow.sequenceIndex
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#FFAA55] bg-[#101018] px-2.5 py-1 text-xs font-bold text-[#FFAA55]"
                  >
                    <span>Jump to first consequence</span>
                  </button>
                )}
                <span className="text-xs font-mono text-[#75D7FF]">
                  Inspecting Step #{effectiveEventSeq + 1}
                </span>
              </div>
            </div>
            <div className="space-y-2">
              {report.alignedRows.map((row) => {
                const isSelected = row.sequenceIndex === effectiveEventSeq;
                const labelForStatus = (st?: string | null) => {
                  if (!st) return '-';
                  if (st === 'FAILED_ONCHAIN') return 'Failed onchain';
                  if (st === 'FAILED_DEPENDENCY') return 'Blocked in simulation';
                  if (st === 'SKIPPED') return 'Skipped by you';
                  if (st === 'UNKNOWN_STATUS') return 'Unknown status';
                  return st;
                };
                const colorForStatus = (st?: string | null) => {
                  if (st === 'FAILED_ONCHAIN') return 'text-[#FF6B6B]';
                  if (st === 'FAILED_DEPENDENCY') return 'text-[#FFAA55]';
                  if (st === 'SKIPPED') return 'text-[#B4B6C8]';
                  if (st === 'SCALED') return 'text-[#AC8AFF]';
                  return 'text-[#63FF9D]';
                };
                return (
                  <button
                    key={row.key}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setExplicitEventSeq(row.sequenceIndex);
                      syncUrl(
                        selectedUniverseId,
                        resolvedBranchA.id,
                        resolvedBranchB.id,
                        row.sequenceIndex
                      );
                    }}
                    className={`w-full text-left grid gap-2 md:grid-cols-2 rounded-xl border-2 p-3 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#75D7FF] ${
                      isSelected
                        ? 'border-[#75D7FF] bg-[#101018]'
                        : row.differed
                          ? 'border-[#FFAA55] bg-[#101018]'
                          : 'border-[#34354A] bg-[#101018]/70 hover:border-[#75D7FF]/60'
                    }`}
                  >
                    <div>
                      <span className="font-mono text-[#B4B6C8] mr-2">#{row.sequenceIndex + 1}</span>
                      <span className="font-bold text-[#FAF8F0]">
                        {row.eventA ? humanizeActionTitle(row.eventA.actionType).title : '-'}
                      </span>{' '}
                      <span className={`font-mono font-bold ${colorForStatus(row.eventA?.status)}`}>
                        ({labelForStatus(row.eventA?.status)})
                      </span>
                    </div>
                    <div>
                      <span className="font-mono text-[#B4B6C8] mr-2">#{row.sequenceIndex + 1}</span>
                      <span className="font-bold text-[#FAF8F0]">
                        {row.eventB ? humanizeActionTitle(row.eventB.actionType).title : '-'}
                      </span>{' '}
                      <span className={`font-mono font-bold ${colorForStatus(row.eventB?.status)}`}>
                        ({labelForStatus(row.eventB?.status)})
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </TactileCard>

          {/* Secondary Detail Panel (Fees, USD Estimates, Assumptions) */}
          <div className="rounded-2xl border-2 border-[#34354A] bg-[#1C1C2A] p-4">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-bold text-[#B4B6C8] hover:text-[#FAF8F0]"
            >
              <span>Fees, USD Estimates &amp; Assumptions</span>
              {showDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showDetails && (
              <div className="mt-4 pt-3 border-t border-[#34354A] space-y-2 text-xs text-[#B4B6C8] tabular-nums">
                <div>
                  Network Fees: {(Number(report.feesLamports.a) / 1e9).toFixed(6)} SOL ({resolvedBranchA.name}) vs{' '}
                  {(Number(report.feesLamports.b) / 1e9).toFixed(6)} SOL ({resolvedBranchB.name})
                </div>
                <div>
                  Wallet:{' '}
                  <span className="font-mono text-[#FAF8F0]">
                    {universe?.wallet.address}
                  </span>
                  {universe?.isAddressMasked && ' (Masked by creator)'}
                </div>
                <CoinGeckoAttribution variant="inline" className="pt-1" />
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

export default function ComparePage() {
  return (
    <Suspense fallback={<div className="text-sm text-[#B4B6C8]">Loading comparison…</div>}>
      <CompareInner />
    </Suspense>
  );
}
