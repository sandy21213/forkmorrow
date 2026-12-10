'use client';

import { useQuery } from '@tanstack/react-query';
import { PublicNav } from '@/components/Shell';

export default function SupportedProtocolsPage() {
  const { data } = useQuery({
    queryKey: ['protocols'],
    queryFn: async () => {
      const res = await fetch('/api/v1/protocols');
      return res.json() as Promise<{
        protocols: Array<{
          slug: string;
          name: string;
          category: string;
          programIds: string[];
          decodeSupport: string;
          counterfactualSupport: string;
          historicalStateSupport: string;
          notes: string;
        }>;
      }>;
    },
  });

  return (
    <div className="min-h-screen flex flex-col bg-obsidian text-porcelain">
      <PublicNav />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 space-y-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Supported Solana Protocols</h1>
          <p className="mt-2 text-sm text-slateMuted">
            Live protocol adapter coverage matrix. Unrecognized programs preserve raw balance
            deltas without inventing state.
          </p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-white/10 bg-graphite">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/10 text-xs uppercase text-slateMuted">
              <tr>
                <th className="px-4 py-3">Protocol</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Decode</th>
                <th className="px-4 py-3">Counterfactual</th>
                <th className="px-4 py-3">Historical State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {(data?.protocols ?? []).map((p) => (
                <tr key={p.slug} className="hover:bg-white/5">
                  <td className="px-4 py-3 font-medium">
                    <div>{p.name}</div>
                    <div className="text-xs font-mono text-slateMuted">{p.programIds[0] ?? 'Fallback'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-slateMuted">{p.category}</td>
                  <td className="px-4 py-3 text-xs text-mint">{p.decodeSupport}</td>
                  <td className="px-4 py-3 text-xs text-aurora">{p.counterfactualSupport}</td>
                  <td className="px-4 py-3 text-xs text-slateMuted">{p.historicalStateSupport}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}
