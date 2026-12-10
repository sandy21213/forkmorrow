'use client';

import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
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
import { ArrowDown, ArrowRight, Focus, List, Maximize2, RotateCcw, SlidersHorizontal, ZoomIn, ZoomOut } from 'lucide-react';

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
  const prefersReducedMotion = useReducedMotion();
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
    const openEv = baselineEvents[0];
    const forkEv = baselineEvents[forkSeq];
    const laterEv = baselineEvents[laterSeq];

    const isCanonicalBonk = Boolean(
      isGuidedBonkDemo &&
        forkEv &&
        Object.keys(forkEv.outputAssetsJson ?? {}).includes(BONK_MINT)
    );

    const openDate = formatEventDate(openEv);
    const forkDate = formatEventDate(forkEv);
    const laterDate = formatEventDate(laterEv);

    const initialEntries = Object.entries(baseline?.initialBalancesJson ?? {});
    const openingEntry = initialEntries[0];
    const openingBalanceText = (() => {
      if (!openingEntry) return 'Balance unavailable';
      const [mint, amt] = openingEntry;
      const dec = tryResolveExplorerDecimals(mint, decimalsByMint, openEv?.decimalsByMintJson);
      if (dec === null) return 'Quantity unavailable';
      return `${formatBaseAmount(amt, dec)} ${formatTokenSymbol(mint)}`;
    })();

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
    const blocked = !shouldConcealOutcome && !isOriginal && isBranchBlocked(activeBranch);
    const held = !shouldConcealOutcome && !isOriginal && isBranchHeld(activeBranch);

    const shortfall = !shouldConcealOutcome && blocked ? consequence.shortfall : undefined;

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

    const altStroke = blocked ? palette.conflict : palette.alt;
    const pathAnim = prefersReducedMotion
      ? undefined
      : { initial: { pathLength: 0.25 }, animate: { pathLength: 1 }, transition: { duration: 0.22 } };

    return (
      <section
        id="reality-explorer"
        aria-label="Forkmorrow Reality Explorer"
        className="w-full space-y-6"
      >
        {/* Top Editorial Prompt + Provenance */}
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between border-b border-fm-divider pb-5">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="font-serif text-3xl sm:text-5xl font-normal tracking-tight text-fm-ink leading-[1.08]">
              {editorialQuestion}
            </h1>
            <p className="text-base sm:text-lg text-fm-muted">
              {editorialSubtitle}
            </p>
          </div>
          {provenanceCaption && (
            <p className="text-xs font-mono text-fm-muted shrink-0">
              {provenanceCaption}
            </p>
          )}
        </div>

        {/* Desktop Horizontal Atlas Spread */}
        <div className="hidden md:block space-y-5">
          <div className="grid grid-cols-[180px_1fr_290px] items-start gap-6">
            {/* Column 1: Opening state */}
            <div className="pt-4 space-y-1">
              <div className="text-xs font-mono text-fm-muted">{openDate}</div>
              <div className="text-sm font-semibold text-fm-ink">Opening balance</div>
              <div className="text-sm font-mono tabular-nums text-fm-muted">{openingBalanceText}</div>
            </div>

            {/* Column 2: The Fork Joint + SVG Drawing */}
            <div className="space-y-4">
              <svg
                viewBox="0 0 680 168"
                className="w-full h-auto overflow-visible"
                role="img"
                aria-label={
                  shouldConcealOutcome
                    ? 'Timeline diagram showing the recorded trade and an unrevealed alternate path reaching the later sale date.'
                    : 'Timeline diagram comparing the recorded trade path against the selected alternate decision.'
                }
              >
                <line x1="24" y1="16" x2="24" y2="152" stroke={palette.rule} strokeWidth="1" />
                <line x1="210" y1="16" x2="210" y2="152" stroke={palette.rule} strokeWidth="1" />
                <line x1="610" y1="16" x2="610" y2="152" stroke={palette.rule} strokeWidth="1" />

                <text x="24" y="12" fill={palette.muted} fontSize="11" fontFamily="monospace">
                  {openDate}
                </text>
                <text x="210" y="12" fill={palette.muted} fontSize="11" fontFamily="monospace">
                  {forkDate} · Decision
                </text>
                <text x="610" y="12" textAnchor="end" fill={palette.muted} fontSize="11" fontFamily="monospace">
                  {laterDate} · Later event
                </text>

                <line x1="24" y1="54" x2="610" y2="54" stroke={palette.ink} strokeWidth="2.5" />
                <circle cx="24" cy="54" r="4.5" fill={palette.ink} />
                <circle cx="210" cy="54" r="6" fill={palette.paper} stroke={palette.ink} strokeWidth="2.5" />
                <circle cx="610" cy="54" r="5" fill={palette.ink} />

                <text x="224" y="40" fill={palette.ink} fontSize="12" fontWeight="600">
                  Recorded: {recordedForkSummary}
                </text>
                <text x="598" y="40" textAnchor="end" fill={palette.ink} fontSize="12" fontWeight="600">
                  {recordedLaterSummary}
                </text>

                {!isOriginal && (
                  <>
                    <motion.path
                      key={`${selectedDecision}-${consequenceRevealed ? 'rev' : 'hid'}`}
                      d={
                        held
                          ? 'M 210 54 C 265 54, 275 118, 335 118 L 664 118'
                          : 'M 210 54 C 265 54, 275 118, 335 118 L 610 118'
                      }
                      fill="none"
                      stroke={shouldConcealOutcome ? palette.alt : altStroke}
                      strokeWidth="2.5"
                      strokeDasharray={shouldConcealOutcome || held ? '6 5' : undefined}
                      {...(consequenceRevealed && !prefersReducedMotion ? pathAnim : {})}
                    />
                    <circle cx="210" cy="54" r="7" fill={palette.lime} stroke={palette.ink} strokeWidth="2" />

                    {shouldConcealOutcome ? (
                      <g>
                        <circle
                          cx="610"
                          cy="118"
                          r="10"
                          fill={palette.paper}
                          stroke={palette.alt}
                          strokeWidth="2"
                        />
                        <text
                          x="610"
                          y="122"
                          textAnchor="middle"
                          fill={palette.alt}
                          fontSize="12"
                          fontWeight="700"
                        >
                          ?
                        </text>
                      </g>
                    ) : blocked ? (
                      <line
                        x1="610"
                        y1="104"
                        x2="610"
                        y2="132"
                        stroke={palette.conflict}
                        strokeWidth="3.5"
                      />
                    ) : held ? (
                      <g>
                        <circle cx="610" cy="118" r="4" fill={palette.paper} stroke={palette.alt} strokeWidth="2" />
                        <text x="622" y="112" fill={palette.alt} fontSize="11" fontWeight="700">
                          Held
                        </text>
                      </g>
                    ) : (
                      <circle cx="610" cy="118" r="5" fill={palette.alt} />
                    )}
                  </>
                )}
              </svg>

              {/* Decision controls directly at the fork */}
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Choose a decision">
                {decisionOptions.map((opt) => {
                  const active = selectedDecision === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectDecision?.(opt.key)}
                      className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                        active
                          ? 'border-[#080B10] bg-[#BDFF69] text-[#080B10] font-bold'
                          : 'border-fm-divider bg-fm-panel text-fm-ink hover:border-fm-focus'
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
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-fm-divider bg-fm-elevated px-3.5 py-2 text-xs sm:text-sm font-semibold text-fm-ink hover:border-fm-focus"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Custom amount</span>
                  </button>
                )}
              </div>
            </div>

            {/* Column 3: Later Event Outcome / Reveal Action */}
            <div className="pt-4 space-y-3 border-l border-fm-divider pl-5">
              <div className="text-xs font-mono text-fm-muted">{laterDate}</div>

              {isOriginal ? (
                <div className="space-y-2">
                  <div className="text-base font-bold text-fm-ink">
                    {recordedLaterSummary}
                  </div>
                  <p className="text-sm text-fm-muted leading-relaxed">
                    Choose an alternate decision at the fork joint to see how this later event changes.
                  </p>
                </div>
              ) : shouldConcealOutcome ? (
                <div className="space-y-3">
                  <div className="text-base font-bold text-fm-ink">
                    Does the later sale still execute?
                  </div>
                  <p className="text-sm text-fm-muted leading-relaxed">
                    Both timelines reach {laterDate}. Follow the sale to check what happens with your changed position.
                  </p>
                  {onRevealConsequence && (
                    <button
                      type="button"
                      onClick={() => onRevealConsequence(laterSeq)}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BDFF69] px-4 py-2 text-sm font-bold text-[#080B10] hover:opacity-95"
                    >
                      <span>Follow the later sale</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    className="text-base font-bold"
                    style={{ color: blocked ? palette.conflict : palette.ink }}
                  >
                    {consequence.headline}
                  </div>
                  <p className="text-sm text-fm-ink leading-relaxed">
                    {consequence.explanation}
                  </p>
                  {shortfall && (
                    <dl className="grid grid-cols-3 gap-2 border-t border-b border-fm-divider py-2.5 text-xs tabular-nums">
                      <div>
                        <dt className="text-fm-muted">Needed</dt>
                        <dd className="font-mono font-bold text-fm-ink">{shortfall.requiredFormatted}</dd>
                      </div>
                      <div>
                        <dt className="text-fm-muted">Available</dt>
                        <dd className="font-mono font-bold text-fm-ink">
                          {shortfall.availableFormatted ?? 'Unknown'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-fm-muted">Short by</dt>
                        <dd className="font-mono font-bold" style={{ color: palette.conflict }}>
                          {shortfall.shortfallFormatted ?? 'Unknown'}
                        </dd>
                      </div>
                    </dl>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {onSelectBranchAndEvent && (
                      <button
                        type="button"
                        onClick={() => onSelectBranchAndEvent(activeBranch?.id ?? '', forkSeq)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-fm-divider bg-fm-elevated px-3 py-1.5 text-xs font-semibold text-fm-ink hover:border-fm-focus"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Return to the purchase</span>
                      </button>
                    )}
                    {onContinueAction && (
                      <button
                        type="button"
                        onClick={onContinueAction}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#BDFF69] px-3.5 py-1.5 text-xs font-bold text-[#080B10] hover:opacity-95"
                      >
                        <span>{continueLabel}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Vertical Composition: Recorded trade -> Decision -> Later event */}
        <div className="md:hidden space-y-4 border-l-2 border-fm-divider pl-4 ml-1.5">
          <div className="relative space-y-1">
            <span
              className="absolute -left-[23px] top-1 h-3 w-3 rounded-full border-2"
              style={{ backgroundColor: palette.paper, borderColor: palette.ink }}
            />
            <div className="text-xs font-mono text-fm-muted">{forkDate} · Recorded trade</div>
            <div className="text-base font-bold text-fm-ink">{recordedForkSummary}</div>
          </div>

          <div className="relative space-y-2.5 pt-1">
            <span
              className="absolute -left-[23px] top-2 h-3 w-3 rounded-full border-2"
              style={{ backgroundColor: palette.lime, borderColor: palette.ink }}
            />
            <div className="text-xs font-semibold text-fm-muted">Your decision at the fork</div>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Choose a decision on mobile">
              {decisionOptions.map((opt) => {
                const active = selectedDecision === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectDecision?.(opt.key)}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-semibold text-left transition-colors ${
                      active
                        ? 'border-[#080B10] bg-[#BDFF69] text-[#080B10] font-bold'
                        : 'border-fm-divider bg-fm-panel text-fm-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative space-y-2.5 pt-1">
            <span
              className="absolute -left-[23px] top-1.5 h-3 w-3 rounded-full border-2"
              style={{
                backgroundColor: blocked ? palette.conflict : palette.paper,
                borderColor: blocked ? palette.conflict : isOriginal ? palette.ink : palette.alt,
              }}
            />
            <div className="text-xs font-mono text-fm-muted">{laterDate} · Later event</div>
            {isOriginal ? (
              <p className="text-sm text-fm-muted">
                {recordedLaterSummary}. Pick an option above to see what changes.
              </p>
            ) : shouldConcealOutcome ? (
              <div className="space-y-2.5">
                <p className="text-sm text-fm-ink font-medium">
                  Outcome hidden until you follow the later sale.
                </p>
                {onRevealConsequence && (
                  <button
                    type="button"
                    onClick={() => onRevealConsequence(laterSeq)}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#BDFF69] px-4 py-2 text-sm font-bold text-[#080B10]"
                  >
                    <span>Follow the later sale</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="text-sm font-bold" style={{ color: blocked ? palette.conflict : palette.ink }}>
                  {consequence.headline}
                </div>
                <p className="text-sm text-fm-ink leading-relaxed">{consequence.explanation}</p>
                {shortfall && (
                  <dl className="grid grid-cols-3 gap-2 border-t border-b border-fm-divider py-2 text-xs tabular-nums">
                    <div>
                      <dt className="text-fm-muted">Needed</dt>
                      <dd className="font-mono font-bold text-fm-ink">{shortfall.requiredFormatted}</dd>
                    </div>
                    <div>
                      <dt className="text-fm-muted">Available</dt>
                      <dd className="font-mono font-bold text-fm-ink">
                        {shortfall.availableFormatted ?? 'Unknown'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-fm-muted">Short by</dt>
                      <dd className="font-mono font-bold" style={{ color: palette.conflict }}>
                        {shortfall.shortfallFormatted ?? 'Unknown'}
                      </dd>
                    </div>
                  </dl>
                )}
                {onContinueAction && (
                  <button
                    type="button"
                    onClick={onContinueAction}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#BDFF69] px-4 py-2 text-sm font-bold text-[#080B10]"
                  >
                    <span>{continueLabel}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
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

  const baseViewX = Math.max(0, startX + focusMinSeq * stepX - 130);
  const baseViewW = Math.max(
    540,
    (focusMaxSeq - focusMinSeq) * stepX + 280,
  );
  const zoomedW = Math.round(baseViewW / zoomScale);
  const zoomedH = Math.round(fullH / zoomScale);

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
                onClick={() => setCameraMode('FORK')}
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
                onClick={() => setCameraMode('FIT')}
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
          viewBox={`${cameraMode === 'FIT' ? 0 : baseViewX} 0 ${
            cameraMode === 'FIT' ? Math.round(fullW / zoomScale) : zoomedW
          } ${zoomedH}`}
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
