'use client';

import React, { useState } from 'react';
import {
  ChunkyButton,
  TactileCard,
  formatBaseAmount,
  formatTokenSymbol,
} from './MotionPrimitives';
import { AlertTriangle, CheckCircle2, SkipForward, StopCircle } from 'lucide-react';

export interface PausedConflictData {
  eventId: string;
  eventIdentity?: string;
  sequenceIndex: number;
  slot: number;
  actionType: string;
  missingMint: string;
  decimals: number;
  requiredBase: string;
  availableBase: string;
  availableAfterFeesBase: string;
  causingEventId: string | null;
  explanation: string;
  availableActions: Array<{
    action: 'SELL_AVAILABLE' | 'CUSTOM_AMOUNT' | 'SKIP_EVENT' | 'STOP_AND_COMPARE';
    label: string;
    enabled: boolean;
    disabledReason?: string;
    suggestedAmountBase?: string;
  }>;
}

export function ConflictResolverPanel({
  conflict,
  onResolve,
  isResolving = false,
  errorMessage,
}: {
  conflict: PausedConflictData;
  onResolve: (payload: {
    resolutionAction: 'SELL_AVAILABLE' | 'CUSTOM_AMOUNT' | 'SKIP_EVENT' | 'STOP_AND_COMPARE';
    customAmountInput?: string;
  }) => void;
  isResolving?: boolean;
  errorMessage?: string | null;
}) {
  const [customOpen, setCustomOpen] = useState(false);
  const [customAmount, setCustomAmount] = useState('');

  const sym = formatTokenSymbol(conflict.missingMint);
  const sellOpt = conflict.availableActions.find((a) => a.action === 'SELL_AVAILABLE');
  const customOpt = conflict.availableActions.find((a) => a.action === 'CUSTOM_AMOUNT');

  return (
    <TactileCard className="p-5 border-[#FFAA55] space-y-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-[#FFAA55] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="text-xs font-mono font-extrabold uppercase text-[#FFAA55]">
            Paused at Step #{conflict.sequenceIndex + 1} · Decision Needed
          </div>
          <p className="text-sm font-bold text-[#FAF8F0]">{conflict.explanation}</p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3 text-xs tabular-nums">
        <div className="rounded-xl border border-[#34354A] bg-[#101018] p-3">
          <div className="text-[#B4B6C8]">Original action needed</div>
          <div className="font-mono font-extrabold text-[#FAF8F0] mt-0.5">
            {formatBaseAmount(conflict.requiredBase, conflict.decimals)} {sym}
          </div>
        </div>
        <div className="rounded-xl border border-[#34354A] bg-[#101018] p-3">
          <div className="text-[#B4B6C8]">Available after fees</div>
          <div className="font-mono font-extrabold text-[#63FF9D] mt-0.5">
            {formatBaseAmount(conflict.availableAfterFeesBase, conflict.decimals)} {sym}
          </div>
        </div>
        <div className="rounded-xl border border-[#34354A] bg-[#101018] p-3">
          <div className="text-[#B4B6C8]">Action</div>
          <div className="font-mono font-extrabold text-[#75D7FF] mt-0.5">
            {conflict.actionType}
          </div>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-[#FF6B6B] bg-[#101018] p-3 text-xs font-bold text-[#FF6B6B]"
        >
          {errorMessage}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <ChunkyButton
          variant="primary"
          disabled={isResolving || !sellOpt?.enabled}
          onClick={() => onResolve({ resolutionAction: 'SELL_AVAILABLE' })}
          className="px-4 py-2 text-xs"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{sellOpt?.label ?? `Sell available ${sym}`}</span>
        </ChunkyButton>

        <ChunkyButton
          variant="secondary"
          disabled={isResolving || !customOpt?.enabled}
          onClick={() => setCustomOpen((s) => !s)}
          className="px-4 py-2 text-xs"
        >
          <span>Enter another amount</span>
        </ChunkyButton>

        <ChunkyButton
          variant="ghost"
          disabled={isResolving}
          onClick={() => onResolve({ resolutionAction: 'SKIP_EVENT' })}
          className="px-4 py-2 text-xs"
        >
          <SkipForward className="w-3.5 h-3.5" />
          <span>Skip this sale</span>
        </ChunkyButton>

        <ChunkyButton
          variant="ghost"
          disabled={isResolving}
          onClick={() => onResolve({ resolutionAction: 'STOP_AND_COMPARE' })}
          className="px-4 py-2 text-xs"
        >
          <StopCircle className="w-3.5 h-3.5" />
          <span>Stop here and compare</span>
        </ChunkyButton>
      </div>

      {sellOpt && !sellOpt.enabled && sellOpt.disabledReason && (
        <div className="text-xs text-[#FFAA55]">{sellOpt.disabledReason}</div>
      )}

      {customOpen && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#34354A]">
          <input
            type="text"
            inputMode="decimal"
            value={customAmount}
            onChange={(e) => setCustomAmount(e.target.value)}
            placeholder={`Amount in ${sym}`}
            aria-label={`Custom ${sym} amount`}
            className="rounded-xl border-2 border-[#75D7FF] bg-[#101018] px-3 py-2 text-xs font-mono text-[#FAF8F0]"
          />
          <ChunkyButton
            variant="primary"
            disabled={isResolving || !customAmount.trim()}
            onClick={() =>
              onResolve({
                resolutionAction: 'CUSTOM_AMOUNT',
                customAmountInput: customAmount.trim(),
              })
            }
            className="px-4 py-2 text-xs"
          >
            Apply {customAmount || sym}
          </ChunkyButton>
        </div>
      )}
    </TactileCard>
  );
}
