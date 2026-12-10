'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { EvidenceBadge, type EvidenceLevelType } from '@forkmorrow/ui';
import {
  ChunkyButton,
  formatBaseAmount,
  formatTokenSymbol,
  humanizeActionTitle,
  SPRING_SMOOTH,
} from './MotionPrimitives';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  PauseCircle,
  SkipForward,
  XCircle,
} from 'lucide-react';

export interface TimelineEventNode {
  id: string;
  sequenceIndex: number;
  slot: string;
  blockTime?: string | null;
  originalSignature?: string | null;
  actionType: string;
  protocolSlug?: string | null;
  status: string;
  evidenceLevel: EvidenceLevelType | string;
  inputAssetsJson: Record<string, string>;
  outputAssetsJson: Record<string, string>;
  decimalsByMintJson?: Record<string, number> | null;
  feeLamports?: string;
  valuationUsd?: string | null;
  notes: string | null;
  isModified: boolean;
}

export interface TimelineDependencyRecord {
  id: string;
  sourceEventId: string;
  targetEventId: string;
  dependencyType: string;
  mintAddress: string | null;
  isSatisfied: boolean;
  resolution: string | null;
}

export interface BranchRecord {
  id: string;
  name: string;
  parentBranchId: string | null;
  forkSlot?: string | null;
  forkSignature?: string | null;
  isBaseline: boolean;
  continuationPolicy: string;
  evidenceLevel: EvidenceLevelType | string;
  events: TimelineEventNode[];
  dependencies?: TimelineDependencyRecord[];
  simulationRuns?: Array<{
    manifest?: {
      startingStateHash?: string;
      resultingStateHash?: string;
      assumptionsJson?: unknown;
      priceReferencesJson?: unknown;
    } | null;
    result?: {
      finalBalancesJson?: Record<string, string> | null;
      netValueUsd?: string | null;
      unvaluedAssetsCount?: number;
      failedEventsCount?: number;
      skippedEventsCount?: number;
      summaryJson?: {
        firstChangedEventId?: string | null;
        firstAffectedDownstreamEventId?: string | null;
        firstChangedSequenceIndex?: number | null;
        firstAffectedSequenceIndex?: number | null;
        firstAffectedReason?: string | null;
        baselineBalances?: Record<string, string>;
        alternativeBalances?: Record<string, string>;
        baselineFeesLamports?: string;
        alternativeFeesLamports?: string;
      } | null;
    } | null;
    warnings?: Array<{ id: string; code: string; message: string; affectedEventId?: string | null }>;
  }>;
}

export function getTokenDecimals(
  mint: string,
  decimalsByMint: Record<string, number>,
  eventDecimals?: Record<string, number> | null
): number {
  if (eventDecimals && eventDecimals[mint] !== undefined) return eventDecimals[mint]!;
  if (decimalsByMint[mint] !== undefined) return decimalsByMint[mint]!;
  if (mint === 'So11111111111111111111111111111111111111112') return 9;
  if (mint === 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263') return 5;
  return 6;
}

/**
 * Computes the divergence sequenceIndex from real parentBranchId relationships and fork identities.
 * Never infers ancestry from display order or text matching.
 */
export function computeDivergenceIndex(
  branch: BranchRecord,
  parent: BranchRecord | undefined
): number {
  if (!parent || branch.isBaseline) return 0;
  if (branch.forkSignature) {
    const bySig = branch.events.find((e) => e.originalSignature === branch.forkSignature);
    if (bySig) return bySig.sequenceIndex;
  }
  const firstMod = branch.events.find((e) => e.isModified);
  if (firstMod) return firstMod.sequenceIndex;
  const maxLen = Math.min(branch.events.length, parent.events.length);
  for (let i = 0; i < maxLen; i++) {
    if (branch.events[i]?.status !== parent.events[i]?.status) return i;
  }
  return 0;
}

const BRANCH_PALETTE = ['#63FF9D', '#75D7FF', '#AC8AFF', '#FFAA55', '#FF6B9D', '#C8FF57'];

function getBranchAccent(branch: BranchRecord, index: number): string {
  if (branch.isBaseline) return '#63FF9D';
  return BRANCH_PALETTE[(index % (BRANCH_PALETTE.length - 1)) + 1] ?? '#AC8AFF';
}

export function BranchingTimeline({
  branches,
  selectedBranchId,
  selectedEventSeq,
  decimalsByMint,
  onSelectBranchAndEvent,
  onCreateFork,
  isForking,
  canFork = true,
  forkBlockedReason = null,
}: {
  branches: BranchRecord[];
  selectedBranchId: string;
  selectedEventSeq: number;
  decimalsByMint: Record<string, number>;
  onSelectBranchAndEvent: (branchId: string, sequenceIndex: number) => void;
  onCreateFork: (params: {
    parentBranchId: string;
    targetEventId: string;
    mode: 'SKIP' | 'SCALE_50';
    policy: 'STRICT_REPLAY' | 'PROPORTIONAL_REPLAY' | 'HOLD_AFTER_FORK';
  }) => void;
  isForking: boolean;
  canFork?: boolean;
  forkBlockedReason?: string | null;
}) {
  const [forkPolicy, setForkPolicy] = useState<'STRICT_REPLAY' | 'PROPORTIONAL_REPLAY' | 'HOLD_AFTER_FORK'>('PROPORTIONAL_REPLAY');
  const [expandedMobileBranches, setExpandedMobileBranches] = useState<Record<string, boolean>>({});

  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  const baseline = useMemo(() => branches.find((b) => b.isBaseline) ?? branches[0], [branches]);
  const nonBaseline = useMemo(() => branches.filter((b) => !b.isBaseline), [branches]);

  // Shared prefix across baseline and its direct children (up to the earliest fork point)
  const earliestForkSeq = useMemo(() => {
    if (nonBaseline.length === 0) return baseline?.events.length ?? 0;
    const indices = nonBaseline.map((b) =>
      computeDivergenceIndex(b, b.parentBranchId ? branchById.get(b.parentBranchId) : baseline)
    );
    return Math.max(0, Math.min(...indices));
  }, [baseline, nonBaseline, branchById]);

  const sharedPrefixEvents = useMemo(
    () => (baseline ? baseline.events.slice(0, earliestForkSeq) : []),
    [baseline, earliestForkSeq]
  );

  const selectedBranch = branchById.get(selectedBranchId) ?? baseline;
  const selectedEvent =
    selectedBranch?.events.find((e) => e.sequenceIndex === selectedEventSeq) ??
    selectedBranch?.events[0];

  // Find downstream causal consequence for the selected event
  const causalExplanation = useMemo(() => {
    if (!selectedBranch || !selectedEvent) return null;
    const deps = selectedBranch.dependencies ?? [];
    const affectedDep = deps.find(
      (d) => d.sourceEventId === selectedEvent.id && !d.isSatisfied
    );
    const affectedTarget = affectedDep
      ? selectedBranch.events.find((e) => e.id === affectedDep.targetEventId)
      : selectedBranch.events.find(
          (e) =>
            e.sequenceIndex > selectedEvent.sequenceIndex &&
            (e.status === 'FAILED_DEPENDENCY' || e.status === 'SCALED')
        );

    if (!affectedTarget) return null;
    const mintSym = affectedDep?.mintAddress ? formatTokenSymbol(affectedDep.mintAddress) : 'tokens';
    return {
      targetEvent: affectedTarget,
      message:
        affectedTarget.status === 'FAILED_DEPENDENCY'
          ? `Blocked later trade (#${affectedTarget.sequenceIndex + 1} ${humanizeActionTitle(affectedTarget.actionType).title}): it needed ${mintSym} from this earlier step.`
          : `Resized later trade (#${affectedTarget.sequenceIndex + 1} ${humanizeActionTitle(affectedTarget.actionType).title}) to match available ${mintSym}.`,
    };
  }, [selectedBranch, selectedEvent]);

  const isSwapSupported =
    Boolean(selectedEvent) &&
    Boolean(selectedEvent?.actionType.includes('SWAP')) &&
    selectedEvent?.status !== 'SKIPPED' &&
    selectedEvent?.status !== 'FAILED_DEPENDENCY' &&
    selectedEvent?.status !== 'FAILED_ONCHAIN' &&
    selectedEvent?.status !== 'UNKNOWN_STATUS';

  const branchColorMap = useMemo(() => {
    const map = new Map<string, string>();
    branches.forEach((b, idx) => map.set(b.id, getBranchAccent(b, idx)));
    return map;
  }, [branches]);

  const renderEventButton = (branch: BranchRecord, ev: TimelineEventNode, isForkPoint: boolean) => {
    const isSelected = selectedBranch?.id === branch.id && selectedEvent?.sequenceIndex === ev.sequenceIndex;
    const isFailedOnchain = ev.status === 'FAILED_ONCHAIN' || ev.actionType === 'FAILED_TRANSACTION';
    const isBlocked = ev.status === 'FAILED_DEPENDENCY';
    const isSkipped = ev.status === 'SKIPPED';
    const isScaled = ev.status === 'SCALED';
    const human = humanizeActionTitle(ev.actionType, ev.protocolSlug ?? undefined);

    const statusBadgeText = isFailedOnchain
      ? '✕ Failed onchain'
      : isBlocked
        ? '■ Blocked in simulation'
        : isSkipped
          ? 'Skipped by you'
          : ev.status === 'UNKNOWN_STATUS'
            ? 'Unknown status'
            : ev.status;

    return (
      <button
        key={`${branch.id}-${ev.id}`}
        type="button"
        onClick={() => onSelectBranchAndEvent(branch.id, ev.sequenceIndex)}
        className={`group relative text-left rounded-xl border-2 px-3.5 py-2.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#75D7FF] w-full md:w-auto md:min-w-[200px] md:max-w-[260px] ${
          isSelected
            ? 'border-[#63FF9D] bg-[#101018] shadow-[3px_3px_0_0_#63FF9D]'
            : isFailedOnchain
              ? 'border-[#FF6B6B] bg-[#101018] hover:border-[#FAF8F0]'
              : isBlocked
                ? 'border-[#FFAA55] border-dashed bg-[#101018] hover:border-[#FAF8F0]'
                : isSkipped
                  ? 'border-[#34354A] border-dashed bg-[#101018] hover:border-[#B4B6C8]'
                  : isScaled
                    ? 'border-[#AC8AFF] bg-[#101018] hover:border-[#FAF8F0]'
                    : branch.isBaseline
                      ? 'border-[#63FF9D]/70 bg-[#1C1C2A] hover:border-[#63FF9D]'
                      : 'border-[#AC8AFF]/70 bg-[#1C1C2A] hover:border-[#AC8AFF]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
          <span className="text-[#B4B6C8]">
            #{ev.sequenceIndex + 1} {isForkPoint ? '◆ FORK' : branch.isBaseline ? '● ORIGINAL' : ''}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-bold ${
              isFailedOnchain
                ? 'bg-[#FF6B6B] text-[#101018]'
                : isBlocked
                  ? 'bg-[#FFAA55] text-[#101018]'
                  : isSkipped
                    ? 'bg-[#34354A] text-[#FAF8F0]'
                    : isScaled
                      ? 'bg-[#AC8AFF] text-[#101018]'
                      : 'bg-[#63FF9D] text-[#101018]'
            }`}
          >
            {isFailedOnchain && <XCircle className="w-3 h-3" />}
            {isBlocked && <PauseCircle className="w-3 h-3" />}
            {isSkipped && <SkipForward className="w-3 h-3" />}
            {statusBadgeText}
          </span>
        </div>
        <div className="mt-1 text-xs font-bold text-[#FAF8F0] truncate">{human.title}</div>
        {ev.notes && <div className="mt-0.5 text-[11px] text-[#B4B6C8] line-clamp-1">{ev.notes}</div>}
      </button>
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start min-w-0">
      {/* Main Branching Canvas (Left 8 cols on desktop) */}
      <div className="lg:col-span-8 space-y-4 min-w-0">
        {/* Desktop Shared-Prefix Tree View */}
        <div className="hidden md:block rounded-2xl border-2 border-[#34354A] bg-[#101018] p-6 overflow-x-auto space-y-5">
          {/* Branch Quick-Jump Legend */}
          <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[#34354A]">
            <span className="text-[11px] font-mono font-bold uppercase text-[#B4B6C8] mr-1">
              Branches:
            </span>
            {branches.map((b) => {
              const color = branchColorMap.get(b.id) ?? '#63FF9D';
              const isCurrent = selectedBranch?.id === b.id;
              const parent = b.parentBranchId ? branchById.get(b.parentBranchId) : undefined;
              const divIdx = computeDivergenceIndex(b, parent);
              return (
                <button
                  key={`legend-${b.id}`}
                  type="button"
                  onClick={() => onSelectBranchAndEvent(b.id, b.isBaseline ? 0 : divIdx)}
                  style={{
                    borderColor: color,
                    backgroundColor: isCurrent ? color : '#1C1C2A',
                    color: isCurrent ? '#101018' : color,
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-xs font-extrabold transition-transform hover:-translate-y-0.5"
                >
                  <GitBranch className="w-3 h-3" />
                  <span>{b.name}</span>
                </button>
              );
            })}
          </div>

          {/* 1. Shared History Drawn Once */}
          {sharedPrefixEvents.length > 0 && baseline && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-mint">
                <span className="h-2.5 w-2.5 rounded-full bg-mint" />
                <span>Shared History (All Realities Start Here)</span>
              </div>
              <div className="flex items-center gap-3">
                {sharedPrefixEvents.map((ev, idx) => (
                  <React.Fragment key={ev.id}>
                    {renderEventButton(baseline, ev, false)}
                    {idx < sharedPrefixEvents.length - 1 && (
                      <div className="h-0.5 w-6 bg-mint shrink-0" aria-hidden="true" />
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}

          {/* 2. Divergence Split Rows */}
          <div className="space-y-3 border-l-4 border-mint/70 pl-5">
            {branches.map((branch) => {
              const parent = branch.parentBranchId ? branchById.get(branch.parentBranchId) : undefined;
              const divIdx = computeDivergenceIndex(branch, parent);
              const startSlice = branch.isBaseline ? earliestForkSeq : Math.max(earliestForkSeq, divIdx);
              const tailEvents = branch.events.slice(startSlice);
              const isNested = Boolean(parent && !parent.isBaseline);
              const laneColor = branchColorMap.get(branch.id) ?? '#AC8AFF';

              return (
                <motion.div
                  key={branch.id}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={SPRING_SMOOTH}
                  style={{ borderColor: selectedBranch?.id === branch.id ? laneColor : '#34354A' }}
                  className={`space-y-2 rounded-xl border-2 bg-[#1C1C2A] p-3.5 ${
                    isNested ? 'ml-8 border-l-4' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        style={{ color: laneColor }}
                        className="inline-flex items-center gap-1.5 text-xs font-extrabold"
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        <span>{branch.name}</span>
                      </span>
                      {parent && (
                        <span className="text-[11px] font-mono text-slateMuted">
                          ← forked from {parent.name}
                        </span>
                      )}
                    </div>
                    <EvidenceBadge level={branch.evidenceLevel} compact />
                  </div>

                  <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                    {tailEvents.length === 0 ? (
                      <span className="text-xs text-slateMuted">No post-fork events in window</span>
                    ) : (
                      tailEvents.map((ev, idx) => {
                        const isBlocked = ev.status === 'FAILED_DEPENDENCY';
                        const isForkNode = !branch.isBaseline && ev.sequenceIndex === divIdx;
                        return (
                          <React.Fragment key={ev.id}>
                            {idx > 0 && (
                              <svg width="32" height="14" viewBox="0 0 32 14" className="shrink-0" aria-hidden="true">
                                <line
                                  x1="0"
                                  y1="7"
                                  x2={isBlocked ? '24' : '32'}
                                  y2="7"
                                  stroke={isBlocked ? '#FFAA55' : laneColor}
                                  strokeWidth="3"
                                  strokeDasharray={isBlocked ? '5 4' : undefined}
                                />
                                {!branch.isBaseline && !isBlocked && (
                                  <polygon points="16,2 21,7 16,12 11,7" fill={laneColor} />
                                )}
                                {isBlocked && (
                                  <rect x="24" y="3" width="7" height="8" rx="1" fill="#FFAA55" />
                                )}
                              </svg>
                            )}
                            {renderEventButton(branch, ev, isForkNode)}
                          </React.Fragment>
                        );
                      })
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Mobile Vertical Shared-Prefix + Expandable Branches */}
        <div className="md:hidden space-y-4">
          {sharedPrefixEvents.length > 0 && baseline && (
            <div className="rounded-2xl border border-mint/30 bg-graphite p-4 space-y-3">
              <div className="text-[11px] font-mono uppercase text-mint">
                Shared History ({sharedPrefixEvents.length} event(s))
              </div>
              <div className="space-y-2 border-l-2 border-mint pl-3">
                {sharedPrefixEvents.map((ev) => (
                  <div key={ev.id}>{renderEventButton(baseline, ev, false)}</div>
                ))}
              </div>
            </div>
          )}

          {branches.map((branch) => {
            const parent = branch.parentBranchId ? branchById.get(branch.parentBranchId) : undefined;
            const divIdx = computeDivergenceIndex(branch, parent);
            const startSlice = branch.isBaseline ? earliestForkSeq : Math.max(earliestForkSeq, divIdx);
            const tailEvents = branch.events.slice(startSlice);
            const isOpen = expandedMobileBranches[branch.id] ?? (branch.id === selectedBranch?.id || branch.isBaseline);

            return (
              <div key={branch.id} className="rounded-2xl border border-white/15 bg-graphite p-4 space-y-3">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedMobileBranches((prev) => ({ ...prev, [branch.id]: !isOpen }))
                  }
                  className="flex w-full items-center justify-between gap-2 text-left min-h-[40px]"
                >
                  <div className="min-w-0">
                    <div className={`text-sm font-bold truncate ${branch.isBaseline ? 'text-mint' : 'text-aurora'}`}>
                      {branch.name}
                    </div>
                    {parent && (
                      <div className="text-[11px] text-slateMuted truncate">
                        From {parent.name}
                      </div>
                    )}
                  </div>
                  {isOpen ? (
                    <ChevronDown className="w-4 h-4 text-slateMuted shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slateMuted shrink-0" />
                  )}
                </button>

                {isOpen && (
                  <div className="space-y-2 border-l-2 border-aurora/60 pl-3">
                    {tailEvents.map((ev) => (
                      <div key={ev.id}>{renderEventButton(branch, ev, !branch.isBaseline && ev.sequenceIndex === divIdx)}</div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Event & Fork Inspector Panel (Right 4 cols on desktop) */}
      <div className="lg:col-span-4 rounded-2xl border border-white/15 bg-graphite p-5 space-y-5 min-w-0">
        {selectedBranch && selectedEvent ? (
          <>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase text-slateMuted">
                  Selected Event #{selectedEvent.sequenceIndex + 1}
                </span>
                <span className="text-[11px] font-mono text-mint">{selectedEvent.status}</span>
              </div>
              <h2 className="text-lg font-bold text-porcelain">
                {humanizeActionTitle(selectedEvent.actionType, selectedEvent.protocolSlug ?? undefined).title}
              </h2>
              <p className="text-xs text-slateMuted">
                Branch: <span className="text-porcelain font-medium">{selectedBranch.name}</span>
              </p>
            </div>

            {/* Exact Input / Output Quantities with Resolved Per-Mint Decimals */}
            <div className="space-y-2 tabular-nums">
              {Object.entries(selectedEvent.inputAssetsJson ?? {}).length > 0 && (
                <div className="rounded-xl border border-white/10 bg-obsidian/70 p-3 space-y-1">
                  <div className="text-[10px] font-mono uppercase text-slateMuted">Spent / Outflow</div>
                  {Object.entries(selectedEvent.inputAssetsJson).map(([mint, amt]) => (
                    <div key={mint} className="text-sm font-mono font-semibold text-porcelain">
                      -{formatBaseAmount(amt, getTokenDecimals(mint, decimalsByMint, selectedEvent.decimalsByMintJson))}{' '}
                      {formatTokenSymbol(mint)}
                    </div>
                  ))}
                </div>
              )}

              {Object.entries(selectedEvent.outputAssetsJson ?? {}).length > 0 && (
                <div className="rounded-xl border border-white/10 bg-obsidian/70 p-3 space-y-1">
                  <div className="text-[10px] font-mono uppercase text-slateMuted">Received / Inflow</div>
                  {Object.entries(selectedEvent.outputAssetsJson).map(([mint, amt]) => (
                    <div key={mint} className="text-sm font-mono font-semibold text-mint">
                      +{formatBaseAmount(amt, getTokenDecimals(mint, decimalsByMint, selectedEvent.decimalsByMintJson))}{' '}
                      {formatTokenSymbol(mint)}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Causal Downstream Consequence Callout */}
            {causalExplanation && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{causalExplanation.message}</span>
              </div>
            )}

            {/* Explicit Fork Controls for This Selected Event */}
            <div className="border-t border-[#34354A] pt-4 space-y-3">
              <div className="text-xs font-bold text-[#FAF8F0]">
                Fork from this exact decision
              </div>
              {!canFork ? (
                <div className="rounded-xl border-2 border-[#FFAA55] bg-[#101018] p-3 text-xs text-[#FFAA55]">
                  {forkBlockedReason ??
                    'Forking is disabled because the creator hid balances on this shared universe.'}
                </div>
              ) : isSwapSupported ? (
                <>
                  <select
                    aria-label="Continuation policy"
                    value={forkPolicy}
                    onChange={(e) =>
                      setForkPolicy(
                        e.target.value as 'STRICT_REPLAY' | 'PROPORTIONAL_REPLAY' | 'HOLD_AFTER_FORK'
                      )
                    }
                    className="w-full rounded-xl border border-white/15 bg-obsidian px-3 py-2 text-xs text-porcelain"
                  >
                    <option value="PROPORTIONAL_REPLAY">Proportional Replay - Resize later trades</option>
                    <option value="STRICT_REPLAY">Strict Replay - Block impossible later trades</option>
                    <option value="HOLD_AFTER_FORK">Hold After Fork - Pause later trades</option>
                  </select>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <ChunkyButton
                      variant="secondary"
                      disabled={isForking}
                      onClick={() =>
                        onCreateFork({
                          parentBranchId: selectedBranch.id,
                          targetEventId: selectedEvent.id,
                          mode: 'SKIP',
                          policy: forkPolicy,
                        })
                      }
                      className="w-full px-3 py-2.5 text-xs"
                    >
                      {isForking ? 'Running…' : 'Skip it'}
                    </ChunkyButton>
                    <ChunkyButton
                      variant="primary"
                      disabled={isForking}
                      onClick={() =>
                        onCreateFork({
                          parentBranchId: selectedBranch.id,
                          targetEventId: selectedEvent.id,
                          mode: 'SCALE_50',
                          policy: forkPolicy,
                        })
                      }
                      className="w-full px-3 py-2.5 text-xs"
                    >
                      {isForking ? 'Running…' : 'Buy half'}
                    </ChunkyButton>
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-white/10 bg-obsidian/60 p-3 text-xs text-slateMuted">
                  {selectedEvent.status === 'FAILED_ONCHAIN'
                    ? 'This transaction failed onchain (fee charged once, no tokens moved), so it cannot be forked into a swap.'
                    : selectedEvent.status === 'SKIPPED' || selectedEvent.status === 'FAILED_DEPENDENCY'
                      ? 'This event was already skipped or blocked in this branch. Select an active swap or switch to the baseline branch to fork.'
                      : 'Only finalized active swaps can be forked into a counterfactual decision.'}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="text-xs text-slateMuted flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-mint" />
            <span>Select any event in the timeline to inspect or fork it.</span>
          </div>
        )}
      </div>
    </div>
  );
}
