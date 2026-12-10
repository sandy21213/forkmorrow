'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery, useMutation } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ChunkyButton, TactileCard, SPRING_SMOOTH } from '@/components/MotionPrimitives';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';
import { Sparkles, Share2, CheckCircle2, TrendingDown, TrendingUp, Award, Users } from 'lucide-react';

function ReplayDetailInner() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const challengeCode = searchParams.get('challenge') ?? undefined;

  const [selectedAction, setSelectedAction] = useState<string>('');
  const [reasoning, setReasoning] = useState('');
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [persistedAttempt, setPersistedAttempt] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(`forkmorrow.replay.${id}`);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          selectedAction?: string;
          reasoning?: string;
          data?: Record<string, unknown>;
        };
        if (parsed.selectedAction) setSelectedAction(parsed.selectedAction);
        if (parsed.reasoning) setReasoning(parsed.reasoning);
        if (parsed.data) setPersistedAttempt(parsed.data);
      }
    } catch {
      // ignore storage errors
    }
  }, [id]);

  const { data, isLoading } = useQuery({
    queryKey: ['replay', id],
    queryFn: async () => (await fetch(`/api/v1/replays/${id}`)).json(),
  });

  const challengeQuery = useQuery({
    queryKey: ['challenge', challengeCode],
    enabled: Boolean(challengeCode),
    queryFn: async () => (await fetch(`/api/v1/challenges/${challengeCode}`)).json(),
  });

  const attemptMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/v1/replays/${id}/attempt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionId: selectedAction, reasoning, challengeCode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to submit replay attempt');
      return json;
    },
    onSuccess: (res) => {
      setPersistedAttempt(res);
      try {
        window.sessionStorage.setItem(
          `forkmorrow.replay.${id}`,
          JSON.stringify({ selectedAction, reasoning, data: res })
        );
      } catch {
        // ignore storage errors
      }
      if (challengeCode) challengeQuery.refetch();
    },
  });

  const challengeMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/v1/replays/${id}/challenge`, { method: 'POST' });
      return res.json();
    },
    onSuccess: (res) => {
      if (res.shareUrl) setShareUrl(res.shareUrl);
    },
  });

  const scenario = data?.scenario;
  if (isLoading) return <div className="text-sm text-slateMuted">Loading Blind Replay…</div>;
  if (!scenario) return <div className="text-sm text-red-400">Scenario not found.</div>;

  const ctx = (scenario.cutoffContextJson ?? {}) as Record<string, unknown>;
  const actions = (scenario.availableActions ?? []) as Array<{
    id: string;
    label: string;
    riskNote: string;
  }>;

  const contextTiles = [
    ctx.targetSymbol ? { label: 'Featured Token', value: String(ctx.targetSymbol) } : null,
    ctx.spotPriceUsdAtCutoff
      ? { label: 'Price at Decision Time', value: `$${ctx.spotPriceUsdAtCutoff}` }
      : null,
    ctx.walletBalanceSol ? { label: 'Wallet SOL', value: `${ctx.walletBalanceSol} SOL` } : null,
    ctx.walletBalanceUsdc
      ? { label: 'Available USDC', value: `$${Number(ctx.walletBalanceUsdc).toLocaleString()}` }
      : null,
    ctx.walletBalanceJup
      ? { label: 'Available JUP', value: `${Number(ctx.walletBalanceJup).toLocaleString()} JUP` }
      : null,
    ctx.poolLiquidityUsdAtCutoff
      ? {
          label: 'Pool Liquidity',
          value: `$${(Number(ctx.poolLiquidityUsdAtCutoff) / 1_000_000).toFixed(1)}M`,
        }
      : null,
    ctx.recent7dVolatilityPct
      ? { label: '7-Day Volatility', value: `${ctx.recent7dVolatilityPct}%` }
      : null,
    ctx.estimatedSlippageBps
      ? { label: 'Est. Swap Slippage', value: `${(Number(ctx.estimatedSlippageBps) / 100).toFixed(2)}%` }
      : null,
  ].filter(Boolean) as Array<{ label: string; value: string }>;

  const revealedData = (attemptMutation.data ?? persistedAttempt) as
    | {
        revealedOutcome?: Record<string, unknown>;
        explanationMd?: string;
        attempt?: { educationalScore?: number };
        rubric?: { score: number; strengths: string[]; tradeoffs: string[]; learningPoint: string };
      }
    | null;
  const outcome = (revealedData?.revealedOutcome ?? {}) as Record<string, unknown>;
  const rubric = revealedData?.rubric;
  const challengeData = challengeQuery.data?.challenge as
    | {
        title: string;
        participantCount: number;
        participants: Array<{
          label: string;
          chosenAction: { label?: string; actionId?: string };
          educationalScore: number;
        }>;
      }
    | undefined;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-fm-divider pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-fm-muted mb-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#8C80FF]" />
            <span>
              Prediction slip · {new Date(scenario.decisionTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-normal tracking-tight text-fm-ink">
            {scenario.title}
          </h1>
        </div>
        <ChunkyButton
          variant="secondary"
          onClick={() => challengeMutation.mutate()}
          className="px-3.5 py-2 text-xs"
        >
          <Share2 className="w-3.5 h-3.5" />
          <span>Challenge Friend</span>
        </ChunkyButton>
      </div>

      {challengeCode && (
        <div className="rounded-xl border border-aurora/30 bg-aurora/10 p-3.5 text-xs text-porcelain flex items-center gap-2">
          <Users className="w-4 h-4 text-aurora shrink-0" />
          <span>
            You&apos;re participating in a Friend Challenge. Wallet addresses and balances stay
            hidden.
          </span>
        </div>
      )}

      {shareUrl && (
        <div className="rounded-xl border border-mint/30 bg-mint/10 p-3.5 text-xs text-mint">
          Privacy-preserving challenge link created:{' '}
          <span className="font-mono font-semibold break-all">{shareUrl}</span>
        </div>
      )}

      {/* Prediction Slip Context */}
      <section className="rounded-2xl border border-fm-divider bg-fm-panel p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-fm-divider pb-2.5">
          <span className="text-xs font-semibold text-fm-muted">
            Known at cutoff
          </span>
          <span className="text-xs font-mono font-semibold text-fm-ink">Outcomes concealed</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 tabular-nums">
          {contextTiles.map((tile) => (
            <div key={tile.label} className="rounded-xl border border-fm-divider bg-fm-elevated p-3">
              <div className="text-[11px] text-fm-muted">{tile.label}</div>
              <div className="mt-1 text-base font-mono font-semibold tabular-nums text-fm-ink">
                {tile.value}
              </div>
            </div>
          ))}
        </div>
        <CoinGeckoAttribution variant="inline" />
      </section>

      {!revealedData ? (
        <div className="space-y-4">
          <div className="text-sm font-semibold">Step 1: Commit Your Decision</div>
          <div className="space-y-2.5">
            {actions.map((a) => (
              <motion.label
                key={a.id}
                whileHover={{ x: 2 }}
                className={`flex items-center justify-between rounded-2xl border p-4 cursor-pointer transition-colors ${
                  selectedAction === a.id
                    ? 'border-mint bg-mint/10'
                    : 'border-white/10 bg-graphite hover:border-white/25'
                }`}
              >
                <div className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="action"
                    checked={selectedAction === a.id}
                    onChange={() => setSelectedAction(a.id)}
                    className="accent-mint"
                  />
                  <span className="text-sm font-medium">{a.label}</span>
                </div>
                <span className="text-xs text-slateMuted">{a.riskNote}</span>
              </motion.label>
            ))}
          </div>

          <div>
            <label className="block text-xs text-slateMuted mb-1.5">
              Your reasoning before seeing the outcome (optional)
            </label>
            <textarea
              value={reasoning}
              onChange={(e) => setReasoning(e.target.value)}
              rows={3}
              placeholder="E.g. 42% volatility is high for a 100% entry; sizing 25% manages drawdown…"
              className="w-full rounded-xl border border-white/15 bg-graphite p-3.5 text-sm text-porcelain focus:border-mint focus:outline-none"
            />
          </div>

          <ChunkyButton
            disabled={!selectedAction || attemptMutation.isPending}
            onClick={() => attemptMutation.mutate()}
          >
            {attemptMutation.isPending ? 'Revealing History…' : 'Commit Decision & Reveal Outcome'}
          </ChunkyButton>
        </div>
      ) : (
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={SPRING_SMOOTH}
          className="rounded-2xl border border-mint/40 bg-graphite p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-base font-bold text-mint">
              <CheckCircle2 className="w-5 h-5" />
              Step 2: What Actually Happened Next
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-aurora/15 border border-aurora/30 px-3 py-1 text-xs font-semibold text-aurora">
              <Award className="w-3.5 h-3.5" />
              Decision Review: {rubric?.score ?? revealedData?.attempt?.educationalScore ?? '-'} / 100
            </span>
          </div>

          <p className="text-sm text-porcelain leading-relaxed">
            {revealedData?.explanationMd}
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 tabular-nums">
            {Boolean(outcome.price7dLaterUsd || outcome.price14dLaterUsd) && (
              <div className="rounded-xl border border-white/10 bg-obsidian/70 p-3">
                <div className="text-[11px] text-slateMuted">Price Later</div>
                <div className="mt-1 text-base font-mono font-semibold text-porcelain">
                  ${String(outcome.price7dLaterUsd ?? outcome.price14dLaterUsd)}
                </div>
              </div>
            )}
            {outcome.maxDrawdown7dPct !== undefined && (
              <div className="rounded-xl border border-white/10 bg-obsidian/70 p-3">
                <div className="text-[11px] text-slateMuted inline-flex items-center gap-1">
                  <TrendingDown className="w-3 h-3 text-amber-300" />
                  Max Drawdown
                </div>
                <div className="mt-1 text-base font-mono font-semibold text-amber-300">
                  {String(outcome.maxDrawdown7dPct)}%
                </div>
              </div>
            )}
            {outcome.maxUpside7dPct !== undefined && (
              <div className="rounded-xl border border-white/10 bg-obsidian/70 p-3">
                <div className="text-[11px] text-slateMuted inline-flex items-center gap-1">
                  <TrendingUp className="w-3 h-3 text-mint" />
                  Peak Upside
                </div>
                <div className="mt-1 text-base font-mono font-semibold text-mint">
                  +{String(outcome.maxUpside7dPct)}%
                </div>
              </div>
            )}
          </div>

          {rubric && (
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-xl border border-mint/25 bg-mint/5 p-3.5 space-y-1">
                <div className="font-semibold text-mint">Strengths</div>
                {rubric.strengths.map((s, i) => (
                  <div key={i} className="text-porcelain">• {s}</div>
                ))}
              </div>
              <div className="rounded-xl border border-white/10 bg-obsidian/60 p-3.5 space-y-1">
                <div className="font-semibold text-slateMuted">Tradeoffs &amp; Costs</div>
                {rubric.tradeoffs.map((t, i) => (
                  <div key={i} className="text-slateMuted">• {t}</div>
                ))}
              </div>
            </div>
          )}

          {challengeData && challengeData.participants.length > 0 && (
            <div className="rounded-xl border border-aurora/30 bg-obsidian/60 p-4 space-y-2">
              <div className="text-xs font-semibold text-aurora">
                Anonymized Challenge Comparison ({challengeData.participantCount} participant(s))
              </div>
              <div className="space-y-1.5 text-xs">
                {challengeData.participants.map((p, i) => (
                  <div key={i} className="flex items-center justify-between text-slateMuted">
                    <span>{p.label}: {p.chosenAction.label ?? p.chosenAction.actionId}</span>
                    <span className="font-mono text-porcelain">{p.educationalScore}/100</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#2B3340]">
            <ChunkyButton
              variant="ghost"
              onClick={() => {
                setPersistedAttempt(null);
                attemptMutation.reset();
                try {
                  window.sessionStorage.removeItem(`forkmorrow.replay.${id}`);
                } catch {
                  // ignore
                }
              }}
              className="text-xs"
            >
              Try another decision
            </ChunkyButton>
            <Link href="/app/time-machine">
              <ChunkyButton variant="primary" className="text-xs">
                Explore in Time Machine
              </ChunkyButton>
            </Link>
            <Link
              href="/app/replay"
              className="text-xs font-mono text-[#89919E] hover:text-[#EDEDE4]"
            >
              All Blind Replays →
            </Link>
          </div>
        </motion.div>
      )}
    </div>
  );
}

export default function ReplayDetailPage() {
  return (
    <Suspense fallback={<div className="text-sm text-slateMuted">Loading Blind Replay…</div>}>
      <ReplayDetailInner />
    </Suspense>
  );
}
