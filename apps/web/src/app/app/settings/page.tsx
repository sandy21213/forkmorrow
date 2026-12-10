'use client';

import React from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { TactileCard } from '@/components/MotionPrimitives';
import { Shield, CheckCircle2 } from 'lucide-react';

interface PrivacyPrefs {
  defaultPrivate: boolean;
  hideBalancesOnShare: boolean;
  hideAddressesOnShare: boolean;
}

export default function SettingsPage() {
  const { data, refetch } = useQuery({
    queryKey: ['privacy-settings'],
    queryFn: async () =>
      (await fetch('/api/v1/settings/privacy')).json() as Promise<{ preferences: PrivacyPrefs }>,
  });

  const updateMutation = useMutation({
    mutationFn: async (patch: Partial<PrivacyPrefs>) => {
      const res = await fetch('/api/v1/settings/privacy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error('Failed to save settings');
      return res.json();
    },
    onSuccess: () => refetch(),
  });

  const prefs = data?.preferences ?? {
    defaultPrivate: true,
    hideBalancesOnShare: true,
    hideAddressesOnShare: true,
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Shield className="w-5 h-5 text-aurora" />
            Privacy &amp; Sharing Controls
          </h1>
          <p className="text-sm text-slateMuted">
            Changes are saved and enforced server-side on shared challenges and stories.
          </p>
        </div>
        {updateMutation.isSuccess && (
          <span className="inline-flex items-center gap-1 text-xs text-mint">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Saved
          </span>
        )}
      </div>

      <TactileCard className="p-5 space-y-4">
        {[
          {
            key: 'defaultPrivate' as const,
            label: 'Keep new timelines, ghosts, and capsules private by default',
            desc: 'Only your authenticated account or current guest session can access them.',
          },
          {
            key: 'hideBalancesOnShare' as const,
            label: 'Hide wallet balances on shared Friend Challenges',
            desc: 'Friends can compare decisions and scores without seeing your holdings.',
          },
          {
            key: 'hideAddressesOnShare' as const,
            label: 'Mask wallet address on Weekly Wallet Story share previews',
            desc: 'Displays a shortened address instead of your full Solana public key.',
          },
        ].map((item) => (
          <label
            key={item.key}
            className="flex items-start justify-between gap-4 rounded-xl border border-white/10 bg-obsidian/60 p-4 cursor-pointer"
          >
            <div>
              <div className="text-sm font-semibold text-porcelain">{item.label}</div>
              <div className="text-xs text-slateMuted mt-0.5">{item.desc}</div>
            </div>
            <input
              type="checkbox"
              checked={prefs[item.key]}
              onChange={(e) => updateMutation.mutate({ [item.key]: e.target.checked })}
              className="mt-1 h-5 w-5 accent-mint cursor-pointer"
            />
          </label>
        ))}
      </TactileCard>
    </div>
  );
}
