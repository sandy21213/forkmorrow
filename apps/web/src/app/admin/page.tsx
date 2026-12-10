'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';

const ADMIN_SECTIONS = [
  'users', 'wallets', 'reconstructions', 'simulations', 'protocols', 'tokens',
  'coingecko', 'providers', 'challenges', 'community', 'moderation', 'subscriptions',
  'revenue', 'analytics', 'jobs', 'errors', 'security', 'audit-logs', 'system', 'settings',
];

export default function AdminDashboardPage() {
  const { data, error, isLoading } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: async () => {
      const res = await fetch('/api/v1/admin/overview');
      if (!res.ok) throw new Error(`Admin access denied (${res.status}). Sign in with an ADMIN_WALLET_ADDRESSES wallet.`);
      return res.json();
    },
    retry: false,
  });

  return (
    <div className="min-h-screen bg-obsidian text-porcelain p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-center justify-between border-b border-white/10 pb-4">
        <div>
          <h1 className="text-2xl font-semibold">Forkmorrow Admin &amp; Analyst Console</h1>
          <p className="text-xs text-slateMuted">RBAC-protected operational intelligence</p>
        </div>
        <Link href="/app" className="text-xs text-mint hover:underline">
          ← Back to Consumer App
        </Link>
      </div>

      <div className="flex flex-wrap gap-2">
        {ADMIN_SECTIONS.map((s) => (
          <Link
            key={s}
            href={`/admin/${s}`}
            className="rounded-md border border-white/10 bg-graphite px-2.5 py-1 text-xs font-mono text-slateMuted hover:text-porcelain hover:border-mint/40"
          >
            {s}
          </Link>
        ))}
      </div>

      {isLoading ? (
        <div className="text-sm text-slateMuted">Verifying administrator session...</div>
      ) : error ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 flex items-start gap-3 text-sm text-amber-200">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          <div>{error.message}</div>
        </div>
      ) : (
        <pre className="rounded-xl border border-white/10 bg-graphite p-5 text-xs overflow-auto">
          {JSON.stringify(data, null, 2)}
        </pre>
      )}
    </div>
  );
}
