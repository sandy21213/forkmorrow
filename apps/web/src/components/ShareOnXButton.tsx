'use client';

import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Share2, X } from 'lucide-react';

export function buildForkXPost(params: {
  branchName: string;
  baselineName?: string;
  baselineSol?: string | null;
  alternativeSol?: string | null;
  isBalancesMasked?: boolean;
  customHeadline?: string;
}): string {
  if (params.customHeadline) {
    return `${params.customHeadline} - explored on @forkmorrow`;
  }
  if (params.isBalancesMasked) {
    return `Explored an alternate Solana timeline ("${params.branchName}") on @forkmorrow - same wallet history, different decision.`;
  }
  if (params.alternativeSol && params.baselineSol && params.alternativeSol !== params.baselineSol) {
    return `If I hadn't made that trade (${params.branchName}), I'd have ${params.alternativeSol} left instead of ${params.baselineSol} - tested on @forkmorrow`;
  }
  return `Simulated "${params.branchName}" vs "${params.baselineName ?? 'What actually happened'}" on @forkmorrow - see what changes downstream.`;
}

export function ShareOnXButton({
  text,
  url,
  label = 'Share on X',
  accentColor = '#75D7FF',
  compact = false,
}: {
  text: string;
  url?: string;
  label?: string;
  accentColor?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(text);
  const [copied, setCopied] = useState(false);

  const handleOpen = () => {
    setDraft(text);
    setOpen((prev) => !prev);
  };

  const resolvedUrl =
    url ?? (typeof window !== 'undefined' ? window.location.href : 'https://forkmorrow.app');

  const intentHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(draft)}&url=${encodeURIComponent(resolvedUrl)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${draft}\n${resolvedUrl}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={handleOpen}
        style={{ borderColor: accentColor, color: accentColor }}
        className={`inline-flex items-center gap-1.5 rounded-xl border-2 bg-[#101018] font-bold transition-transform hover:-translate-y-0.5 active:translate-y-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Share2 className="w-3.5 h-3.5" />
        <span>{label}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Share on X preview"
          className="fixed inset-x-4 bottom-4 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:bottom-auto sm:mt-2 sm:w-96 rounded-2xl border-2 border-[#75D7FF] bg-[#1C1C2A] p-4 shadow-[6px_6px_0_0_#101018] space-y-3 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono font-bold uppercase text-[#75D7FF]">
              Share on X (Preview)
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close Share on X preview"
              className="rounded-lg border border-[#34354A] p-1 text-[#B4B6C8] hover:text-[#FAF8F0]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            maxLength={280}
            aria-label="X post draft"
            className="w-full rounded-xl border-2 border-[#34354A] bg-[#101018] p-2.5 text-xs text-[#FAF8F0] focus:border-[#75D7FF] focus:outline-none"
          />

          <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
            <span className={draft.length > 260 ? 'text-[#FFAA55]' : 'text-[#B4B6C8]'}>
              {draft.length} / 280
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-lg border border-[#34354A] bg-[#101018] px-2.5 py-1.5 text-xs font-bold text-[#FAF8F0] hover:border-[#63FF9D]"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#63FF9D]" />
                    <span className="text-[#63FF9D]">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy post</span>
                  </>
                )}
              </button>
              <a
                href={intentHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border-2 border-[#63FF9D] bg-[#63FF9D] px-3 py-1.5 text-xs font-extrabold text-[#101018] hover:brightness-95"
              >
                <span>Post on X</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
