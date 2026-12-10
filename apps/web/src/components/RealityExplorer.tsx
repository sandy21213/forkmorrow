'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  getTokenDecimals,
  type BranchRecord,
} from '@/components/BranchingTimeline';
import {
  formatBaseAmount,
  formatTokenSymbol,
  humanizeActionTitle,
} from '@/components/MotionPrimitives';
import {
  buildRealitySceneLayout,
  classifyBranchEventsVsParent,
  computeBranchHoldingsAtStep,
  computeDivergenceIndexForBranch,
  describeRecordedEvent,
  findFirstConsequence,
  type ExplorerBranchRecord,
  type ExplorerEventNode,
  type GuidedRealityKey,
} from '@/lib/reality-layout';
import {
  ArrowRight,
  ChevronDown,
  GitBranch,
  List,
  Maximize2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';

const UTC_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

function formatUtcEventDate(blockTime: string | null | undefined, slot: string): string {
  if (blockTime) {
    const d = new Date(blockTime);
    if (!Number.isNaN(d.getTime())) return UTC_DATE_FMT.format(d);
  }
  return `Slot #${slot}`;
}

const RealityExplorerCanvas = dynamic(
  () => import('./RealityExplorerCanvas').then((m) => m.RealityExplorerCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-[#080B10] text-xs font-mono text-[#89919E]">
        Initializing 3D Reality Explorer…
      </div>
    ),
  }
);

export function RealityExplorer({
  branches,
  selectedBranchId,
  selectedEventSeq,
  decimalsByMint = {},
  mode = 'guided',
  enableRevealGate = false,
  provenanceCaption,
  consequenceRevealed = true,
  selectedDecision,
  onSelectDecision,
  onRevealConsequence,
  onTryAnotherAmount,
  onSelectBranchAndEvent,
  onContinueAction,
  continueLabel,
}: {
  branches: BranchRecord[];
  selectedBranchId: string;
  selectedEventSeq: number;
  decimalsByMint?: Record<string, number>;
  mode?: 'guided' | 'inspector';
  enableRevealGate?: boolean;
  provenanceCaption?: string;
  consequenceRevealed?: boolean;
  selectedDecision?: GuidedRealityKey;
  onSelectDecision?: (decision: GuidedRealityKey) => void;
  onRevealConsequence?: (sequenceIndex: number) => void;
  onTryAnotherAmount?: () => void;
  onSelectBranchAndEvent: (branchId: string, sequenceIndex: number) => void;
  onContinueAction?: () => void;
  continueLabel?: string;
}) {
  const [surfaceMode, setSurfaceMode] = useState<'3D' | 'LIST'>('3D');
  const [viewMode, setViewMode] = useState<'CONSTELLATION' | 'DIVERGENCE' | 'SPECTRUM'>(
    'CONSTELLATION'
  );
  const [showUnchangedInDivergence, setShowUnchangedInDivergence] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);

  const explorerBranches = branches as unknown as ExplorerBranchRecord[];

  const layout = useMemo(
    () => buildRealitySceneLayout(explorerBranches, viewMode),
    [explorerBranches, viewMode]
  );

  const baseline = branches.find((b) => b.isBaseline) ?? branches[0];
  const activeBranch =
    branches.find((b) => b.id === selectedBranchId) ?? baseline ?? branches[0];
  const immediateParent =
    branches.find((b) => b.id === activeBranch?.parentBranchId) ?? baseline;

  const activeBranchIndex = Math.max(
    0,
    branches.findIndex((b) => b.id === activeBranch?.id)
  );
  const activeMeta = layout.branches.find((b) => b.id === activeBranch?.id);
  const divergenceSeq = activeBranch
    ? computeDivergenceIndexForBranch(
        activeBranch as unknown as ExplorerBranchRecord,
        immediateParent as unknown as ExplorerBranchRecord | undefined
      )
    : 0;

  const isAwaitingReveal = Boolean(
    enableRevealGate && activeBranch && !activeBranch.isBaseline && !consequenceRevealed
  );

  const activeEvents = useMemo(
    () => [...(activeBranch?.events ?? [])].sort((a, b) => a.sequenceIndex - b.sequenceIndex),
    [activeBranch]
  );
  const effectiveSeq = isAwaitingReveal
    ? Math.min(selectedEventSeq, divergenceSeq)
    : selectedEventSeq;
  const selectedEvent =
    activeEvents.find((e) => e.sequenceIndex === effectiveSeq) ??
    activeEvents[0] ??
    null;

  const recordedSummary = useMemo(
    () =>
      describeRecordedEvent(
        selectedEvent as unknown as ExplorerEventNode | null,
        decimalsByMint
      ),
    [selectedEvent, decimalsByMint]
  );

  const baselineDecisionEvent = useMemo(() => {
    const baseSorted = [...(baseline?.events ?? [])].sort(
      (a, b) => a.sequenceIndex - b.sequenceIndex
    );
    const ev = baseSorted.find((e) => e.sequenceIndex === 1) ?? baseSorted[0] ?? null;
    return describeRecordedEvent(ev as unknown as ExplorerEventNode | null, decimalsByMint);
  }, [baseline, decimalsByMint]);

  const consequence = useMemo(
    () =>
      findFirstConsequence(
        activeBranch as unknown as ExplorerBranchRecord | undefined,
        immediateParent as unknown as ExplorerBranchRecord | undefined,
        decimalsByMint
      ),
    [activeBranch, immediateParent, decimalsByMint]
  );

  const classifiedEvents = useMemo(
    () =>
      classifyBranchEventsVsParent(
        activeBranch as unknown as ExplorerBranchRecord | undefined,
        immediateParent as unknown as ExplorerBranchRecord | undefined
      ),
    [activeBranch, immediateParent]
  );

  const divergenceHighlightSeqs = useMemo(() => {
    if (viewMode !== 'DIVERGENCE') return null;
    const set = new Set<number>();
    for (const item of classifiedEvents) {
      if (item.role !== 'UNCHANGED' || showUnchangedInDivergence) {
        set.add(item.event.sequenceIndex);
      }
    }
    return set;
  }, [viewMode, classifiedEvents, showUnchangedInDivergence]);

  const spectrumSnapshots = useMemo(
    () =>
      computeBranchHoldingsAtStep(
        explorerBranches,
        selectedEvent?.sequenceIndex ?? 0,
        decimalsByMint
      ),
    [explorerBranches, selectedEvent?.sequenceIndex, decimalsByMint]
  );

  const selectedIndexLabel = String(activeBranchIndex + 1).padStart(2, '0');

  const displayHeadline = activeBranch?.isBaseline
    ? recordedSummary.headline
    : isAwaitingReveal
      ? `Fork selected: ${activeBranch?.name ?? 'Alternative'}`
      : consequence.found
        ? consequence.headline
        : activeBranch?.name ?? 'Alternative reality';

  const displayDescription = activeBranch?.isBaseline
    ? recordedSummary.description
    : isAwaitingReveal
      ? `Your fork splits at Step #${divergenceSeq + 1}. Select "Show first consequence" to reveal what changed later.`
      : consequence.explanation;

  const modeQuestion =
    viewMode === 'CONSTELLATION'
      ? 'What happened?'
      : viewMode === 'DIVERGENCE'
        ? 'What changed because of this decision?'
        : 'What did each reality hold at this point?';

  const maxReachableSeq = isAwaitingReveal
    ? divergenceSeq
    : Math.max(0, activeEvents.length - 1);

  const handleKeyNav = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' && activeEvents.length > 0) {
      const idx = activeEvents.findIndex((ev) => ev.sequenceIndex === effectiveSeq);
      const next = activeEvents[Math.min(maxReachableSeq, idx + 1)];
      if (next && activeBranch) onSelectBranchAndEvent(activeBranch.id, next.sequenceIndex);
    } else if (e.key === 'ArrowLeft' && activeEvents.length > 0) {
      const idx = activeEvents.findIndex((ev) => ev.sequenceIndex === effectiveSeq);
      const prev = activeEvents[Math.max(0, idx - 1)];
      if (prev && activeBranch) onSelectBranchAndEvent(activeBranch.id, prev.sequenceIndex);
    }
  };

  const eventListItems = useMemo(() => {
    if (viewMode === 'DIVERGENCE') {
      return classifiedEvents.filter(
        (item) => showUnchangedInDivergence || item.role !== 'UNCHANGED'
      );
    }
    return classifiedEvents;
  }, [viewMode, classifiedEvents, showUnchangedInDivergence]);

  return (
    <section
      aria-label="Forkmorrow Reality Explorer"
      onKeyDown={handleKeyNav}
      tabIndex={0}
      className="rounded-2xl border border-[#2B3340] bg-[#080B10] text-[#EDEDE4] overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#BDFF69]"
    >
      {/* Top Editorial HUD */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B3340] bg-[#1A2029] px-4 py-3">
        <div className="flex items-center gap-2.5 text-[11px] font-mono tracking-wider uppercase text-[#89919E]">
          <span className="inline-block h-2 w-2 rounded-full bg-[#BDFF69]" aria-hidden="true" />
          <span className="font-semibold text-[#EDEDE4]">FORKMORROW REALITY EXPLORER</span>
          <span>/ 001</span>
        </div>

        {/* Mode Switcher: Constellation / Divergence / Spectrum */}
        <div
          className="flex items-center rounded-lg border border-[#2B3340] bg-[#080B10] p-0.5 text-[11px] font-mono"
          role="tablist"
          aria-label="Explorer view modes"
        >
          {(
            [
              { id: 'CONSTELLATION', label: 'Constellation' },
              { id: 'DIVERGENCE', label: 'Divergence' },
              { id: 'SPECTRUM', label: 'Spectrum' },
            ] as const
          ).map((vm) => (
            <button
              key={vm.id}
              type="button"
              role="tab"
              aria-selected={viewMode === vm.id}
              onClick={() => setViewMode(vm.id)}
              className={`rounded px-2.5 py-1 transition-colors min-h-[30px] ${
                viewMode === vm.id
                  ? 'bg-[#8C80FF] text-[#080B10] font-bold'
                  : 'text-[#89919E] hover:text-[#EDEDE4]'
              }`}
            >
              {vm.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setSurfaceMode((m) => (m === '3D' ? 'LIST' : '3D'))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2B3340] bg-[#080B10] px-2.5 py-1 text-xs font-mono text-[#EDEDE4] hover:border-[#BDFF69] min-h-[34px]"
        >
          <List className="w-3.5 h-3.5" />
          <span>{surfaceMode === '3D' ? 'Event list' : '3D view'}</span>
        </button>
      </div>

      {/* Decision-First Bar (Guided) OR Branch Tabs (Inspector) */}
      <div className="border-b border-[#2B3340] bg-[#080B10] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        {mode === 'guided' && onSelectDecision ? (
          <div className="flex flex-wrap items-center gap-2 w-full justify-between">
            <div className="text-xs font-mono text-[#EDEDE4]">
              <span className="text-[#89919E] mr-2">WHAT WOULD YOU CHANGE?</span>
              <span className="text-[#BDFF69] font-semibold">
                {baselineDecisionEvent.summaryChip ?? baselineDecisionEvent.headline} ·{' '}
                {baselineDecisionEvent.dateText}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Choose a decision">
              {(
                [
                  { key: 'ORIGINAL', label: 'Keep the purchase', accent: '#EDEDE4' },
                  { key: 'BUY_LESS_STRICT', label: 'Buy less · Strict', accent: '#BDFF69' },
                  { key: 'BUY_LESS_HOLD', label: 'Buy less · Hold', accent: '#8C80FF' },
                  { key: 'SKIP_STRICT', label: 'Skip it', accent: '#FF7657' },
                ] as const
              ).map((opt) => {
                const active = selectedDecision === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectDecision(opt.key)}
                    style={
                      active
                        ? { backgroundColor: opt.accent, color: '#080B10', borderColor: opt.accent }
                        : undefined
                    }
                    className={`rounded-lg border px-3 py-1.5 text-xs font-mono font-bold transition-colors min-h-[36px] ${
                      active
                        ? 'shadow-[2px_2px_0_0_#1A2029]'
                        : 'border-[#2B3340] bg-[#1A2029] text-[#EDEDE4] hover:border-[#BDFF69]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
              {onTryAnotherAmount && (
                <button
                  type="button"
                  onClick={onTryAnotherAmount}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#8C80FF] bg-[#080B10] px-2.5 py-1.5 text-xs font-mono text-[#8C80FF] hover:bg-[#8C80FF] hover:text-[#080B10] min-h-[36px]"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Custom amount</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Realities">
              {branches.slice(0, 8).map((b, idx) => {
                const isSelected = b.id === activeBranch?.id;
                const meta = layout.branches.find((m) => m.id === b.id);
                const accent = meta?.color ?? '#BDFF69';
                return (
                  <button
                    key={b.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      const targetSeq = b.isBaseline
                        ? Math.min(1, Math.max(0, b.events.length - 1))
                        : computeDivergenceIndexForBranch(
                            b as unknown as ExplorerBranchRecord,
                            branches.find((p) => p.id === b.parentBranchId) as unknown as
                              | ExplorerBranchRecord
                              | undefined
                          );
                      onSelectBranchAndEvent(b.id, targetSeq);
                    }}
                    style={
                      isSelected
                        ? { backgroundColor: accent, color: '#080B10', borderColor: accent }
                        : undefined
                    }
                    className={`rounded-lg border px-2.5 py-1 text-xs font-mono font-semibold transition-colors min-h-[34px] ${
                      isSelected
                        ? 'shadow-[2px_2px_0_0_#080B10]'
                        : 'border-[#2B3340] bg-[#1A2029] text-[#EDEDE4] hover:border-[#89919E]'
                    }`}
                  >
                    {`${String(idx + 1).padStart(2, '0')} · ${b.name}`}
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] font-mono text-[#89919E]">{modeQuestion}</span>
          </div>
        )}
      </div>

      {/* Mode-Specific Interactive Surface */}
      {viewMode === 'SPECTRUM' ? (
        <div className="border-b border-[#2B3340] bg-[#080B10] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-mono text-[#BDFF69] uppercase">
              Reality Spectrum · Balances at Step #{(selectedEvent?.sequenceIndex ?? 0) + 1} (
              {selectedEvent
                ? formatUtcEventDate(selectedEvent.blockTime, selectedEvent.slot)
                : '-'}
              )
            </div>
            <span className="text-[11px] font-mono text-[#89919E]">{modeQuestion}</span>
          </div>
          {isAwaitingReveal ? (
            <div className="rounded-xl border border-[#2B3340] bg-[#1A2029] p-4 text-xs text-[#EDEDE4] flex flex-wrap items-center justify-between gap-3">
              <span>
                Select &ldquo;Show first consequence&rdquo; below to reveal and compare post-fork holdings across realities.
              </span>
              {consequence.found && consequence.sequenceIndex !== null && (
                <button
                  type="button"
                  onClick={() => {
                    if (onRevealConsequence) onRevealConsequence(consequence.sequenceIndex!);
                  }}
                  className="rounded-lg bg-[#FF7657] px-3 py-1.5 text-xs font-mono font-bold text-[#080B10]"
                >
                  Show first consequence
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-3">
              {spectrumSnapshots.map((snap) => (
                <div
                  key={snap.branchId}
                  style={{ borderColor: snap.branchId === activeBranch?.id ? snap.color : '#2B3340' }}
                  className="rounded-xl border bg-[#1A2029] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ color: snap.color }} className="text-xs font-mono font-bold truncate">
                      {snap.branchName}
                    </span>
                    <span className="rounded border border-[#2B3340] bg-[#080B10] px-1.5 py-0.5 text-[10px] font-mono text-[#EDEDE4]">
                      {snap.statusAtStep}
                    </span>
                  </div>
                  {snap.holdingsVerified ? (
                    <div className="space-y-1 tabular-nums">
                      {snap.holdings.map((h) => (
                        <div key={h.mint} className="flex items-center justify-between text-xs font-mono">
                          <span className="text-[#EDEDE4]">{h.formatted}</span>
                          {h.deltaFormatted && (
                            <span
                              className={
                                h.deltaFormatted.startsWith('+') ? 'text-[#BDFF69]' : 'text-[#FF7657]'
                              }
                            >
                              {h.deltaFormatted}
                            </span>
                          )}
                        </div>
                      ))}
                      <div className="pt-1 border-t border-[#2B3340] text-[10px] font-mono text-[#89919E]">
                        Network fees: {formatBaseAmount(snap.feesLamports, 9)} SOL
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-[#FF7657]">{snap.coverageMissingReason}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="relative h-[300px] sm:h-[360px] border-b border-[#2B3340]">
          {surfaceMode === '3D' ? (
            <RealityExplorerCanvas
              layout={layout}
              selectedBranchId={activeBranch?.id ?? ''}
              selectedEventSeq={selectedEvent?.sequenceIndex ?? 0}
              fitTrigger={fitTrigger}
              hideAfterSeq={isAwaitingReveal ? divergenceSeq : null}
              divergenceHighlightSeqs={divergenceHighlightSeqs}
              onSelectNode={onSelectBranchAndEvent}
            />
          ) : (
            <div className="h-full overflow-y-auto bg-[#080B10] p-4 space-y-2">
              {viewMode === 'DIVERGENCE' && (
                <div className="flex items-center justify-between gap-2 pb-1 text-xs font-mono">
                  <span className="text-[#FF7657]">
                    Showing fork &amp; changed downstream events ({eventListItems.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowUnchangedInDivergence((v) => !v)}
                    className="rounded border border-[#2B3340] px-2 py-1 text-[11px] text-[#EDEDE4] hover:border-[#BDFF69]"
                  >
                    {showUnchangedInDivergence ? 'Hide unchanged history' : 'Show unchanged history'}
                  </button>
                </div>
              )}
              {eventListItems.map(({ event: ev, role }) => {
                const isHiddenPostFork = isAwaitingReveal && ev.sequenceIndex > divergenceSeq;
                if (isHiddenPostFork) {
                  return (
                    <div
                      key={ev.id}
                      className="w-full rounded-xl border border-dashed border-[#2B3340] bg-[#080B10] p-3 flex items-center justify-between text-xs font-mono text-[#89919E]"
                    >
                      <span>#{ev.sequenceIndex + 1} · Later transaction outcome hidden until reveal</span>
                      <span>?</span>
                    </div>
                  );
                }

                const isSelected = ev.sequenceIndex === selectedEvent?.sequenceIndex;
                const human = humanizeActionTitle(ev.actionType, ev.protocolSlug ?? undefined);
                const inEntry = Object.entries(ev.inputAssetsJson ?? {})[0];
                const outEntry = Object.entries(ev.outputAssetsJson ?? {})[0];
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() =>
                      activeBranch && onSelectBranchAndEvent(activeBranch.id, ev.sequenceIndex)
                    }
                    className={`w-full text-left rounded-xl border p-3 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      isSelected
                        ? 'border-[#BDFF69] bg-[#1A2029]'
                        : 'border-[#2B3340] bg-[#080B10] hover:border-[#89919E]'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="text-[#BDFF69] font-bold">#{ev.sequenceIndex + 1}</span>
                        <span className="text-[#89919E]">
                          {formatUtcEventDate(ev.blockTime, ev.slot)}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            ev.status === 'FAILED_DEPENDENCY' ||
                            ev.status === 'FAILED_ONCHAIN' ||
                            ev.status === 'SKIPPED'
                              ? 'bg-[#FF7657] text-[#080B10]'
                              : ev.status === 'SCALED' || ev.status === 'MODIFIED'
                                ? 'bg-[#8C80FF] text-[#080B10]'
                                : 'bg-[#1A2029] text-[#EDEDE4] border border-[#2B3340]'
                          }`}
                        >
                          {ev.status}
                        </span>
                        {viewMode === 'DIVERGENCE' && role !== 'UNCHANGED' && (
                          <span className="rounded border border-[#BDFF69]/40 px-1.5 py-0.5 text-[10px] text-[#BDFF69]">
                            {role.replace(/_/g, ' ')}
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-[#EDEDE4]">{human.title}</div>
                    </div>
                    <div className="text-xs font-mono text-[#EDEDE4] shrink-0">
                      {inEntry && (
                        <span>
                          -
                          {formatBaseAmount(
                            inEntry[1],
                            getTokenDecimals(inEntry[0], decimalsByMint, ev.decimalsByMintJson)
                          )}{' '}
                          {formatTokenSymbol(inEntry[0])}
                        </span>
                      )}
                      {inEntry && outEntry && <span className="mx-1.5 text-[#89919E]">→</span>}
                      {outEntry && (
                        <span className="text-[#BDFF69]">
                          +
                          {formatBaseAmount(
                            outEntry[1],
                            getTokenDecimals(outEntry[0], decimalsByMint, ev.decimalsByMintJson)
                          )}{' '}
                          {formatTokenSymbol(outEntry[0])}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Divergence Mode Summary Strip */}
          {viewMode === 'DIVERGENCE' && (
            <div className="absolute top-3 right-3 rounded-lg border border-[#FF7657] bg-[#080B10]/95 px-3 py-1.5 text-[11px] font-mono text-[#EDEDE4]">
              <span className="text-[#FF7657] font-bold">DIVERGENCE:</span> Step #{divergenceSeq + 1}
              {!isAwaitingReveal && consequence.found && consequence.sequenceIndex !== null && (
                <span className="text-[#89919E]">
                  {' '}
                  → First effect at Step #{consequence.sequenceIndex + 1}
                </span>
              )}
            </div>
          )}

          {/* Camera & Causal Controls */}
          <div className="absolute bottom-3 right-3 flex flex-wrap items-center gap-1.5">
            {!activeBranch?.isBaseline && (
              <button
                type="button"
                onClick={() => {
                  if (!activeBranch) return;
                  if (consequence.found && consequence.sequenceIndex !== null) {
                    if (onRevealConsequence) {
                      onRevealConsequence(consequence.sequenceIndex);
                    } else {
                      onSelectBranchAndEvent(activeBranch.id, consequence.sequenceIndex);
                    }
                  }
                }}
                disabled={!consequence.found}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF7657] bg-[#080B10] px-2.5 py-1.5 text-xs font-mono font-semibold text-[#FF7657] hover:bg-[#FF7657] hover:text-[#080B10] disabled:opacity-45 transition-colors min-h-[34px]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Show first consequence</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => activeBranch && onSelectBranchAndEvent(activeBranch.id, divergenceSeq)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#2B3340] bg-[#080B10] px-2.5 py-1.5 text-xs font-mono text-[#EDEDE4] hover:border-[#BDFF69] min-h-[34px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Return to fork</span>
            </button>
            <button
              type="button"
              onClick={() => setFitTrigger((c) => c + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#2B3340] bg-[#080B10] px-2.5 py-1.5 text-xs font-mono text-[#EDEDE4] hover:border-[#BDFF69] min-h-[34px]"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Fit branches</span>
            </button>
          </div>

          <div className="absolute top-3 left-3 hidden sm:flex flex-wrap items-center gap-3 rounded-lg border border-[#2B3340] bg-[#080B10]/90 px-2.5 py-1 text-[10px] font-mono text-[#89919E]">
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3 h-0.5 bg-[#EDEDE4]" /> ● Recorded
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3 h-0.5 border-t-2 border-dashed border-[#BDFF69]" /> ◆ Alternative
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3 h-0.5 border-t-2 border-dotted border-[#FF7657]" /> ⯃ Blocked / Causal
            </span>
          </div>
        </div>
      )}

      {/* Bottom Selected Reality & Event Caption */}
      <div className="grid gap-4 bg-[#1A2029] p-4 sm:p-5 md:grid-cols-[1.35fr_1fr] items-start">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-wider">
            <span className="text-[#BDFF69] font-bold">
              SELECTED REALITY / {selectedIndexLabel}
            </span>
            <span className="text-[#89919E]">·</span>
            <span style={{ color: activeMeta?.color ?? '#EDEDE4' }} className="font-semibold">
              {activeBranch?.name}
            </span>
          </div>
          <h3 className="text-lg sm:text-xl font-bold tracking-tight text-[#EDEDE4]">
            {displayHeadline}
          </h3>
          <p className="text-sm text-[#EDEDE4]/90 leading-relaxed">{displayDescription}</p>
          {!isAwaitingReveal && consequence.coverageNote && (
            <p className="text-xs font-mono text-[#FF7657]">{consequence.coverageNote}</p>
          )}

          {/* Expandable Technical Evidence Panel (withheld before reveal in guided mode) */}
          {!isAwaitingReveal && consequence.technicalEvidence && (
            <details className="rounded-lg border border-[#2B3340] bg-[#080B10] px-3 py-2 text-[11px] font-mono text-[#89919E]">
              <summary className="cursor-pointer select-none inline-flex items-center gap-1 text-[#EDEDE4] hover:text-[#BDFF69]">
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Technical Evidence (mint addresses, raw units &amp; signature)</span>
              </summary>
              <div className="mt-2 space-y-1 break-all">
                {consequence.technicalEvidence.signature && (
                  <div>Signature: {consequence.technicalEvidence.signature}</div>
                )}
                {consequence.technicalEvidence.slot && (
                  <div>Slot: {consequence.technicalEvidence.slot}</div>
                )}
                {Object.entries(consequence.technicalEvidence.rawBaseUnits).map(([k, v]) => (
                  <div key={k}>
                    {k}: {v}
                  </div>
                ))}
              </div>
            </details>
          )}

          <p className="text-[11px] font-mono text-[#89919E] pt-0.5">
            {provenanceCaption ??
              'Interactive visual concept - illustrative, not live wallet data.'}
          </p>
        </div>

        {/* Active Event Readout + Next Actions */}
        <div className="rounded-xl border border-[#2B3340] bg-[#080B10] p-3.5 space-y-2.5">
          {selectedEvent ? (
            <>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#89919E]">
                <span>
                  STEP #{selectedEvent.sequenceIndex + 1} ·{' '}
                  {formatUtcEventDate(selectedEvent.blockTime, selectedEvent.slot)}
                </span>
                <span className="text-[#BDFF69] font-semibold">{selectedEvent.status}</span>
              </div>
              <div className="text-sm font-semibold text-[#EDEDE4]">
                {recordedSummary.headline}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={selectedEvent.sequenceIndex <= 0}
                    onClick={() =>
                      activeBranch &&
                      onSelectBranchAndEvent(
                        activeBranch.id,
                        Math.max(0, selectedEvent.sequenceIndex - 1)
                      )
                    }
                    className="rounded-md border border-[#2B3340] px-2 py-1 text-xs font-mono text-[#EDEDE4] disabled:opacity-40 hover:border-[#BDFF69]"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={selectedEvent.sequenceIndex >= maxReachableSeq}
                    onClick={() =>
                      activeBranch &&
                      onSelectBranchAndEvent(
                        activeBranch.id,
                        Math.min(maxReachableSeq, selectedEvent.sequenceIndex + 1)
                      )
                    }
                    className="rounded-md border border-[#2B3340] px-2 py-1 text-xs font-mono text-[#EDEDE4] disabled:opacity-40 hover:border-[#BDFF69]"
                  >
                    Next
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onTryAnotherAmount && !activeBranch?.isBaseline && consequenceRevealed && (
                    <button
                      type="button"
                      onClick={onTryAnotherAmount}
                      className="rounded-lg border border-[#2B3340] px-2.5 py-1.5 text-xs font-mono text-[#EDEDE4] hover:border-[#8C80FF]"
                    >
                      Try another amount
                    </button>
                  )}
                  {onContinueAction && (
                    <button
                      type="button"
                      onClick={onContinueAction}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#BDFF69] px-3 py-1.5 text-xs font-bold text-[#080B10] hover:bg-[#CBFF85]"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      <span>{continueLabel ?? 'Continue with this reality'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="text-xs text-[#89919E]">Select an event node to inspect details.</div>
          )}
        </div>
      </div>
    </section>
  );
}
