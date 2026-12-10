'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import Link from 'next/link';
import { EvidenceBadge } from '@forkmorrow/ui';
import { ChunkyButton, TactileCard } from '@/components/MotionPrimitives';
import { ShareOnXButton } from '@/components/ShareOnXButton';
import { ArrowRight, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';

const EXAMPLE_WALLET = 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36ZPTg3';

interface WeeklyStoryData {
  isQuiet: boolean;
  isIllustrative?: boolean;
  address?: string;
  weekStart: string;
  weekEnd: string;
  message?: string;
  stats?: {
    transactionCount: number;
    totalFeesSol: string;
    protocolsUsed: string[];
  };
  notableDecision?: {
    signature: string;
    summary: string;
    classification: string;
    blockTime: string;
    isReplayable?: boolean;
  } | null;
  sharePreview?: {
    maskedWallet: string;
    headline: string;
  };
}

const SAMPLE_STORY: WeeklyStoryData = {
  isQuiet: false,
  isIllustrative: true,
  address: 'DemoForK11111111111111111111111111111111111',
  weekStart: new Date(Date.now() - 7 * 86400000).toISOString(),
  weekEnd: new Date().toISOString(),
  stats: {
    transactionCount: 14,
    totalFeesSol: '0.002450',
    protocolsUsed: ['jupiter-v6', 'raydium', 'orca'],
  },
  notableDecision: {
    signature: 'DemoSig111111111111111111111111111111111111',
    summary: 'Swapped 10 SOL for 52M BONK on Jupiter v6 before a 50% pullback.',
    classification: 'SWAP',
    blockTime: new Date(Date.now() - 2 * 86400000).toISOString(),
  },
  sharePreview: {
    maskedWallet: 'Demo…1111',
    headline: "If I hadn't bought BONK and traded it, I'd still have 15.00 SOL left instead of 5.00 SOL.",
  },
};

const CHAPTERS = [
  { id: 0, label: '1. Week at a Glance', color: '#63FF9D' },
  { id: 1, label: '2. Fees & Protocols', color: '#75D7FF' },
  { id: 2, label: '3. Turning Point', color: '#FFAA55' },
  { id: 3, label: '4. Share Card', color: '#C8FF57' },
];

export default function WeeklyStoryPage() {
  const { publicKey, connected } = useWallet();
  const connectedAddr = publicKey?.toBase58() ?? '';

  const [address, setAddress] = useState(connectedAddr);
  const [submittedAddr, setSubmittedAddr] = useState(connectedAddr);
  const [sampleMode, setSampleMode] = useState(false);
  const [chapter, setChapter] = useState(0);

  const storyQuery = useQuery({
    queryKey: ['weekly-story', submittedAddr],
    enabled: Boolean(submittedAddr) && !sampleMode,
    queryFn: async () =>
      (await fetch(`/api/v1/weekly-story?address=${encodeURIComponent(submittedAddr)}`)).json(),
  });

  const data: WeeklyStoryData | undefined = sampleMode ? SAMPLE_STORY : storyQuery.data;

  const activeChapterMeta = CHAPTERS[chapter] ?? CHAPTERS[0]!;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#FAF8F0]">
            Weekly Wallet Story
          </h1>
          <p className="text-sm text-[#B4B6C8]">
            Turn the last 7 days of reconstructed Solana activity into an interactive 4-chapter
            deck.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setSampleMode(true);
            setChapter(0);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[#C8FF57] bg-[#1C1C2A] px-3.5 py-2 text-xs font-extrabold text-[#C8FF57] hover:bg-[#101018] shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Try Interactive Sample Story</span>
        </button>
      </div>

      <TactileCard className="p-4 space-y-3 border-[#75D7FF]">
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Enter a reconstructed Solana wallet address…"
            aria-label="Wallet address for weekly story"
            className="flex-1 rounded-xl border-2 border-[#34354A] bg-[#101018] px-3.5 py-2.5 text-sm font-mono text-[#FAF8F0]"
          />
          <ChunkyButton
            variant="primary"
            onClick={() => {
              setSampleMode(false);
              setChapter(0);
              setSubmittedAddr(address.trim());
            }}
            disabled={!address.trim()}
          >
            Generate 7-Day Story
          </ChunkyButton>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {connected && connectedAddr && (
            <button
              type="button"
              onClick={() => {
                setSampleMode(false);
                setChapter(0);
                setAddress(connectedAddr);
                setSubmittedAddr(connectedAddr);
              }}
              className="font-bold text-[#63FF9D] hover:underline"
            >
              Use connected wallet
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSampleMode(false);
              setChapter(0);
              setAddress(EXAMPLE_WALLET);
              setSubmittedAddr(EXAMPLE_WALLET);
            }}
            className="font-bold text-[#75D7FF] hover:underline"
          >
            Load example wallet
          </button>
        </div>
      </TactileCard>

      {!submittedAddr && !sampleMode && (
        <TactileCard className="p-6 text-sm text-[#B4B6C8] space-y-2">
          <div>
            Load a wallet in Time Machine first, enter its address above, or click{' '}
            <span className="text-[#C8FF57] font-bold">&ldquo;Try Interactive Sample Story&rdquo;</span>{' '}
            to explore the 4-chapter deck immediately.
          </div>
        </TactileCard>
      )}

      {data && (
        <TactileCard
          style={{ borderColor: activeChapterMeta.color }}
          className="p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                style={{ color: activeChapterMeta.color }}
                className="inline-flex items-center gap-1.5 text-xs font-mono font-extrabold uppercase"
              >
                <Sparkles className="w-3.5 h-3.5" />
                7-Day Story Deck
              </span>
              {data.isIllustrative && <EvidenceBadge level="ILLUSTRATIVE_DEMO" compact />}
            </div>
            <span className="text-xs font-mono text-[#B4B6C8]">
              {new Date(data.weekStart).toLocaleDateString()} →{' '}
              {new Date(data.weekEnd).toLocaleDateString()}
            </span>
          </div>

          {data.isQuiet ? (
            <div className="space-y-3">
              <div className="text-base font-extrabold text-[#FAF8F0]">Quiet week onchain</div>
              <p className="text-sm text-[#B4B6C8]">
                {data.message ?? data.sharePreview?.headline}
              </p>
              <div className="flex flex-wrap gap-4 pt-1">
                <Link
                  href="/app/time-machine"
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#63FF9D] hover:underline"
                >
                  <span>Load wallet history in Time Machine</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  href="/app/replay"
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#AC8AFF] hover:underline"
                >
                  <span>Play today&apos;s Blind Replay challenge</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* Interactive Chapter Tabs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {CHAPTERS.map((ch) => {
                  const active = chapter === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => setChapter(ch.id)}
                      style={{
                        borderColor: ch.color,
                        backgroundColor: active ? ch.color : '#101018',
                        color: active ? '#101018' : ch.color,
                      }}
                      className="rounded-xl border-2 px-2.5 py-2 text-[11px] font-extrabold text-center transition-transform hover:-translate-y-0.5"
                    >
                      {ch.label}
                    </button>
                  );
                })}
              </div>

              {/* Chapter Content */}
              {chapter === 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
                  <div className="rounded-xl bg-[#101018] border-2 border-[#63FF9D] p-4">
                    <div className="text-[11px] font-mono text-[#B4B6C8]">Verified Txs</div>
                    <div className="text-2xl font-mono font-extrabold text-[#63FF9D] mt-1">
                      {data.stats?.transactionCount ?? 0}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#101018] border-2 border-[#75D7FF] p-4">
                    <div className="text-[11px] font-mono text-[#B4B6C8]">Network Fees</div>
                    <div className="text-2xl font-mono font-extrabold text-[#75D7FF] mt-1">
                      {data.stats?.totalFeesSol ?? '0'} SOL
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#101018] border-2 border-[#AC8AFF] p-4">
                    <div className="text-[11px] font-mono text-[#B4B6C8]">Protocols</div>
                    <div className="text-2xl font-mono font-extrabold text-[#AC8AFF] mt-1">
                      {data.stats?.protocolsUsed.length ?? 0}
                    </div>
                  </div>
                </div>
              )}

              {chapter === 1 && (
                <div className="rounded-xl border-2 border-[#75D7FF] bg-[#101018] p-4 space-y-3">
                  <div className="text-xs font-mono font-bold text-[#75D7FF]">
                    PROTOCOLS TOUCHED THIS WEEK
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(data.stats?.protocolsUsed.length ?? 0) > 0 ? (
                      data.stats!.protocolsUsed.map((slug) => (
                        <span
                          key={slug}
                          className="rounded-full border-2 border-[#75D7FF] bg-[#1C1C2A] px-3 py-1 text-xs font-mono font-bold text-[#FAF8F0]"
                        >
                          {slug}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-[#B4B6C8]">Standard SOL transfers only</span>
                    )}
                  </div>
                  <div className="text-xs text-[#B4B6C8]">
                    Total Solana priority &amp; base fees paid:{' '}
                    <span className="font-mono font-bold text-[#63FF9D]">
                      {data.stats?.totalFeesSol} SOL
                    </span>
                  </div>
                </div>
              )}

              {chapter === 2 && (
                <div className="rounded-xl border-2 border-[#FFAA55] bg-[#101018] p-4 space-y-2">
                  <div className="text-xs font-mono font-bold text-[#FFAA55]">
                    ONE DECISION WORTH REVISITING
                  </div>
                  <div className="text-sm font-extrabold text-[#FAF8F0]">
                    {data.notableDecision?.summary ?? 'No notable swap recorded this week.'}
                  </div>
                  <div className="pt-1">
                    <Link
                      href={
                        data.isIllustrative
                          ? '/demo'
                          : `/app/time-machine?wallet=${submittedAddr}${data.notableDecision?.signature ? `&tx=${encodeURIComponent(data.notableDecision.signature)}` : ''}`
                      }
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-[#63FF9D] hover:underline"
                    >
                      <span>
                        {data.isIllustrative
                          ? 'Fork this in Example'
                          : data.notableDecision?.isReplayable
                            ? 'Replay & fork this exact swap in Time Machine'
                            : 'Inspect this transaction in Time Machine'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              )}

              {chapter === 3 && (
                <div className="rounded-xl border-2 border-[#C8FF57] bg-[#101018] p-4 space-y-3">
                  <div className="text-xs font-mono font-bold text-[#C8FF57]">
                    SHAREABLE RECAP CARD
                  </div>
                  <div className="text-sm font-bold text-[#FAF8F0]">
                    {data.sharePreview?.maskedWallet} - {data.sharePreview?.headline}
                  </div>
                  <ShareOnXButton
                    accentColor="#C8FF57"
                    text={`${data.sharePreview?.headline ?? 'My 7-day Solana recap'} - explored on @forkmorrow`}
                  />
                </div>
              )}

              {/* Chapter Stepper */}
              <div className="flex items-center justify-between pt-2 border-t border-[#34354A]">
                <button
                  type="button"
                  onClick={() => setChapter((c) => Math.max(0, c - 1))}
                  disabled={chapter === 0}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#34354A] bg-[#101018] px-3 py-1.5 text-xs font-bold text-[#FAF8F0] disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>
                <span className="text-xs font-mono text-[#B4B6C8]">
                  Chapter {chapter + 1} of {CHAPTERS.length}
                </span>
                <button
                  type="button"
                  onClick={() => setChapter((c) => Math.min(CHAPTERS.length - 1, c + 1))}
                  disabled={chapter === CHAPTERS.length - 1}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#34354A] bg-[#101018] px-3 py-1.5 text-xs font-bold text-[#FAF8F0] disabled:opacity-40"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </TactileCard>
      )}
    </div>
  );
}
