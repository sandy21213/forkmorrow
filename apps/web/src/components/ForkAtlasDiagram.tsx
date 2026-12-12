'use client';

import React, { useMemo, useState } from 'react';
import { TradeLesson } from './TradeLesson';
import {
  computeDivergenceIndexForBranch,
  findFirstConsequence,
  tryResolveExplorerDecimals,
  type ExplorerBranchRecord,
  type ExplorerEventNode,
  type GuidedRealityKey,
} from '@/lib/reality-layout';
import { useTheme } from './ThemeProvider';
import { formatBaseAmount, formatTokenSymbol, humanizeActionTitle } from './MotionPrimitives';
import { ArrowDown, Focus, List, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';

export interface UniverseDiagramSummary {
  hasAlternativeBranch: boolean;
  branchCount: number;
  totalEvents: number;
  forkPositionRatio: number | null;
  outcome: 'BLOCKED' | 'HELD' | 'RESIZED' | 'UNCHANGED' | 'UNKNOWN';
  outcomeLabel: string;
}

export interface ForkAtlasDiagramProps {
  variant: 'spread' | 'thumb' | 'inspector';
  branches: ExplorerBranchRecord[];
  summary?: UniverseDiagramSummary;
  isGuidedBonkDemo?: boolean;
  selectedBranchId?: string;
  selectedEventSeq?: number;
  decimalsByMint?: Record<string, number>;
  enableRevealGate?: boolean;
  consequenceRevealed?: boolean;
  selectedDecision?: GuidedRealityKey;
  provenanceCaption?: string;
  onSelectDecision?: (decision: GuidedRealityKey) => void;
  onRevealConsequence?: (seq: number) => void;
  onTryAnotherAmount?: () => void;
  onSelectBranchAndEvent?: (branchId: string, seq: number) => void;
  onContinueAction?: () => void;
  continueLabel?: string;
}

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const SOL_MINT = 'So11111111111111111111111111111111111111112';

function formatEventDate(ev?: ExplorerEventNode | null): string {
  if (!ev) return 'Date unavailable';
  if (ev.blockTime) {
    const d = new Date(ev.blockTime);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }
  }
  if (ev.slot) {
    const slotNum = Number(ev.slot);
    if (Number.isFinite(slotNum) && slotNum > 0) {
      return `Slot #${slotNum.toLocaleString('en-US')}`;
    }
  }
  return 'Date unavailable';
}

function formatAssetPairSummary(
  ev: ExplorerEventNode | undefined,
  decimalsByMint: Record<string, number>
): string {
  if (!ev) return 'Recorded event';
  const inEntry = Object.entries(ev.inputAssetsJson ?? {})[0];
  const outEntry = Object.entries(ev.outputAssetsJson ?? {})[0];
  if (inEntry && outEntry) {
    const [inMint, inAmt] = inEntry;
    const [outMint, outAmt] = outEntry;
    const inDec = tryResolveExplorerDecimals(inMint, decimalsByMint, ev.decimalsByMintJson);
    const outDec = tryResolveExplorerDecimals(outMint, decimalsByMint, ev.decimalsByMintJson);
    if (inDec !== null && outDec !== null) {
      return `${formatBaseAmount(inAmt, inDec)} ${formatTokenSymbol(inMint)} → ${formatBaseAmount(outAmt, outDec)} ${formatTokenSymbol(outMint)}`;
    }
  }
  return humanizeActionTitle(ev.actionType).title;
}

function isBranchBlocked(branch: ExplorerBranchRecord | undefined): boolean {
  if (!branch) return false;
  return (branch.events ?? []).some(
    (e) => e.status === 'FAILED_DEPENDENCY' || e.status === 'FAILED_ONCHAIN'
  );
}

function isBranchHeld(branch: ExplorerBranchRecord | undefined): boolean {
  if (!branch) return false;
  return branch.continuationPolicy === 'HOLD_AFTER_FORK';
}

function deriveThumbFromBranches(branches: ExplorerBranchRecord[]): UniverseDiagramSummary {
  const alt = branches.find((b) => !b.isBaseline);
  const altEvents = alt?.events ?? [];
  if (!alt || altEvents.length === 0) {
    return {
      hasAlternativeBranch: Boolean(alt),
      branchCount: branches.length,
      totalEvents: branches[0]?.events?.length ?? 0,
      forkPositionRatio: null,
      outcome: 'UNKNOWN',
      outcomeLabel: alt ? 'Outcome unknown' : 'Recorded timeline',
    };
  }
  if (isBranchBlocked(alt)) {
    return {
      hasAlternativeBranch: true,
      branchCount: branches.length,
      totalEvents: altEvents.length,
      forkPositionRatio: 0.35,
      outcome: 'BLOCKED',
      outcomeLabel: 'Later sale blocked',
    };
  }
  if (isBranchHeld(alt)) {
    return {
      hasAlternativeBranch: true,
      branchCount: branches.length,
      totalEvents: altEvents.length,
      forkPositionRatio: 0.35,
      outcome: 'HELD',
      outcomeLabel: 'Tokens held',
    };
  }
  return {
    hasAlternativeBranch: true,
    branchCount: branches.length,
    totalEvents: altEvents.length,
    forkPositionRatio: 0.35,
    outcome: 'UNCHANGED',
    outcomeLabel: 'Timeline simulated',
  };
}

export function ForkAtlasDiagram({
  variant,
  branches,
  summary,
  isGuidedBonkDemo = false,
  selectedBranchId,
  selectedEventSeq = 1,
  decimalsByMint = {},
  enableRevealGate = false,
  consequenceRevealed = false,
  selectedDecision = 'ORIGINAL',
  provenanceCaption,
  onSelectDecision,
  onRevealConsequence,
  onTryAnotherAmount,
  onSelectBranchAndEvent,
  onContinueAction,
  continueLabel = 'Open full demo',
}: ForkAtlasDiagramProps) {
  const { effectiveTheme } = useTheme();

  const [showEventList, setShowEventList] = useState(false);

  const isLight = effectiveTheme === 'light';
  const palette = useMemo(
    () => ({
      ink: isLight ? '#101318' : '#EDEDE4',
      muted: isLight ? '#4A5260' : '#89919E',
      rule: isLight ? '#D4D2C7' : '#2B3340',
      paper: isLight ? '#F7F6F0' : '#11161E',
      alt: isLight ? '#5B46E8' : '#8C80FF',
      conflict: isLight ? '#C8371D' : '#FF7657',
      lime: '#BDFF69',
      limeInk: '#080B10',
    }),
    [isLight],
  );

  const baseline = useMemo(
    () => branches.find((b) => b.isBaseline) ?? branches[0],
    [branches],
  );
  const activeBranch = useMemo(
    () =>
      branches.find((b) => b.id === selectedBranchId) ??
      branches.find((b) => !b.isBaseline) ??
      baseline,
    [branches, selectedBranchId, baseline],
  );
  const immediateParent = useMemo(
    () => branches.find((b) => b.id === activeBranch?.parentBranchId) ?? baseline,
    [branches, activeBranch, baseline],
  );

  // ---------------- 1. THUMBNAIL SCALE (Multiverse Library: 180×48 sketch + outcome label) ----------------
  if (variant === 'thumb') {
    const resolvedSummary = summary ?? deriveThumbFromBranches(branches);
    const ratio = resolvedSummary.forkPositionRatio ?? 0.35;
    const forkX = Math.round(24 + ratio * 116);
    const endX = 152;
    const isBlocked = resolvedSummary.outcome === 'BLOCKED';
    const isHeld = resolvedSummary.outcome === 'HELD';
    const isUnknown = resolvedSummary.outcome === 'UNKNOWN';
    const altColor = isBlocked
      ? palette.conflict
      : isUnknown
        ? palette.muted
        : palette.alt;

    return (
      <div className="flex flex-col gap-1 shrink-0 w-[180px]">
        <svg
          width="180"
          height="46"
          viewBox="0 0 180 46"
          fill="none"
          aria-hidden="true"
          className="w-[180px] h-[46px]"
        >
          {/* Continuous recorded ink line */}
          <line x1="10" y1="14" x2={endX} y2="14" stroke={palette.ink} strokeWidth="2.25" />
          <circle cx="10" cy="14" r="3" fill={palette.ink} />
          <circle cx={forkX} cy="14" r="4" fill={palette.paper} stroke={palette.ink} strokeWidth="2" />
          <circle cx={endX} cy="14" r="3" fill={palette.ink} />

          {/* Peeled alternative path */}
          {resolvedSummary.hasAlternativeBranch && (
            <>
              <path
                d={
                  isHeld
                    ? `M ${forkX} 14 C ${forkX + 18} 14, ${forkX + 20} 34, ${forkX + 38} 34 L 170 34`
                    : `M ${forkX} 14 C ${forkX + 18} 14, ${forkX + 20} 34, ${forkX + 38} 34 L ${endX} 34`
                }
                stroke={altColor}
                strokeWidth="2.25"
                strokeDasharray={isHeld || isUnknown ? '4 3' : undefined}
                fill="none"
              />
              {isBlocked ? (
                <line x1={endX} y1="26" x2={endX} y2="42" stroke={palette.conflict} strokeWidth="3" />
              ) : isHeld ? (
                <text x="158" y="28" fill={palette.alt} fontSize="10" fontWeight="700">
                  Held
                </text>
              ) : (
                <circle cx={endX} cy="34" r="3" fill={altColor} />
              )}
            </>
          )}
        </svg>
        <span
          className="text-[11px] font-semibold leading-none"
          style={{ color: isBlocked ? palette.conflict : palette.muted }}
        >
          {resolvedSummary.outcomeLabel}
        </span>
      </div>
    );
  }

  // ---------------- 2. SPREAD SCALE (Homepage Hero) ----------------
  if (variant === 'spread') {
    const baselineEvents = baseline?.events ?? [];
    const forkSeq = Math.min(1, Math.max(0, baselineEvents.length - 1));
    const laterSeq = Math.min(2, Math.max(forkSeq, baselineEvents.length - 1));

    const forkEv = baselineEvents[forkSeq];
    const laterEv = baselineEvents[laterSeq];

    const isCanonicalBonk = Boolean(
      isGuidedBonkDemo &&
        forkEv &&
        Object.keys(forkEv.outputAssetsJson ?? {}).includes(BONK_MINT)
    );


    const forkDate = formatEventDate(forkEv);
    const laterDate = formatEventDate(laterEv);

    const forkInEntry = Object.entries(forkEv?.inputAssetsJson ?? {})[0];
    const forkInSym = forkInEntry ? formatTokenSymbol(forkInEntry[0]) : null;
    const forkInDec = forkInEntry
      ? tryResolveExplorerDecimals(forkInEntry[0], decimalsByMint, forkEv?.decimalsByMintJson)
      : null;
    const forkInHuman =
      forkInEntry && forkInDec !== null ? formatBaseAmount(forkInEntry[1], forkInDec) : null;
    const halfInHuman =
      forkInEntry && forkInDec !== null
        ? formatBaseAmount((BigInt(forkInEntry[1]) / 2n).toString(), forkInDec)
        : null;

    const forkOutEntry = Object.entries(forkEv?.outputAssetsJson ?? {})[0];
    const forkOutSym = forkOutEntry ? formatTokenSymbol(forkOutEntry[0]) : null;

    const recordedForkSummary = formatAssetPairSummary(forkEv, decimalsByMint);
    const recordedLaterSummary = formatAssetPairSummary(laterEv, decimalsByMint);

    const editorialQuestion = isCanonicalBonk
      ? 'What if you’d bought less?'
      : `What if you’d changed ${humanizeActionTitle(forkEv?.actionType ?? 'SWAP').title.toLowerCase()}?`;
    const editorialSubtitle =
      forkInHuman && forkInSym && forkOutSym
        ? `On ${forkDate}, this wallet spent ${forkInHuman} ${forkInSym} on ${forkOutSym}.`
        : `On ${forkDate}, this wallet recorded ${humanizeActionTitle(forkEv?.actionType ?? 'SWAP').title.toLowerCase()}.`;

    const isOriginal = selectedDecision === 'ORIGINAL' || Boolean(activeBranch?.isBaseline);
    const shouldConcealOutcome = Boolean(enableRevealGate && !isOriginal && !consequenceRevealed);
    const consequence = findFirstConsequence(activeBranch, immediateParent, decimalsByMint);
    const decisionOptions: Array<{ key: GuidedRealityKey; label: string }> = [
      {
        key: 'ORIGINAL',
        label: forkInHuman && forkInSym ? `Keep ${forkInHuman} ${forkInSym}` : 'Keep original',
      },
      {
        key: 'BUY_LESS_STRICT',
        label: halfInHuman && forkInSym ? `Try ${halfInHuman} ${forkInSym} · Strict` : 'Buy less · Strict',
      },
      {
        key: 'BUY_LESS_HOLD',
        label: halfInHuman && forkInSym ? `Try ${halfInHuman} ${forkInSym} · Hold` : 'Buy less · Hold',
      },
      { key: 'SKIP_STRICT', label: 'Skip the buy' },
    ];

    const changedTrade = activeBranch?.events.find(event => event.sequenceIndex === forkEv?.sequenceIndex);
    return (
      <TradeLesson
        question={editorialQuestion}
        subtitle={editorialSubtitle}
        purchase={recordedForkSummary}
        sale={recordedLaterSummary}
        dates={[forkDate, laterDate]}
        alternative={changedTrade?.status === 'SKIPPED' ? 'Purchase skipped' : formatAssetPairSummary(changedTrade, decimalsByMint)}
        decision={selectedDecision}
        options={decisionOptions}
        caption={provenanceCaption}
        result={isOriginal || shouldConcealOutcome ? undefined : consequence}
        onChoose={key => onSelectDecision?.(key)}
        onReveal={() => onRevealConsequence?.(consequence.sequenceIndex ?? laterSeq)}
        onCustom={onTryAnotherAmount}
        onContinue={onContinueAction}
      />
    );
  }

  // ---------------- 3. INSPECTOR SCALE (Open Universe Explore View - full-width readable reading surface) ----------------
  const baselineEvents = baseline?.events ?? [];
  const maxEvents = Math.max(1, ...branches.map((b) => (b.events ?? []).length));
  const isLongHistory = maxEvents > 4;

  const activeParent = branches.find((b) => b.id === activeBranch?.parentBranchId) ?? baseline;
  const activeDivSeq = activeBranch?.isBaseline
    ? 0
    : computeDivergenceIndexForBranch(activeBranch, activeParent);
  const activeConsequence = findFirstConsequence(activeBranch, activeParent, decimalsByMint);

  const [cameraMode, setCameraMode] = useState<'FIT' | 'FORK'>(isLongHistory ? 'FORK' : 'FIT');
  const [zoomScale, setZoomScale] = useState<number>(1);

  const startX = 140;
  const stepX = 280;
  const rowGap = 112;
  const fullW = Math.max(880, startX * 2 + Math.max(0, maxEvents - 1) * stepX);
  const fullH = Math.max(380, 96 + branches.length * rowGap);

  // Camera window: Focus on fork + first consequence when cameraMode === 'FORK' on long histories
  const focusMinSeq =
    cameraMode === 'FORK' && isLongHistory ? Math.max(0, activeDivSeq - 1) : 0;
  const focusMaxSeq =
    cameraMode === 'FORK' && isLongHistory
      ? Math.min(
          maxEvents - 1,
          Math.max(activeDivSeq + 2, activeConsequence.sequenceIndex ?? activeDivSeq + 2),
        )
      : maxEvents - 1;


  const baseViewW = Math.max(
    540,
    (focusMaxSeq - focusMinSeq) * stepX + 280,
  );
  const zoomedW = Math.round((cameraMode === 'FIT' ? fullW : baseViewW) / zoomScale);
  const selectedX = startX + selectedEventSeq * stepX;
  const selectedY = 92 + Math.max(0, branches.findIndex(b => b.id === activeBranch?.id)) * rowGap;
  const zoomedH = Math.round(fullH / zoomScale);

  // Keep the active event inside the viewport at every zoom level.
  const cameraX = Math.max(0, Math.min(fullW - zoomedW, selectedX - zoomedW / 2));
  const cameraY = Math.max(0, Math.min(fullH - zoomedH, selectedY - zoomedH / 2));

  const combinedVerticalEvents = useMemo(() => {
    const sortedBase = [...baselineEvents].sort((a, b) => a.sequenceIndex - b.sequenceIndex);
    return sortedBase.map((baseEv) => {
      const altEv =
        activeBranch && !activeBranch.isBaseline
          ? (activeBranch.events ?? []).find((e) => e.sequenceIndex === baseEv.sequenceIndex)
          : undefined;
      return { baseEv, altEv };
    });
  }, [baselineEvents, activeBranch]);

  return (
    <section
      aria-label="Fork Atlas interactive explorer"
      className="rounded-2xl border border-fm-divider bg-fm-panel p-4 sm:p-6 space-y-4"
    >
      {/* Branch Tabs + Camera/List Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Branches">
          {branches.map((b) => {
            const selected = b.id === activeBranch?.id;
            const blocked = isBranchBlocked(b);
            return (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  const p = branches.find((x) => x.id === b.parentBranchId);
                  const seq = b.isBaseline
                    ? Math.min(1, Math.max(0, (b.events ?? []).length - 1))
                    : computeDivergenceIndexForBranch(b, p);
                  onSelectBranchAndEvent?.(b.id, seq);
                }}
                className={`min-h-[40px] rounded-lg border px-3 py-1.5 text-xs sm:text-sm font-semibold transition-colors ${
                  selected
                    ? 'border-[#080B10] bg-[#BDFF69] text-[#080B10] font-bold'
                    : blocked
                      ? 'border-fm-divider bg-fm-elevated text-fm-ink'
                      : 'border-fm-divider bg-fm-elevated text-fm-muted hover:text-fm-ink'
                }`}
              >
                {b.name}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isLongHistory && (
            <>
              <button
                type="button"
                onClick={() => {
                  setCameraMode('FORK');
                  setZoomScale(1);
                  if (activeBranch) onSelectBranchAndEvent?.(activeBranch.id, activeDivSeq);
                }}
                className={`hidden md:inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                  cameraMode === 'FORK'
                    ? 'border-[#080B10] bg-[#BDFF69] text-[#080B10]'
                    : 'border-fm-divider bg-fm-elevated text-fm-ink'
                }`}
              >
                <Focus className="w-3.5 h-3.5" />
                <span>Focus on fork</span>
              </button>
              <button
                type="button"
                onClick={() => { setCameraMode('FIT'); setZoomScale(1); }}
                className={`hidden md:inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                  cameraMode === 'FIT'
                    ? 'border-[#080B10] bg-[#BDFF69] text-[#080B10]'
                    : 'border-fm-divider bg-fm-elevated text-fm-ink'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Fit timeline</span>
              </button>
            </>
          )}
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoomScale((z) => Math.min(1.6, Number((z + 0.2).toFixed(1))))}
            className="hidden md:inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-fm-divider bg-fm-elevated text-fm-ink hover:border-fm-focus"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoomScale((z) => Math.max(0.8, Number((z - 0.2).toFixed(1))))}
            className="hidden md:inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-fm-divider bg-fm-elevated text-fm-ink hover:border-fm-focus"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          {(zoomScale !== 1 || (isLongHistory && cameraMode !== 'FORK')) && (
            <button
              type="button"
              onClick={() => {
                setZoomScale(1);
                setCameraMode(isLongHistory ? 'FORK' : 'FIT');
              }}
              className="hidden md:inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-fm-divider bg-fm-elevated px-2.5 py-1 text-xs font-semibold text-fm-ink"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowEventList((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-fm-divider bg-fm-elevated px-3 py-1 text-xs font-semibold text-fm-ink hover:border-fm-focus"
          >
            <List className="w-3.5 h-3.5" />
            <span>{showEventList ? 'Hide list' : 'Event list'}</span>
          </button>
        </div>
      </div>

      {/* Desktop Readable Full-Width SVG Atlas (380-460px height) */}
      <div className="hidden md:block overflow-x-auto">
        <svg
          viewBox={`${cameraX} ${cameraY} ${zoomedW} ${zoomedH}`}
          className="w-full min-h-[380px] max-h-[480px]"
        >
          {/* Aligned Date Columns */}
          {baselineEvents.map((ev, idx) => {
            const x = startX + idx * stepX;
            return (
              <g key={`col-${ev.id}`}>
                <line x1={x} y1="36" x2={x} y2={fullH - 24} stroke={palette.rule} strokeWidth="1" />
                <text x={x} y="24" textAnchor="middle" fill={palette.muted} fontSize="13" fontFamily="monospace">
                  {formatEventDate(ev)}
                </text>
              </g>
            );
          })}

          {branches.map((b, bIdx) => {
            const y = 92 + bIdx * rowGap;
            const parent = branches.find((p) => p.id === b.parentBranchId) ?? baseline;
            const parentIdx = parent ? branches.findIndex((p) => p.id === parent.id) : 0;
            const parentY = 92 + Math.max(0, parentIdx) * rowGap;
            const divSeq = b.isBaseline ? 0 : computeDivergenceIndexForBranch(b, parent);
            const blocked = isBranchBlocked(b);
            const held = isBranchHeld(b);
            const strokeColor = b.isBaseline
              ? palette.ink
              : blocked
                ? palette.conflict
                : palette.alt;

            const sortedEvents = [...(b.events ?? [])].sort((x, y2) => x.sequenceIndex - y2.sequenceIndex);
            const firstEv = sortedEvents[0];
            const lastEv = sortedEvents[sortedEvents.length - 1];
            const divX = startX + divSeq * stepX;
            const endX = startX + (lastEv?.sequenceIndex ?? 0) * stepX;

            return (
              <g key={b.id}>
                {b.isBaseline && firstEv && lastEv ? (
                  <line
                    x1={startX + firstEv.sequenceIndex * stepX}
                    y1={y}
                    x2={endX}
                    y2={y}
                    stroke={palette.ink}
                    strokeWidth="3"
                  />
                ) : (
                  <path
                    d={`M ${divX} ${parentY} C ${divX + 48} ${parentY}, ${divX + 48} ${y}, ${divX + 96} ${y} L ${
                      held ? endX + 44 : endX
                    } ${y}`}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="3"
                    strokeDasharray={held ? '7 5' : undefined}
                  />
                )}

                {held && (
                  <text x={endX + 52} y={y + 5} fill={palette.alt} fontSize="13" fontWeight="700">
                    Held
                  </text>
                )}

                {sortedEvents.map((ev) => {
                  const cx = startX + ev.sequenceIndex * stepX;
                  const isSel = b.id === activeBranch?.id && ev.sequenceIndex === selectedEventSeq;
                  const isEvBlocked =
                    ev.status === 'FAILED_DEPENDENCY' || ev.status === 'FAILED_ONCHAIN';
                  if (!b.isBaseline && ev.sequenceIndex < divSeq) return null;

                  const primaryLabel = formatAssetPairSummary(ev, decimalsByMint);
                  const roleTag =
                    b.isBaseline && ev.sequenceIndex === activeDivSeq
                      ? 'Original'
                      : !b.isBaseline && ev.sequenceIndex === divSeq
                        ? 'Changed'
                        : isEvBlocked
                          ? 'Blocked'
                          : null;

                  return (
                    <g
                      key={ev.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`${b.name}, Step ${ev.sequenceIndex + 1}: ${primaryLabel}`}
                      onClick={() => onSelectBranchAndEvent?.(b.id, ev.sequenceIndex)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectBranchAndEvent?.(b.id, ev.sequenceIndex);
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      {/* Generous invisible hit area */}
                      <circle cx={cx} cy={y} r="20" fill="transparent" />
                      {isSel && (
                        <circle cx={cx} cy={y} r="15" fill={palette.lime} stroke={palette.ink} strokeWidth="2.5" />
                      )}
                      {isEvBlocked ? (
                        <line
                          x1={cx}
                          y1={y - 12}
                          x2={cx}
                          y2={y + 12}
                          stroke={palette.conflict}
                          strokeWidth="4"
                        />
                      ) : (
                        <circle
                          cx={cx}
                          cy={y}
                          r="8"
                          fill={isSel ? palette.ink : palette.paper}
                          stroke={strokeColor}
                          strokeWidth="3"
                        />
                      )}
                      <text
                        x={cx}
                        y={y + 30}
                        textAnchor="middle"
                        fill={isSel ? palette.ink : palette.muted}
                        fontSize="13"
                        fontWeight={isSel ? '700' : '600'}
                      >
                        {primaryLabel}
                      </text>
                      {roleTag && (
                        <text
                          x={cx}
                          y={y - 20}
                          textAnchor="middle"
                          fill={isEvBlocked ? palette.conflict : palette.muted}
                          fontSize="11"
                          fontFamily="monospace"
                          fontWeight="700"
                        >
                          {roleTag}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Mobile Vertical Timeline (zero horizontal dragging, 44px+ touch targets) */}
      <div className="md:hidden space-y-3">
        {activeConsequence.found && activeConsequence.sequenceIndex !== null && (
          <button
            type="button"
            onClick={() =>
              onSelectBranchAndEvent?.(activeBranch?.id ?? '', activeConsequence.sequenceIndex!)
            }
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#BDFF69] px-3 py-2 text-xs font-bold text-[#080B10]"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            <span>Jump to first consequence (Step #{activeConsequence.sequenceIndex + 1})</span>
          </button>
        )}

        <ol className="space-y-3 border-l-2 border-fm-divider pl-4 ml-1.5">
          {combinedVerticalEvents.map(({ baseEv, altEv }) => {
            const targetEv = altEv ?? baseEv;
            const isSel = targetEv.sequenceIndex === selectedEventSeq;
            const isForkHere = !activeBranch?.isBaseline && targetEv.sequenceIndex === activeDivSeq;
            const isBlockedHere =
              targetEv.status === 'FAILED_DEPENDENCY' || targetEv.status === 'FAILED_ONCHAIN';
            return (
              <li key={baseEv.id} className="relative">
                <span
                  className="absolute -left-[23px] top-3 h-3 w-3 rounded-full border-2"
                  style={{
                    backgroundColor: isBlockedHere
                      ? palette.conflict
                      : isForkHere
                        ? palette.lime
                        : palette.paper,
                    borderColor: isBlockedHere ? palette.conflict : palette.ink,
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    onSelectBranchAndEvent?.(activeBranch?.id ?? '', targetEv.sequenceIndex)
                  }
                  className={`w-full min-h-[44px] rounded-xl border p-3 text-left space-y-1 transition-colors ${
                    isSel
                      ? 'border-fm-focus bg-fm-elevated ring-2 ring-fm-focus/40'
                      : 'border-fm-divider bg-fm-page'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-mono text-fm-muted">
                    <span>{formatEventDate(targetEv)}</span>
                    <span style={{ color: isBlockedHere ? palette.conflict : palette.muted }}>
                      {isBlockedHere
                        ? 'Blocked'
                        : isForkHere
                          ? 'Changed decision'
                          : targetEv.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-fm-ink">
                    {formatAssetPairSummary(targetEv, decimalsByMint)}
                  </div>
                  {altEv && altEv.sequenceIndex >= activeDivSeq && (
                    <div className="text-xs text-fm-muted">
                      Recorded: {formatAssetPairSummary(baseEv, decimalsByMint)}
                    </div>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {showEventList && activeBranch && (
        <ol className="space-y-2 border-t border-fm-divider pt-3">
          {(activeBranch.events ?? []).map((ev) => {
            const isSel = ev.sequenceIndex === selectedEventSeq;
            return (
              <li key={ev.id}>
                <button
                  type="button"
                  onClick={() => onSelectBranchAndEvent?.(activeBranch.id, ev.sequenceIndex)}
                  className={`w-full min-h-[44px] flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs ${
                    isSel
                      ? 'border-fm-focus bg-fm-elevated font-bold text-fm-ink'
                      : 'border-fm-divider bg-fm-page text-fm-muted hover:text-fm-ink'
                  }`}
                >
                  <span>
                    Step #{ev.sequenceIndex + 1} · {formatAssetPairSummary(ev, decimalsByMint)}
                  </span>
                  <span className="font-mono">{ev.status.replace(/_/g, ' ')}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
