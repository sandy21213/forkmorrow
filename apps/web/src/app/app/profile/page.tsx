'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import Link from 'next/link';
import { TactileCard } from '@/components/MotionPrimitives';
import { WalletConnectButton } from '@/components/WalletConnectButton';
import { User, Shield, Clock } from 'lucide-react';

export default function ProfilePage() {
  const { publicKey, connected } = useWallet();
  const session = useQuery({
    queryKey: ['session'],
    queryFn: async () => (await fetch('/api/v1/auth/session')).json(),
  });

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Profile &amp; Decision DNA</h1>
          <p className="text-sm text-slateMuted">
            Manage wallet connection, ownership verification, and privacy defaults.
          </p>
        </div>
        <WalletConnectButton />
      </div>

      <TactileCard className="p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <User className="w-4 h-4 text-mint" />
          <span>Active Wallet &amp; Session</span>
        </div>
        <div className="text-sm text-porcelain">
          {session.data?.authenticated
            ? `Verified Owner: ${session.data.user.primaryWallet}`
            : connected && publicKey
              ? `Connected Wallet: ${publicKey.toBase58()} (Click your wallet pill above to verify ownership)`
              : 'Guest Mode - Connect a wallet or explore any public Solana address.'}
        </div>
      </TactileCard>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          href={connected && publicKey ? `/app/time-machine?wallet=${publicKey.toBase58()}` : '/app/time-machine'}
          className="rounded-2xl border border-white/10 bg-graphite p-5 hover:border-mint/40 transition-colors"
        >
          <div className="font-semibold text-sm flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-mint" />
            Wallet Time Machine
          </div>
          <div className="text-xs text-slateMuted mt-1">
            Reconstruct verified transaction history &amp; fees
          </div>
        </Link>
        <Link
          href="/app/settings"
          className="rounded-2xl border border-white/10 bg-graphite p-5 hover:border-aurora/40 transition-colors"
        >
          <div className="font-semibold text-sm flex items-center gap-1.5">
            <Shield className="w-4 h-4 text-aurora" />
            Privacy &amp; Settings
          </div>
          <div className="text-xs text-slateMuted mt-1">
            Private-by-default timelines &amp; masked share links
          </div>
        </Link>
      </div>
    </div>
  );
}
