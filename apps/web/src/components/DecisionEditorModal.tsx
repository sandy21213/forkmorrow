'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChunkyButton,
  SPRING_CHUNKY,
  formatBaseAmount,
  formatTokenSymbol,
} from './MotionPrimitives';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  ShieldCheck,
  X,
} from 'lucide-react';

const SOL_MINT = 'So11111111111111111111111111111111111111112';

export interface DecisionEditorEvent {
  id: string;
  eventIdentity?: string;
  sequenceIndex: number;
  slot: number;
  blockTime: number | null;
  signature?: string;
  actionType: string;
  protocolSlug: string;
  isExternalFlow: boolean;
  inputs: Record<string, string>;
  outputs: Record<string, string>;
  feeLamports: string;
  decimalsByMint: Record<string, number>;
  notes?: string;
}

export interface DecisionSubmitPayload {
  mode: 'SKIP' | 'SCALE_50' | 'CUSTOM' | 'UNCHANGED';
  amountInput?: string;
  customInputAmountBase?: string;
  percentageBasis?: 'ORIGINAL_TRADE' | 'TOTAL_HOLDINGS';
  percentageValue?: string;
  continuationPolicy:
    | 'STRICT_REPLAY'
    | 'PROPORTIONAL_REPLAY'
    | 'HOLD_AFTER_FORK'
    | 'MANUAL_TIMELINE';
}

interface PreviewResponse {
  valid: boolean;
  errorMessage?: string;
  requestKey?: string;
  inputMint: string;
  inputDecimals: number;
  outputMint: string | null;
  outputDecimals: number;
  outputDecimalsKnown?: boolean;
  originalInputBase: string;
  proposedInputBase: string;
  retainedBase: string;
  estimatedOutputBase: string;
  feeLamports: string;
  executionModel: 'UNCHANGED' | 'SKIPPED' | 'CONSTANT_PRODUCT_AMM' | 'PROPORTIONAL_MODEL';
  executionNote: string;
  basisEquationLabel?: string;
  holdingsVerified?: boolean;
  holdingsUnavailableReason?: string;
  sufficientFunds: boolean;
  capabilities: {
    canWaitBeforeActing: boolean;
    waitUnavailableReason?: string;
    canChooseDifferentAsset: boolean;
    assetUnavailableReason?: string;
  };
}

function baseToInputString(baseStr: string, decimals: number): string {
  const num = Number(baseStr) / 10 ** decimals;
  if (!Number.isFinite(num)) return '0';
  return num.toFixed(Math.min(decimals, 6)).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}

export function DecisionEditorModal({
  open,
  event,
  balancesBeforeEvent,
  holdingsVerified = true,
  holdingsUnavailableReason,
  parentBranchId,
  walletAddress,
  selectedSignature,
  universeId,
  onClose,
  onSubmit,
  isSubmitting = false,
}: {
  open: boolean;
  event: DecisionEditorEvent | null;
  balancesBeforeEvent: Record<string, string>;
  holdingsVerified?: boolean;
  holdingsUnavailableReason?: string;
  parentBranchId?: string;
  walletAddress?: string;
  selectedSignature?: string;
  universeId?: string;
  onClose: () => void;
  onSubmit: (payload: DecisionSubmitPayload) => void;
  isSubmitting?: boolean;
}) {
  const inputEntries = useMemo(() => (event ? Object.entries(event.inputs) : []), [event]);
  const outputEntries = useMemo(() => (event ? Object.entries(event.outputs) : []), [event]);
  const inputMint = inputEntries[0]?.[0] ?? SOL_MINT;
  const origInBase = inputEntries[0]?.[1] ?? '0';
  const inputDecimals = event?.decimalsByMint[inputMint] ?? (inputMint === SOL_MINT ? 9 : 6);
  const outputMint = outputEntries[0]?.[0] ?? null;

  const isPurchase = inputMint === SOL_MINT && outputMint !== SOL_MINT;
  const isSale =
    inputMint !== SOL_MINT &&
    (outputMint === SOL_MINT ||
      outputMint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' ||
      outputMint === 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB');

  const origLabel = isPurchase
    ? 'Originally spent'
    : isSale
      ? 'Originally sold'
      : 'Originally swapped';
  const inputFieldLabel = isPurchase
    ? 'My amount'
    : isSale
      ? 'Sell this much'
      : 'Swap this much';

  const [amountInput, setAmountInput] = useState('');
  const [percentageBasis, setPercentageBasis] = useState<'ORIGINAL_TRADE' | 'TOTAL_HOLDINGS'>(
    'ORIGINAL_TRADE'
  );
  const [selectedPct, setSelectedPct] = useState<number | null>(50);
  const [policy, setPolicy] = useState<DecisionSubmitPayload['continuationPolicy']>(
    'MANUAL_TIMELINE'
  );
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewKey, setPreviewKey] = useState<string>('');
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const reqSeqRef = useRef(0);

  const currentInputKey = useMemo(
    () =>
      JSON.stringify({
        evId: event?.id ?? '',
        identity: event?.eventIdentity ?? '',
        parent: parentBranchId ?? '',
        amt: amountInput.trim(),
        basis: percentageBasis,
        pct: selectedPct,
        verified: holdingsVerified,
      }),
    [event?.id, event?.eventIdentity, parentBranchId, amountInput, percentageBasis, selectedPct, holdingsVerified]
  );

  const isPreviewCurrent = Boolean(preview && previewKey === currentInputKey && !previewError);

  useEffect(() => {
    if (!open || !event) return;
    const halfBase = (BigInt(origInBase) / 2n).toString();
    setAmountInput(baseToInputString(halfBase, inputDecimals));
    setPercentageBasis('ORIGINAL_TRADE');
    setSelectedPct(50);
    setShowAdvanced(false);
    setPreview(null);
    setPreviewKey('');
    setPreviewError(null);
  }, [open, event, origInBase, inputDecimals]);

  useEffect(() => {
    if (!open || !event) return;
    const mySeq = ++reqSeqRef.current;
    const reqKey = currentInputKey;
    const controller = new AbortController();
    // Immediately invalidate stale preview on any quote input change
    setPreviewError(null);
    setPreviewLoading(true);

    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/v1/decisions/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            event,
            balancesBeforeEvent,
            walletAddress,
            selectedSignature,
            universeId,
            parentBranchId,
            amountInput,
            percentageBasis,
            percentageValue: selectedPct !== null ? String(selectedPct) : undefined,
            holdingsVerified,
            holdingsMissingReason: holdingsUnavailableReason,
            requestKey: reqKey,
          }),
        });
        if (!res.ok) {
          throw new Error(`Preview failed (${res.status})`);
        }
        const json = (await res.json()) as { preview?: PreviewResponse };
        if (mySeq !== reqSeqRef.current) return;
        if (json.preview && (!json.preview.requestKey || json.preview.requestKey === reqKey)) {
          setPreview(json.preview);
          setPreviewKey(reqKey);
          setPreviewError(null);
        }
      } catch (err) {
        if (controller.signal.aborted || mySeq !== reqSeqRef.current) return;
        setPreviewError(err instanceof Error ? err.message : 'Preview request failed');
      } finally {
        if (mySeq === reqSeqRef.current) setPreviewLoading(false);
      }
    }, 150);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [
    open,
    event,
    balancesBeforeEvent,
    amountInput,
    percentageBasis,
    selectedPct,
    holdingsVerified,
    holdingsUnavailableReason,
    currentInputKey,
    retryNonce,
  ]);

  if (!open || !event) return null;

  const effectiveHoldingsVerified =
    preview?.holdingsVerified !== undefined ? preview.holdingsVerified : holdingsVerified;
  const effectiveHoldingsReason =
    preview?.holdingsUnavailableReason ?? holdingsUnavailableReason;

  const applyPercentage = (pct: number, basis: 'ORIGINAL_TRADE' | 'TOTAL_HOLDINGS' = percentageBasis) => {
    if (basis === 'TOTAL_HOLDINGS' && !effectiveHoldingsVerified) return;
    setSelectedPct(pct);
    setPercentageBasis(basis);
    const basisBase =
      basis === 'TOTAL_HOLDINGS'
        ? BigInt(balancesBeforeEvent[inputMint] ?? '0')
        : BigInt(origInBase);
    const nextBase = (basisBase * BigInt(pct)) / 100n;
    setAmountInput(baseToInputString(nextBase.toString(), inputDecimals));
  };

  const handleCommit = () => {
    if (!preview || !isPreviewCurrent || !preview.valid) return;
    const mode: DecisionSubmitPayload['mode'] =
      preview.proposedInputBase === '0'
        ? 'SKIP'
        : preview.proposedInputBase === origInBase
          ? 'UNCHANGED'
          : selectedPct === 50 && percentageBasis === 'ORIGINAL_TRADE'
            ? 'SCALE_50'
            : 'CUSTOM';

    onSubmit({
      mode,
      amountInput,
      customInputAmountBase: preview.proposedInputBase,
      percentageBasis,
      percentageValue: selectedPct !== null ? String(selectedPct) : undefined,
      continuationPolicy: policy,
    });
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          transition={SPRING_CHUNKY}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label="What would you have done decision editor"
          className="w-full max-w-xl rounded-2xl border-2 border-[#63FF9D] bg-[#1C1C2A] p-5 sm:p-6 shadow-[6px_6px_0_0_#101018] space-y-5 my-8"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-mono font-extrabold uppercase text-[#63FF9D]">
                Step #{event.sequenceIndex + 1} · {event.protocolSlug}
              </div>
              <h2 className="text-xl font-extrabold text-[#FAF8F0]">What would you have done?</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close decision editor"
              className="rounded-lg border border-[#34354A] p-1.5 text-[#B4B6C8] hover:text-[#FAF8F0]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Original vs Editable Amount */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border-2 border-[#34354A] bg-[#101018] p-3.5">
              <div className="text-[11px] font-mono text-[#B4B6C8]">{origLabel}</div>
              <div className="text-base font-mono font-extrabold text-[#FAF8F0] mt-1">
                {formatBaseAmount(origInBase, inputDecimals)} {formatTokenSymbol(inputMint)}
              </div>
            </div>

            <div className="rounded-xl border-2 border-[#75D7FF] bg-[#101018] p-3.5 space-y-1">
              <label
                htmlFor="decision-amount-input"
                className="block text-[11px] font-mono font-bold text-[#75D7FF]"
              >
                {inputFieldLabel} ({formatTokenSymbol(inputMint)})
              </label>
              <input
                id="decision-amount-input"
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => {
                  setSelectedPct(null);
                  setAmountInput(e.target.value);
                }}
                placeholder="0.0"
                className="w-full rounded-lg border border-[#34354A] bg-[#1C1C2A] px-2.5 py-1.5 text-base font-mono font-extrabold text-[#FAF8F0] focus:border-[#75D7FF] focus:outline-none"
              />
            </div>
          </div>

          {/* Percentage Basis Toggle (for Sales) + Quick Percentages */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#B4B6C8]">
                {percentageBasis === 'ORIGINAL_TRADE'
                  ? 'Share of original trade'
                  : 'Share of total holdings'}
              </span>
              {isSale && (
                <div className="inline-flex rounded-lg border border-[#34354A] bg-[#101018] p-0.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => applyPercentage(selectedPct ?? 50, 'ORIGINAL_TRADE')}
                    className={`rounded-md px-2 py-1 ${
                      percentageBasis === 'ORIGINAL_TRADE'
                        ? 'bg-[#AC8AFF] text-[#101018]'
                        : 'text-[#B4B6C8]'
                    }`}
                  >
                    Of original trade
                  </button>
                  <button
                    type="button"
                    disabled={!effectiveHoldingsVerified}
                    title={!effectiveHoldingsVerified ? effectiveHoldingsReason : undefined}
                    onClick={() => applyPercentage(selectedPct ?? 50, 'TOTAL_HOLDINGS')}
                    className={`rounded-md px-2 py-1 disabled:opacity-40 ${
                      percentageBasis === 'TOTAL_HOLDINGS'
                        ? 'bg-[#AC8AFF] text-[#101018]'
                        : 'text-[#B4B6C8]'
                    }`}
                  >
                    Of total holdings
                  </button>
                </div>
              )}
            </div>
            {!effectiveHoldingsVerified && effectiveHoldingsReason && (
              <div className="text-[11px] text-[#FFAA55]">{effectiveHoldingsReason}</div>
            )}

            <div className="grid grid-cols-5 gap-2">
              {[
                { pct: 0, label: '0% (Skip)' },
                { pct: 25, label: '25%' },
                { pct: 50, label: '50% (Half)' },
                { pct: 75, label: '75%' },
                { pct: 100, label: '100%' },
              ].map((btn) => {
                const active = selectedPct === btn.pct;
                return (
                  <button
                    key={btn.pct}
                    type="button"
                    onClick={() => applyPercentage(btn.pct)}
                    className={`rounded-xl border-2 px-2 py-2 text-xs font-extrabold transition-colors min-h-[40px] ${
                      active
                        ? 'border-[#63FF9D] bg-[#63FF9D] text-[#101018]'
                        : 'border-[#34354A] bg-[#101018] text-[#FAF8F0] hover:border-[#63FF9D]'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Continuation Policy */}
          <div className="space-y-1.5">
            <label
              htmlFor="decision-policy-select"
              className="block text-xs font-bold text-[#B4B6C8]"
            >
              If a later trade needs more tokens than you have:
            </label>
            <select
              id="decision-policy-select"
              value={policy}
              onChange={(e) =>
                setPolicy(e.target.value as DecisionSubmitPayload['continuationPolicy'])
              }
              className="w-full rounded-xl border-2 border-[#34354A] bg-[#101018] px-3 py-2 text-xs font-bold text-[#FAF8F0]"
            >
              <option value="MANUAL_TIMELINE">
                Ask me when a later trade can&apos;t happen (Interactive)
              </option>
              <option value="PROPORTIONAL_REPLAY">
                Proportional Replay (Resize later trades automatically)
              </option>
              <option value="STRICT_REPLAY">
                Strict Replay (Block incompatible later trades)
              </option>
              <option value="HOLD_AFTER_FORK">Hold After Fork (Skip all later trades)</option>
            </select>
          </div>

          {/* Live Server Preview Box */}
          <div className="rounded-xl border-2 border-[#34354A] bg-[#101018] p-4 space-y-2.5 tabular-nums">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="font-bold text-[#AC8AFF]">
                LIVE PREVIEW {previewLoading ? '(Updating…)' : ''}
              </span>
              {preview && (
                <span className="text-[#B4B6C8]">{preview.executionModel}</span>
              )}
            </div>

            {preview && (
              <>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-[10px] text-[#B4B6C8]">Proposed</div>
                    <div className="font-mono font-bold text-[#FAF8F0]">
                      {formatBaseAmount(preview.proposedInputBase, preview.inputDecimals)}{' '}
                      {formatTokenSymbol(preview.inputMint)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#B4B6C8]">You would keep</div>
                    <div className="font-mono font-bold text-[#63FF9D]">
                      {formatBaseAmount(preview.retainedBase, preview.inputDecimals)}{' '}
                      {formatTokenSymbol(preview.inputMint)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#B4B6C8]">Est. output</div>
                    <div className="font-mono font-bold text-[#75D7FF]">
                      {!preview.outputMint
                        ? '-'
                        : preview.outputDecimalsKnown === false
                          ? 'Human-readable quantity unavailable'
                          : `${formatBaseAmount(preview.estimatedOutputBase, preview.outputDecimals)} ${formatTokenSymbol(preview.outputMint)}`}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-[#B4B6C8] flex items-center gap-1.5 pt-1 border-t border-[#34354A]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#63FF9D] shrink-0" />
                  <span>
                    {preview.basisEquationLabel
                      ? `${preview.basisEquationLabel} · ${preview.executionNote}`
                      : preview.executionNote}
                  </span>
                </div>

                {previewError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#FF6B6B] bg-[#1C1C2A] p-2.5 text-xs font-bold text-[#FF6B6B] flex items-center justify-between gap-2"
                  >
                    <span>{previewError}</span>
                    <button
                      type="button"
                      onClick={() => setRetryNonce((n) => n + 1)}
                      className="rounded-md border border-[#FF6B6B] px-2 py-1 text-[11px] hover:bg-[#101018]"
                    >
                      Retry preview
                    </button>
                  </div>
                )}

                {!previewError && !preview.valid && preview.errorMessage && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#FF6B6B] bg-[#1C1C2A] p-2.5 text-xs font-bold text-[#FF6B6B] flex items-center gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{preview.errorMessage}</span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Honest Timing & Asset Capability Options */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((s) => !s)}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#75D7FF] hover:underline"
            >
              <span>Timing &amp; Asset options (Wait before acting / Different token)</span>
              {showAdvanced ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showAdvanced && (
              <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 text-xs">
                <div className="rounded-xl border border-[#34354A] bg-[#101018] p-3 space-y-1">
                  <div className="inline-flex items-center gap-1.5 font-bold text-[#FFAA55]">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Wait before acting</span>
                  </div>
                  <p className="text-[11px] text-[#B4B6C8]">
                    {preview?.capabilities.waitUnavailableReason ??
                      'Requires replaying intervening historical transactions and verified pool quotes at the target slot.'}
                  </p>
                </div>
                <div className="rounded-xl border border-[#34354A] bg-[#101018] p-3 space-y-1">
                  <div className="inline-flex items-center gap-1.5 font-bold text-[#AC8AFF]">
                    <Coins className="w-3.5 h-3.5" />
                    <span>Choose a different asset</span>
                  </div>
                  <p className="text-[11px] text-[#B4B6C8]">
                    {preview?.capabilities.assetUnavailableReason ??
                      'Historical liquidity for this alternative route is unavailable.'}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#34354A]">
            <ChunkyButton variant="ghost" onClick={onClose} className="px-4 py-2 text-xs">
              Cancel
            </ChunkyButton>
            <ChunkyButton
              variant="primary"
              onClick={handleCommit}
              disabled={isSubmitting || previewLoading || !isPreviewCurrent || !preview?.valid}
              className="px-5 py-2 text-xs"
            >
              {isSubmitting
                ? 'Creating timeline…'
                : previewLoading
                  ? 'Updating preview…'
                  : 'Create timeline'}
            </ChunkyButton>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
