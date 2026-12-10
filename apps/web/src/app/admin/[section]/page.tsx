'use client';

import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';

export default function AdminSectionPage() {
  const { section } = useParams<{ section: string }>();
  const { data, error } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: async () => {
      const res = await fetch('/api/v1/admin/overview');
      if (!res.ok) throw new Error(`Admin RBAC enforced (HTTP ${res.status})`);
      return res.json();
    },
    retry: false,
  });

  return (
    <div className="min-h-screen bg-obsidian text-porcelain p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between border-b border-white/10 pb-4">
        <h1 className="text-xl font-semibold font-mono">/admin/{section}</h1>
        <Link href="/admin" className="text-xs text-mint hover:underline">
          ← All Admin Sections
        </Link>
      </div>
      {error ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          {error.message}
        </div>
      ) : (
        <pre className="rounded-xl border border-white/10 bg-graphite p-4 text-xs overflow-auto">
          {JSON.stringify({ section, overview: data }, null, 2)}
        </pre>
      )}
    </div>
  );
}
