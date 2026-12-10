'use client';

import React, { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import { ChunkyButton, TactileCard } from '@/components/MotionPrimitives';
import { ShareOnXButton, buildForkXPost } from '@/components/ShareOnXButton';
import {
  ChevronDown,
  ChevronUp,
  Ghost,
  PauseCircle,
  Play,
  PlayCircle,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const DEMO_WALLET = 'DemoForK11111111111111111111111111111111111';

type GhostPolicy = 'HOLD_SNAPSHOT' | 'CUSTOM_RULES' | 'MIRROR_SUPPORTED';

interface VirtualLogItem {
  step: number;
  label: string;
  realOutcome: string;
  ghostOutcome: string;
}

interface GhostSimulation {
  dataSource: string;
  policy: string;
  tradesAnalyzed: number;
  tradesSkipped: number;
  tradesScaled: number;
  realEndingSol: string;
  ghostEndingSol: string;
  solDelta: string;
  feesSavedSol: string;
  virtualLog: VirtualLogItem[];
  simulatedAt: string;
}

interface GhostWalletItem {
  id: string;
  name: string;
  policy: GhostPolicy;
  status: string;
  sourceWallet: { address: string };
  rulesJson?: { lastSimulation?: GhostSimulation } | null;
}

const PRESETS: Array<{
  id: GhostPolicy;
  title: string;
  subtitle: string;
  defaultName: string;
  color: string;
}> = [
  {
    id: 'HOLD_SNAPSHOT',
    title: 'Diamond Hands Hold',
    subtitle: 'Skip every swap and keep 100% of your starting SOL.',
    defaultName: 'Diamond Hands Hold Companion',
    color: '#63FF9D',
  },
  {
    id: 'CUSTOM_RULES',
    title: 'Half-Size Disciplined',
    subtitle: 'Cut every swap to 50% size and keep half your SOL dry powder.',
    defaultName: 'Half-Size Disciplined Companion',
    color: '#AC8AFF',
  },
  {
    id: 'MIRROR_SUPPORTED',
    title: 'Calm Mirror',
    subtitle: 'Mirror supported swaps cleanly in a zero-risk sandbox.',
    defaultName: 'Calm Mirror Companion',
    color: '#75D7FF',
  },
];

export default function GhostWalletPage() {
  const { publicKey, connected } = useWallet();
  const connectedAddr = publicKey?.toBase58() ?? '';

  const [name, setName] = useState('Diamond Hands Hold Companion');
  const [address, setAddress] = useState(connectedAddr || DEMO_WALLET);
  const [policy, setPolicy] = useState<GhostPolicy>('HOLD_SNAPSHOT');
  const [startingSol, setStartingSol] = useState('15');
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});
  const [simulatingId, setSimulatingId] = useState<string | null>(null);

  const { data, refetch } = useQuery({
    queryKey: ['ghost-wallets'],
    queryFn: async () => (await fetch('/api/v1/ghost-wallets')).json(),
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const solNum = Math.max(0.01, Number(startingSol) || 15);
      const lamports = BigInt(Math.round(solNum * 1e9)).toString();
      const res = await fetch('/api/v1/ghost-wallets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          sourceWalletAddress: address.trim(),
          policy,
          initialBalances: { [SOL_MINT]: lamports },
        }),
      });
      if (!res.ok) throw new Error('Failed to create Ghost Wallet');
      return res.json();
    },
    onSuccess: async (created) => {
      await refetch();
      if (created?.ghostWallet?.id) {
        await simulateMutation.mutateAsync(created.ghostWallet.id);
      }
    },
  });

  const simulateMutation = useMutation({
    mutationFn: async (id: string) => {
      setSimulatingId(id);
      const res = await fetch(`/api/v1/ghost-wallets/${id}/simulate`, { method: 'POST' });
      if (!res.ok) throw new Error('Failed to simulate Ghost Wallet');
      return res.json();
    },
    onSettled: () => setSimulatingId(null),
    onSuccess: () => refetch(),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, nextStatus }: { id: string; nextStatus: 'ACTIVE' | 'PAUSED' }) => {
      const res = await fetch(`/api/v1/ghost-wallets/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error('Failed to update Ghost Wallet');
      return res.json();
    },
    onSuccess: () => refetch(),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/v1/ghost-wallets/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete Ghost Wallet');
      return res.json();
    },
    onSuccess: () => refetch(),
  });

  const ghosts = (data?.ghostWallets ?? []) as GhostWalletItem[];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#FAF8F0]">
            Ghost Wallets
          </h1>
          <p className="text-sm text-[#B4B6C8]">
            Virtual companion timelines incapable of moving real funds. Test calmer rulebooks
            against your real Solana history.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#63FF9D] bg-[#1C1C2A] px-3 py-1 text-xs font-extrabold text-[#63FF9D] shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" />
          Read-only · Zero Custody
        </span>
      </div>

      {/* How Ghost Wallets Work */}
      <div className="grid gap-3 md:grid-cols-3">
        {[
          {
            step: '1. Pick a Rulebook',
            desc: 'Choose Hold, Half-Size, or Mirror to define how your ghost reacts to swaps.',
            color: '#63FF9D',
          },
          {
            step: '2. Run Virtual Check',
            desc: 'Replay your wallet history through the ghost rulebook in one click.',
            color: '#75D7FF',
          },
          {
            step: '3. Compare & Share',
            desc: 'See exact SOL saved, fees avoided, and share the alternate outcome on X.',
            color: '#AC8AFF',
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

      {/* Preset Rulebook Cards */}
      <div className="space-y-3">
        <div className="text-xs font-mono font-bold uppercase text-[#B4B6C8]">
          Choose a Strategy Preset
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {PRESETS.map((preset) => {
            const active = policy === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setPolicy(preset.id);
                  setName(preset.defaultName);
                }}
                style={{
                  borderColor: active ? preset.color : '#34354A',
                  boxShadow: active ? `4px 4px 0 0 ${preset.color}` : 'none',
                }}
                className="text-left rounded-2xl border-2 bg-[#1C1C2A] p-4 transition-transform hover:-translate-y-0.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: preset.color }} className="text-sm font-extrabold">
                    {preset.title}
                  </span>
                  {active && (
                    <span
                      style={{ backgroundColor: preset.color }}
                      className="rounded-full px-2 py-0.5 text-[10px] font-extrabold text-[#101018]"
                    >
                      SELECTED
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#B4B6C8]">{preset.subtitle}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Create Form */}
      <TactileCard className="p-5 space-y-4 border-[#75D7FF]">
        <div className="grid gap-4 md:grid-cols-4 items-end">
          <div>
            <label className="block text-xs font-bold text-[#B4B6C8] mb-1.5">
              Companion Name
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border-2 border-[#34354A] bg-[#101018] px-3 py-2.5 text-sm text-[#FAF8F0]"
            />
          </div>
          <div className="md:col-span-2">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-[#B4B6C8]">Source Wallet Address</label>
              <div className="flex gap-2">
                {connected && connectedAddr && (
                  <button
                    type="button"
                    onClick={() => setAddress(connectedAddr)}
                    className="text-[11px] font-bold text-[#63FF9D] hover:underline"
                  >
                    Use my wallet
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAddress(DEMO_WALLET)}
                  className="text-[11px] font-bold text-[#75D7FF] hover:underline"
                >
                  Use demo wallet
                </button>
              </div>
            </div>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-xl border-2 border-[#34354A] bg-[#101018] px-3 py-2.5 text-xs font-mono text-[#FAF8F0]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#B4B6C8] mb-1.5">
              Starting SOL
            </label>
            <input
              type="number"
              min="0.1"
              step="0.5"
              value={startingSol}
              onChange={(e) => setStartingSol(e.target.value)}
              className="w-full rounded-xl border-2 border-[#34354A] bg-[#101018] px-3 py-2.5 text-sm font-mono text-[#FAF8F0]"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#B4B6C8]">
            Creates a virtual companion and immediately runs a simulation against loaded history.
          </span>
          <ChunkyButton
            variant="primary"
            onClick={() => createMutation.mutate()}
            disabled={createMutation.isPending || !address.trim()}
          >
            <Sparkles className="w-4 h-4" />
            <span>
              {createMutation.isPending ? 'Creating & Simulating…' : 'Create & Run Ghost Wallet'}
            </span>
          </ChunkyButton>
        </div>
      </TactileCard>

      {/* Ghost Wallet Cards */}
      {ghosts.length === 0 ? (
        <TactileCard className="p-8 text-center space-y-2 border-dashed">
          <Ghost className="w-8 h-8 text-[#75D7FF] mx-auto" />
          <div className="text-sm font-bold text-[#FAF8F0]">No Ghost Wallets yet</div>
          <p className="text-xs text-[#B4B6C8] max-w-md mx-auto">
            Pick a preset above and click &ldquo;Create &amp; Run Ghost Wallet&rdquo; to see how a
            calmer rulebook compares to real Solana swaps.
          </p>
        </TactileCard>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {ghosts.map((g) => {
            const sim = g.rulesJson?.lastSimulation;
            const isExpanded = Boolean(expandedLogs[g.id]);
            const presetMeta = PRESETS.find((p) => p.id === g.policy) ?? PRESETS[0]!;
            const isPositiveDelta = sim ? Number(sim.solDelta) >= 0 : true;

            return (
              <TactileCard
                key={g.id}
                style={{ borderColor: g.status === 'PAUSED' ? '#34354A' : presetMeta.color }}
                className="p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <span className="inline-flex items-center gap-2 text-sm font-extrabold text-[#FAF8F0]">
                      <Ghost className="w-4 h-4 shrink-0" style={{ color: presetMeta.color }} />
                      <span className="truncate">{g.name}</span>
                    </span>
                    <div className="text-xs text-[#B4B6C8]">
                      Rule: <span className="font-bold text-[#FAF8F0]">{presetMeta.title}</span>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-mono font-extrabold ${
                      g.status === 'PAUSED'
                        ? 'bg-[#34354A] text-[#B4B6C8]'
                        : 'bg-[#63FF9D] text-[#101018]'
                    }`}
                  >
                    {g.status}
                  </span>
                </div>

                <div className="text-[11px] font-mono text-[#B4B6C8] truncate">
                  Source: {g.sourceWallet?.address}
                </div>

                {/* Simulation Results */}
                {sim ? (
                  <div className="rounded-xl border-2 border-[#34354A] bg-[#101018] p-3.5 space-y-3 tabular-nums">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div>
                        <div className="text-[10px] font-mono text-[#B4B6C8]">REAL SOL</div>
                        <div className="text-sm font-mono font-extrabold text-[#FAF8F0]">
                          {sim.realEndingSol}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-mono text-[#B4B6C8]">GHOST SOL</div>
                        <div
                          style={{ color: presetMeta.color }}
                          className="text-sm font-mono font-extrabold"
                        >
                          {sim.ghostEndingSol}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-mono text-[#B4B6C8]">DIFFERENCE</div>
                        <div
                          className={`text-sm font-mono font-extrabold ${
                            isPositiveDelta ? 'text-[#63FF9D]' : 'text-[#FF6B6B]'
                          }`}
                        >
                          {Number(sim.solDelta) >= 0 ? `+${sim.solDelta}` : sim.solDelta} SOL
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#B4B6C8] pt-2 border-t border-[#34354A]">
                      <span>
                        {sim.tradesAnalyzed} step(s) · {sim.tradesSkipped} skipped ·{' '}
                        {sim.tradesScaled} scaled
                      </span>
                      <span className="font-mono text-[#63FF9D]">
                        Fees saved: {sim.feesSavedSol} SOL
                      </span>
                    </div>

                    {sim.virtualLog && sim.virtualLog.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLogs((prev) => ({ ...prev, [g.id]: !isExpanded }))
                          }
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#75D7FF] hover:underline"
                        >
                          <span>{isExpanded ? 'Hide virtual log' : 'Inspect virtual log'}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {isExpanded && (
                          <div className="mt-2 space-y-1.5">
                            {sim.virtualLog.map((entry) => (
                              <div
                                key={entry.step}
                                className="rounded-lg border border-[#34354A] bg-[#1C1C2A] p-2 text-[11px] flex flex-col gap-0.5"
                              >
                                <div className="font-bold text-[#FAF8F0]">
                                  #{entry.step} {entry.label}
                                </div>
                                <div className="flex flex-wrap justify-between gap-2 text-[#B4B6C8] font-mono">
                                  <span>Real: {entry.realOutcome}</span>
                                  <span style={{ color: presetMeta.color }}>
                                    Ghost: {entry.ghostOutcome}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[#34354A] bg-[#101018] p-3 text-xs text-[#B4B6C8]">
                    Click &ldquo;Run Virtual Check&rdquo; below to simulate this companion against
                    wallet history.
                  </div>
                )}

                {/* Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => simulateMutation.mutate(g.id)}
                      disabled={simulatingId === g.id}
                      style={{ borderColor: presetMeta.color, color: presetMeta.color }}
                      className="inline-flex items-center gap-1.5 rounded-xl border-2 bg-[#101018] px-3 py-1.5 text-xs font-extrabold hover:brightness-110 disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{simulatingId === g.id ? 'Simulating…' : 'Run Virtual Check'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        toggleStatusMutation.mutate({
                          id: g.id,
                          nextStatus: g.status === 'PAUSED' ? 'ACTIVE' : 'PAUSED',
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-[#34354A] bg-[#101018] px-2.5 py-1.5 text-xs font-bold text-[#B4B6C8] hover:text-[#FAF8F0]"
                    >
                      {g.status === 'PAUSED' ? (
                        <>
                          <PlayCircle className="w-3.5 h-3.5 text-[#63FF9D]" />
                          <span>Resume</span>
                        </>
                      ) : (
                        <>
                          <PauseCircle className="w-3.5 h-3.5 text-[#FFAA55]" />
                          <span>Pause</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(g.id)}
                      aria-label={`Delete ${g.name}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#34354A] bg-[#101018] px-2.5 py-1.5 text-xs font-bold text-[#FF6B6B] hover:border-[#FF6B6B]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {sim && (
                    <ShareOnXButton
                      compact
                      accentColor={presetMeta.color}
                      text={buildForkXPost({
                        branchName: g.name,
                        baselineSol: `${sim.realEndingSol} SOL`,
                        alternativeSol: `${sim.ghostEndingSol} SOL`,
                        customHeadline: `My "${presetMeta.title}" Ghost Wallet would have ${sim.ghostEndingSol} SOL vs ${sim.realEndingSol} SOL in reality (${Number(sim.solDelta) >= 0 ? '+' : ''}${sim.solDelta} SOL)`,
                      })}
                    />
                  )}
                </div>
              </TactileCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
