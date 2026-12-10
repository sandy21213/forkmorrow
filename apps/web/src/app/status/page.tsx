'use client';

import { useQuery } from '@tanstack/react-query';
import { PublicNav } from '@/components/Shell';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';
import { TactileCard } from '@/components/MotionPrimitives';
import { CheckCircle2, Activity, Database } from 'lucide-react';

export default function StatusPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: async () => (await fetch('/health')).json(),
  });
  const ready = useQuery({
    queryKey: ['ready'],
    queryFn: async () => (await fetch('/ready')).json(),
  });

  const archivalName = health.data?.providers?.archival?.providerName ?? 'Checking…';
  const hasCgPro = health.data?.providers?.coingecko?.hasProKey;

  return (
    <div className="min-h-screen flex flex-col bg-obsidian text-porcelain">
      <PublicNav />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-12 sm:px-6 space-y-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">System Status</h1>
          <p className="mt-1 text-sm text-slateMuted">
            Live health of Forkmorrow API, Neon Lakebase Postgres, Solana RPC, and CoinGecko.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <TactileCard className="p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs text-slateMuted">
              <Activity className="w-4 h-4 text-mint" />
              API Service
            </div>
            <div className="text-lg font-semibold text-mint flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              {health.data?.status === 'ok' ? 'Operational' : 'Checking…'}
            </div>
            <div className="text-xs text-slateMuted">Solana Provider: {archivalName}</div>
          </TactileCard>

          <TactileCard className="p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs text-slateMuted">
              <Database className="w-4 h-4 text-mint" />
              Neon Postgres
            </div>
            <div className="text-lg font-semibold text-mint flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              {ready.data?.database === 'connected' ? 'Connected' : 'Checking…'}
            </div>
            <div className="text-xs text-slateMuted">Pooled &amp; direct connections active</div>
          </TactileCard>

          <TactileCard className="p-5 space-y-2">
            <div className="text-xs text-slateMuted">CoinGecko Market Data</div>
            <div className="text-lg font-semibold text-porcelain">
              {hasCgPro ? 'Pro / Analyst API' : 'Public Fallback'}
            </div>
            <div className="text-xs text-slateMuted">Mint-keyed historical valuation ready</div>
            <CoinGeckoAttribution variant="inline" label="Powered by" />
          </TactileCard>
        </div>
      </main>
    </div>
  );
}
