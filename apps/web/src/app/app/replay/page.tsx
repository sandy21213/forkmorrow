'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Sparkles, ArrowRight } from 'lucide-react';

export default function ReplayListPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['replays'],
    queryFn: async () => (await fetch('/api/v1/replays')).json(),
  });

  const scenarios = (data?.scenarios ?? []) as Array<{
    id: string;
    slug: string;
    title: string;
    category: string;
    difficulty: string;
    isDaily: boolean;
    decisionTime: string;
  }>;

  return (
    <div className="space-y-6">
      <div className="border-b border-fm-divider pb-4">
        <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-fm-ink">
          Blind Replay
        </h1>
        <p className="mt-1 text-sm text-fm-muted max-w-2xl">
          Commit to a decision using only the facts available at the historical cutoff. Recorded and
          simulated outcomes stay hidden until you lock your call.
        </p>
      </div>

      {isLoading ? (
        <div className="py-10 text-sm text-fm-muted">Loading replay slips…</div>
      ) : (
        <div className="divide-y divide-fm-divider border-t border-b border-fm-divider">
          {scenarios.map((s) => (
            <Link
              key={s.id}
              href={`/app/replay/${s.slug}`}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4 px-2 hover:bg-fm-panel transition-colors"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs font-mono text-fm-muted">
                  <Sparkles className="w-3.5 h-3.5 text-[#8C80FF]" />
                  <span>{s.isDaily ? 'Daily slip' : s.category}</span>
                  <span>·</span>
                  <span>{s.difficulty}</span>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-fm-ink">{s.title}</h2>
                <div className="text-xs font-mono text-fm-muted">
                  Cutoff: {new Date(s.decisionTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#BDFF69] px-3.5 py-2 text-xs font-bold text-[#080B10] shrink-0 self-start sm:self-center">
                Open slip <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
