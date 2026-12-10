'use client';

import React, { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { ChunkyButton, TactileCard } from '@/components/MotionPrimitives';
import { ShareOnXButton } from '@/components/ShareOnXButton';
import { ChevronDown, ChevronUp, Eye, Lock, ShieldCheck, Unlock } from 'lucide-react';

const TOKEN_TAGS: Array<{ symbol: string; mint: string; color: string }> = [
  { symbol: 'SOL', mint: 'So11111111111111111111111111111111111111112', color: '#63FF9D' },
  { symbol: 'USDC', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', color: '#75D7FF' },
  { symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', color: '#FFAA55' },
  { symbol: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', color: '#AC8AFF' },
];

const CAPSULE_TEMPLATES = [
  {
    label: 'Hold SOL Thesis',
    title: 'Hold SOL through volatility',
    action: 'Keep 70% SOL, 30% USDC for 30 days',
    reasoning: 'Avoid chasing mid-week meme spikes and wait for confirmed liquidity.',
    days: 30,
  },
  {
    label: 'No-FOMO Rule',
    title: '7-Day No-Impulse-Swap Pact',
    action: 'Zero market buys after 20% green candles',
    reasoning: 'My past forks show impulse entries underperformed simple holding.',
    days: 7,
  },
  {
    label: '90-Day Conviction',
    title: 'Quarterly SOL Ecosystem Check',
    action: 'Rebalance only once at 90 days',
    reasoning: 'Reduce swap fees and test patience against my Ghost Wallet.',
    days: 90,
  },
];

export default function CapsulesPage() {
  const [title, setTitle] = useState('SOL / JUP 30-Day Allocation Thesis');
  const [action, setAction] = useState('Hold 60% SOL, 40% USDC through macro volatility');
  const [reasoning, setReasoning] = useState('Preserve dry powder until DEX liquidity deepens.');
  const [selectedMints, setSelectedMints] = useState<string[]>([TOKEN_TAGS[0]!.mint]);
  const [revealDays, setRevealDays] = useState(30);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [showExample, setShowExample] = useState(false);
  const [expandedHashes, setExpandedHashes] = useState<Record<string, boolean>>({});

  const { data, refetch } = useQuery({
    queryKey: ['capsules'],
    queryFn: async () => (await fetch('/api/v1/capsules')).json(),
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/v1/capsules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          selectedAssets: selectedMints.length > 0 ? selectedMints : [TOKEN_TAGS[0]!.mint],
          hypotheticalAction: action,
          reasoning,
          revealDays,
        }),
      });
      if (!res.ok) throw new Error('Failed to create capsule');
      return res.json();
    },
    onSuccess: () => refetch(),
  });

  const revealMutation = useMutation({
    mutationFn: async (capsuleId: string) => {
      setRevealError(null);
      const res = await fetch(`/api/v1/capsules/${capsuleId}/reveal`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Still locked until reveal date');
      return json;
    },
    onSuccess: () => refetch(),
    onError: (err) => setRevealError(err instanceof Error ? err.message : 'Reveal failed'),
  });

  const toggleMint = (mint: string) => {
    setSelectedMints((prev) =>
      prev.includes(mint) ? (prev.length > 1 ? prev.filter((m) => m !== mint) : prev) : [...prev, mint]
    );
  };

  const capsules = (data?.capsules ?? []) as Array<{
    id: string;
    title: string;
    revealAt: string;
    createdAt?: string;
    isRevealed: boolean;
    canReveal: boolean;
    commitmentHash: string;
    commitmentStatus: string;
    hypotheticalAction?: string;
    reasoning?: string;
  }>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#FAF8F0]">
            Future Capsules
          </h1>
          <p className="text-sm text-[#B4B6C8]">
            Create private salted decision capsules. Theses stay sealed on the server until their
            reveal date.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowExample((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[#FFAA55] bg-[#1C1C2A] px-3.5 py-2 text-xs font-extrabold text-[#FFAA55] hover:bg-[#101018] shrink-0"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{showExample ? 'Hide Revealed Example' : 'Preview Revealed Example'}</span>
        </button>
      </div>

      {/* How Future Capsules Work */}
      <div className="grid gap-3 md:grid-cols-3">
        {[
          {
            step: '1. Write Your Thesis',
            desc: 'Record what you think will happen before the market moves.',
            color: '#AC8AFF',
          },
          {
            step: '2. Salted Server Seal',
            desc: 'Your reasoning is hashed with a server salt and hidden until the unlock date.',
            color: '#75D7FF',
          },
          {
            step: '3. Reveal & Reflect',
            desc: 'Unlock your capsule on the target date and compare your thesis to reality.',
            color: '#63FF9D',
          },
        ].map((item) => (
          <div
            key={item.step}
            style={{ borderColor: item.color }}
            className="rounded-2xl border-2 bg-[#1C1C2A] p-4 space-y-1"
          >
            <div style={{ color: item.color }} className="text-xs font-mono font-extrabold">
              {item.step}
            </div>
            <p className="text-xs text-[#B4B6C8]">{item.desc}</p>
          </div>
        ))}
      </div>

      {showExample && (
        <TactileCard className="p-5 border-[#63FF9D] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-extrabold text-[#63FF9D]">
              <Unlock className="w-4 h-4" />
              EXAMPLE REVEALED CAPSULE (ILLUSTRATIVE)
            </span>
            <span className="rounded-full bg-[#63FF9D] px-2.5 py-0.5 text-[10px] font-extrabold text-[#101018]">
              UNLOCKED
            </span>
          </div>
          <div className="text-sm font-extrabold text-[#FAF8F0]">
            &ldquo;Don&apos;t chase BONK after a 3x candle&rdquo;
          </div>
          <div className="text-xs text-[#B4B6C8]">
            Decision: <span className="text-[#FAF8F0] font-semibold">Hold 15 SOL in reserve</span>
          </div>
          <div className="text-xs text-[#B4B6C8]">
            Sealed Reasoning:{' '}
            <span className="text-[#FAF8F0]">
              &ldquo;Last time I bought a vertical green candle I lost 10 SOL. Waiting 7 days keeps
              me disciplined.&rdquo;
            </span>
          </div>
        </TactileCard>
      )}

      {/* Create Form with Templates & Asset Tags */}
      <TactileCard className="p-5 space-y-4 border-[#AC8AFF]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-mono font-bold uppercase text-[#B4B6C8]">
            Templates:
          </span>
          {CAPSULE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => {
                setTitle(tpl.title);
                setAction(tpl.action);
                setReasoning(tpl.reasoning);
                setRevealDays(tpl.days);
              }}
              className="rounded-full border border-[#AC8AFF] bg-[#101018] px-3 py-1 text-xs font-bold text-[#AC8AFF] hover:bg-[#AC8AFF] hover:text-[#101018] transition-colors"
            >
              {tpl.label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label className="block text-xs font-bold text-[#B4B6C8] mb-1.5">Capsule Title</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border-2 border-[#34354A] bg-[#101018] px-3 py-2.5 text-sm text-[#FAF8F0]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#B4B6C8] mb-1.5">
              Hypothetical Decision
            </label>
            <input
              value={action}
              onChange={(e) => setAction(e.target.value)}
              className="w-full rounded-xl border-2 border-[#34354A] bg-[#101018] px-3 py-2.5 text-sm text-[#FAF8F0]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#B4B6C8] mb-1.5">Reveal Period</label>
            <select
              value={revealDays}
              onChange={(e) => setRevealDays(Number(e.target.value))}
              className="w-full rounded-xl border-2 border-[#34354A] bg-[#101018] px-3 py-2.5 text-sm text-[#FAF8F0]"
            >
              <option value={7}>7 Days</option>
              <option value={30}>30 Days</option>
              <option value={90}>90 Days</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-mono font-bold uppercase text-[#B4B6C8]">
            Focus Tokens:
          </span>
          {TOKEN_TAGS.map((tag) => {
            const active = selectedMints.includes(tag.mint);
            return (
              <button
                key={tag.symbol}
                type="button"
                onClick={() => toggleMint(tag.mint)}
                style={{
                  borderColor: tag.color,
                  backgroundColor: active ? tag.color : '#101018',
                  color: active ? '#101018' : tag.color,
                }}
                className="rounded-lg border-2 px-2.5 py-1 text-xs font-extrabold transition-transform hover:-translate-y-0.5"
              >
                {tag.symbol}
              </button>
            );
          })}
        </div>

        <div>
          <label className="block text-xs font-bold text-[#B4B6C8] mb-1.5">
            Private Reasoning (Salted &amp; sealed until reveal date)
          </label>
          <textarea
            value={reasoning}
            onChange={(e) => setReasoning(e.target.value)}
            rows={2}
            className="w-full rounded-xl border-2 border-[#34354A] bg-[#101018] p-3 text-sm text-[#FAF8F0]"
          />
        </div>

        <ChunkyButton
          variant="aurora"
          onClick={() => createMutation.mutate()}
          disabled={createMutation.isPending}
        >
          <Lock className="w-4 h-4" />
          <span>{createMutation.isPending ? 'Sealing Capsule…' : 'Seal Private Capsule'}</span>
        </ChunkyButton>
      </TactileCard>

      {revealError && (
        <div className="rounded-xl border-2 border-[#FFAA55] bg-[#1C1C2A] p-3.5 text-xs font-bold text-[#FFAA55]">
          {revealError}
        </div>
      )}

      <div className="space-y-3">
        {capsules.map((c) => {
          const nowMs = Date.now();
          const revealMs = new Date(c.revealAt).getTime();
          const createdMs = c.createdAt ? new Date(c.createdAt).getTime() : nowMs - 86400000;
          const totalSpan = Math.max(1, revealMs - createdMs);
          const elapsedPct = c.isRevealed
            ? 100
            : Math.min(100, Math.max(5, Math.round(((nowMs - createdMs) / totalSpan) * 100)));
          const daysLeft = Math.max(0, Math.ceil((revealMs - nowMs) / 86400000));
          const isHashOpen = Boolean(expandedHashes[c.id]);

          return (
            <TactileCard
              key={c.id}
              style={{ borderColor: c.isRevealed ? '#63FF9D' : '#AC8AFF' }}
              className="p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 font-extrabold text-sm text-[#FAF8F0]">
                  {c.isRevealed ? (
                    <Unlock className="w-4 h-4 text-[#63FF9D]" />
                  ) : (
                    <Lock className="w-4 h-4 text-[#AC8AFF]" />
                  )}
                  {c.title}
                </span>
                <span className="text-xs font-mono font-bold text-[#B4B6C8]">
                  {c.isRevealed
                    ? 'Revealed'
                    : `${daysLeft}d left · Unlocks ${new Date(c.revealAt).toLocaleDateString()}`}
                </span>
              </div>

              {/* Flat Lock Progress Bar */}
              <div className="w-full h-2 rounded-full bg-[#101018] border border-[#34354A] overflow-hidden">
                <div
                  style={{
                    width: `${elapsedPct}%`,
                    backgroundColor: c.isRevealed ? '#63FF9D' : '#AC8AFF',
                  }}
                  className="h-full"
                />
              </div>

              {c.isRevealed ? (
                <div className="text-xs text-[#FAF8F0] space-y-1 rounded-xl border border-[#63FF9D]/40 bg-[#101018] p-3">
                  <div>
                    <span className="text-[#63FF9D] font-bold">Decision:</span>{' '}
                    {c.hypotheticalAction}
                  </div>
                  <div className="text-[#B4B6C8]">
                    <span className="font-bold text-[#FAF8F0]">Reasoning:</span> {c.reasoning}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#B4B6C8]">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#75D7FF]" />
                    Salted server seal active (reasoning hidden until unlock).
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHashes((prev) => ({ ...prev, [c.id]: !isHashOpen }))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#34354A] bg-[#101018] px-2.5 py-1.5 text-xs font-bold text-[#75D7FF]"
                    >
                      <span>{isHashOpen ? 'Hide Seal' : 'Inspect Seal'}</span>
                      {isHashOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      onClick={() => revealMutation.mutate(c.id)}
                      className="rounded-lg border-2 border-[#AC8AFF] bg-[#101018] px-3 py-1.5 text-xs font-extrabold text-[#AC8AFF] hover:bg-[#AC8AFF] hover:text-[#101018] transition-colors"
                    >
                      {c.canReveal ? 'Reveal Capsule' : 'Check Reveal Lock'}
                    </button>
                    <ShareOnXButton
                      compact
                      accentColor="#75D7FF"
                      text={`I just sealed a private Solana thesis ("${c.title}") on @forkmorrow - unlocking on ${new Date(c.revealAt).toLocaleDateString()}.`}
                    />
                  </div>
                </div>
              )}

              {isHashOpen && (
                <div className="rounded-xl border border-[#34354A] bg-[#101018] p-3 text-[11px] font-mono text-[#B4B6C8] break-all">
                  <div>Commitment Hash: {c.commitmentHash}</div>
                  <div>Status: {c.commitmentStatus}</div>
                </div>
              )}
            </TactileCard>
          );
        })}
      </div>
    </div>
  );
}
