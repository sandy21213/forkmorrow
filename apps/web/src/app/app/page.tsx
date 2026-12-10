'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import { ChunkyButton, TactileCard } from '@/components/MotionPrimitives';
import { createInteractionId, trackAnalyticsEvent } from '@/lib/analytics';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Ghost,
  GitBranch,
  Lock,
  Sparkles,
  Wallet,
} from 'lucide-react';

export default function ConsumerHomePage() {
  const { publicKey, connected } = useWallet();

  const continueQuery = useQuery({
    queryKey: ['home-continue'],
    queryFn: async () => (await fetch('/api/v1/home/continue')).json(),
  });
  const replays = useQuery({
    queryKey: ['replays-home'],
    queryFn: async () => (await fetch('/api/v1/replays')).json(),
  });
  const universes = useQuery({
    queryKey: ['universes-home'],
    queryFn: async () => (await fetch('/api/v1/universes')).json(),
  });

  const cont = continueQuery.data as
    | {
        kind: 'PAUSED_CONFLICT' | 'IN_PROGRESS_FORK' | 'RECENT_BRANCH' | null;
        operationId?: string;
        universeId?: string;
        reminder?: string;
        href?: string;
      }
    | undefined;

  const dailyScenario = replays.data?.dailyScenario ?? replays.data?.scenarios?.[0];
  const isRepeatCatalog = Boolean(replays.data?.isRepeatCatalog);
  const recentUniverses = universes.data?.universes ?? [];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#FAF8F0]">
            Your Universe
          </h1>
          <p className="text-sm text-[#B4B6C8]">
            {connected && publicKey
              ? `Connected to ${publicKey.toBase58().slice(0, 4)}…${publicKey.toBase58().slice(-4)} · Ready to reconstruct & fork.`
              : 'Revisit verified Solana history, fork decisions, and practice without risk.'}
          </p>
        </div>
        <Link
          href={
            connected && publicKey
              ? `/app/time-machine?wallet=${publicKey.toBase58()}`
              : '/app/time-machine'
          }
          onClick={() => trackAnalyticsEvent('personal_wallet_started', createInteractionId(), { surface: 'home' })}
        >
          <ChunkyButton variant="primary">
            <Clock className="w-4 h-4" />
            <span>{connected ? 'Open My Time Machine' : 'Open Time Machine'}</span>
          </ChunkyButton>
        </Link>
      </div>

      {/* Continue Your Timeline Card (prioritizes paused conflict -> active op -> personal branch) */}
      {cont?.kind && cont.href && (
        <TactileCard
          className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            cont.kind === 'PAUSED_CONFLICT' ? 'border-[#FFAA55]' : 'border-[#63FF9D]'
          }`}
        >
          <div className="flex items-start gap-3">
            {cont.kind === 'PAUSED_CONFLICT' ? (
              <AlertTriangle className="w-5 h-5 text-[#FFAA55] shrink-0 mt-0.5" />
            ) : (
              <GitBranch className="w-5 h-5 text-[#63FF9D] shrink-0 mt-0.5" />
            )}
            <div>
              <div
                className={`text-xs font-mono font-extrabold uppercase ${
                  cont.kind === 'PAUSED_CONFLICT' ? 'text-[#FFAA55]' : 'text-[#63FF9D]'
                }`}
              >
                {cont.kind === 'PAUSED_CONFLICT'
                  ? 'Continue your timeline · Decision waiting'
                  : cont.kind === 'IN_PROGRESS_FORK'
                    ? 'Continue your timeline · Preparing fork'
                    : 'Continue your timeline'}
              </div>
              <div className="text-sm font-bold text-[#FAF8F0] mt-0.5">{cont.reminder}</div>
            </div>
          </div>
          <Link
            href={cont.href}
            onClick={() =>
              trackAnalyticsEvent('saved_timeline_resumed', createInteractionId(), { surface: 'home' })
            }
            className="shrink-0"
          >
            <ChunkyButton variant="primary" className="px-4 py-2 text-xs">
              <span>{cont.kind === 'PAUSED_CONFLICT' ? 'Resolve decision' : 'Continue'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </ChunkyButton>
          </Link>
        </TactileCard>
      )}

      {!connected && (
        <TactileCard className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-[#75D7FF]">
          <div className="flex items-start gap-3">
            <Wallet className="w-5 h-5 text-[#75D7FF] shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-[#FAF8F0]">
                Guest mode active · Connect anytime to save across devices
              </div>
              <div className="text-xs text-[#B4B6C8]">
                Explore any public Solana address or try the playable BONK example immediately
                without connecting a wallet.
              </div>
            </div>
          </div>
          <Link
            href="/demo"
            className="text-xs font-extrabold text-[#63FF9D] hover:underline shrink-0"
          >
            Try Playable Example →
          </Link>
        </TactileCard>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <TactileCard className="p-6 space-y-4 border-[#AC8AFF]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold uppercase text-[#AC8AFF]">
              <Sparkles className="w-3.5 h-3.5" />
              Daily Blind Replay
            </span>
            <div className="flex items-center gap-2">
              {isRepeatCatalog && (
                <span className="rounded-md border border-[#34354A] bg-[#101018] px-2 py-0.5 text-[10px] font-mono text-[#FFAA55]">
                  Catalog rotation
                </span>
              )}
              <span className="text-xs text-[#B4B6C8]">
                {dailyScenario?.difficulty ?? 'INTERMEDIATE'}
              </span>
            </div>
          </div>
          <h2 className="text-lg font-extrabold text-[#FAF8F0]">
            {dailyScenario?.title ?? 'Loading today’s Solana scenario…'}
          </h2>
          <p className="text-xs text-[#B4B6C8]">
            Future outcomes stay hidden until you commit to a decision. Same challenge all day.
          </p>
          <Link
            href={dailyScenario ? `/app/replay/${dailyScenario.slug}` : '/app/replay'}
            className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#63FF9D] hover:underline"
          >
            <span>Play Daily Replay</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </TactileCard>

        <TactileCard className="p-6 space-y-4 border-[#63FF9D]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold uppercase text-[#63FF9D]">
              <GitBranch className="w-3.5 h-3.5" />
              Recent Timelines
            </span>
            <Link href="/app/multiverse" className="text-xs text-[#B4B6C8] hover:text-[#FAF8F0]">
              View all
            </Link>
          </div>
          {recentUniverses.length === 0 ? (
            <p className="text-sm text-[#B4B6C8]">
              No universes yet. Start with the Playable Example or reconstruct a wallet in Time
              Machine.
            </p>
          ) : (
            <ul className="space-y-2">
              {recentUniverses.slice(0, 3).map((u: { id: string; name: string; branches: unknown[] }) => (
                <li key={u.id}>
                  <Link
                    href={`/app/universe/${u.id}`}
                    className="flex items-center justify-between rounded-xl border border-[#34354A] bg-[#101018] px-3.5 py-2.5 text-sm hover:border-[#63FF9D] transition-colors"
                  >
                    <span className="truncate font-bold text-[#FAF8F0]">{u.name}</span>
                    <span className="text-xs font-mono text-[#B4B6C8]">
                      {u.branches.length} branch(es)
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </TactileCard>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Link
          href="/app/ghost-wallet"
          className="rounded-2xl border-2 border-[#34354A] bg-[#1C1C2A] p-5 hover:border-[#63FF9D] transition-colors"
        >
          <Ghost className="w-5 h-5 text-[#63FF9D] mb-2" />
          <div className="font-bold text-sm text-[#FAF8F0]">Ghost Wallets</div>
          <div className="text-xs text-[#B4B6C8] mt-1">
            Virtual companion timelines incapable of moving real funds.
          </div>
        </Link>
        <Link
          href="/app/capsules"
          className="rounded-2xl border-2 border-[#34354A] bg-[#1C1C2A] p-5 hover:border-[#AC8AFF] transition-colors"
        >
          <Lock className="w-5 h-5 text-[#AC8AFF] mb-2" />
          <div className="font-bold text-sm text-[#FAF8F0]">Future Capsules</div>
          <div className="text-xs text-[#B4B6C8] mt-1">
            Private salted decision commitments with 7/30/90-day reveals.
          </div>
        </Link>
        <Link
          href="/app/weekly-story"
          className="rounded-2xl border-2 border-[#34354A] bg-[#1C1C2A] p-5 hover:border-[#C8FF57] transition-colors"
        >
          <Sparkles className="w-5 h-5 text-[#C8FF57] mb-2" />
          <div className="font-bold text-sm text-[#FAF8F0]">Weekly Wallet Story</div>
          <div className="text-xs text-[#B4B6C8] mt-1">
            Verified activity recap &amp; privacy-preserving share cards.
          </div>
        </Link>
      </div>
    </div>
  );
}
