'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Plus, Sparkles, Wallet } from 'lucide-react';
import { formatShortWallet, useWalletWorkspace } from '@/components/WalletWorkspaceProvider';
import { ForkAtlasDiagram, type UniverseDiagramSummary } from '@/components/ForkAtlasDiagram';

interface UniverseListItem {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  isIllustrative: boolean;
  updatedAt?: string;
  createdAt?: string;
  userId?: string | null;
  guestSessionId?: string | null;
  wallet: { address: string };
  diagramSummary?: UniverseDiagramSummary;
  branches: Array<{
    id: string;
    name: string;
    isBaseline?: boolean;
    continuationPolicy?: string;
    evidenceLevel?: string;
  }>;
}

function formatShortDate(iso?: string): string {
  if (!iso) return 'Saved timeline';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Saved timeline';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function deriveStoryTitle(u: UniverseListItem): string {
  const isGenericName = /^(Alternate Universe|Forked Universe|Universe #|Timeline #)/i.test(u.name.trim());
  const alt = u.branches.find((b) => !b.isBaseline) ?? u.branches[0];
  if (isGenericName && alt?.name) {
    return alt.name;
  }
  return u.name;
}

function MultiverseLibraryInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { wallets, viewedAddress, openWalletPicker, session } = useWalletWorkspace();

  const urlWallet = searchParams.get('wallet');
  const selectedWalletFilter = urlWallet || viewedAddress || 'ALL';
  const [search, setSearch] = useState('');
  const [sectionTab, setSectionTab] = useState<'SAVED' | 'EXAMPLES'>('SAVED');
  const [forkPromptOpen, setForkPromptOpen] = useState(false);

  const handleWalletFilterChange = (nextFilter: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('wallet', nextFilter);
    const qs = params.toString();
    router.push(qs ? `/app/multiverse?${qs}` : '/app/multiverse', { scroll: false });
  };

  const { data, isLoading, isError, refetch } = useQuery<{ universes: UniverseListItem[] }>({
    queryKey: ['universes', viewedAddress],
    queryFn: async () => {
      const res = await fetch('/api/v1/universes', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load universes');
      return res.json();
    },
  });

  const walletNicknameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of wallets) {
      map.set(w.address, w.nickname || formatShortWallet(w.address));
    }
    return map;
  }, [wallets]);

  const allUniverses = data?.universes ?? [];
  const personalUniverses = useMemo(
    () => allUniverses.filter((u) => !u.isIllustrative),
    [allUniverses],
  );
  const exampleUniverses = useMemo(
    () => allUniverses.filter((u) => u.isIllustrative),
    [allUniverses],
  );

  const filteredPersonal = useMemo(() => {
    if (selectedWalletFilter === 'ALL') return personalUniverses;
    return personalUniverses.filter((u) => u.wallet?.address === selectedWalletFilter);
  }, [personalUniverses, selectedWalletFilter]);

  const query = search.trim().toLowerCase();
  const matches = filteredPersonal.filter(story =>
    [deriveStoryTitle(story), story.name, story.wallet.address, walletNicknameMap.get(story.wallet.address)]
      .some(value => value?.toLowerCase().includes(query))
  );
  const continueTarget = query ? null : filteredPersonal[0];

  const uniqueTimelineWallets = useMemo(() => {
    const seen = new Map<string, string>();
    for (const w of wallets) {
      seen.set(w.address, w.nickname || formatShortWallet(w.address));
    }
    for (const u of personalUniverses) {
      if (u.wallet?.address && !seen.has(u.wallet.address)) {
        seen.set(u.wallet.address, formatShortWallet(u.wallet.address));
      }
    }
    if (selectedWalletFilter !== 'ALL' && !seen.has(selectedWalletFilter)) {
      seen.set(selectedWalletFilter, formatShortWallet(selectedWalletFilter));
    }
    return Array.from(seen.entries()).map(([address, label]) => ({ address, label }));
  }, [wallets, personalUniverses, selectedWalletFilter]);

  const activeFilterLabel =
    selectedWalletFilter === 'ALL'
      ? null
      : walletNicknameMap.get(selectedWalletFilter) ?? formatShortWallet(selectedWalletFilter);

  const effectiveTargetWallet =
    selectedWalletFilter !== 'ALL'
      ? selectedWalletFilter
      : uniqueTimelineWallets.length === 1
        ? uniqueTimelineWallets[0]!.address
        : null;

  const timeMachineHref = effectiveTargetWallet
    ? `/app/time-machine?wallet=${encodeURIComponent(effectiveTargetWallet)}`
    : '/app/time-machine';

  return (
    <div className="space-y-6">
      {/* Editorial Header */}
      <section className="border-b border-fm-divider pb-5 space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-fm-ink">
              Your timelines
            </h1>
            <p className="mt-1 text-sm text-fm-muted">
              {activeFilterLabel
                ? `Filtered to ${activeFilterLabel}.`
                : session?.authenticated
                  ? 'Saved counterfactual stories across your wallets.'
                  : 'Open to guests. Custom branches stay private to this browser session until you sign in.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedWalletFilter === 'ALL' && uniqueTimelineWallets.length > 1 ? (
              <button
                type="button"
                onClick={() => setForkPromptOpen((v) => !v)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BDFF69] px-4 py-2 text-sm font-bold text-[#080B10] hover:opacity-95"
              >
                <Plus className="w-4 h-4" />
                Create a fork
              </button>
            ) : (
              <Link
                href={timeMachineHref}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BDFF69] px-4 py-2 text-sm font-bold text-[#080B10] hover:opacity-95"
              >
                <Plus className="w-4 h-4" />
                {activeFilterLabel ? `Fork ${activeFilterLabel}` : 'Create a fork'}
              </Link>
            )}
            {!session?.authenticated && (
              <button
                type="button"
                onClick={openWalletPicker}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-fm-divider bg-fm-elevated px-4 py-2 text-sm font-semibold text-fm-ink hover:border-fm-focus"
              >
                <Wallet className="w-4 h-4" />
                Connect wallet
              </button>
            )}
          </div>
        </div>

        {forkPromptOpen && selectedWalletFilter === 'ALL' && uniqueTimelineWallets.length > 1 && (
          <div className="rounded-xl border border-fm-divider bg-fm-panel p-4 space-y-2.5">
            <p className="text-xs font-bold text-fm-ink">Choose a wallet to fork:</p>
            <div className="flex flex-wrap gap-2">
              {uniqueTimelineWallets.map((w) => (
                <Link
                  key={w.address}
                  href={`/app/time-machine?wallet=${encodeURIComponent(w.address)}`}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-fm-divider bg-fm-elevated px-3 py-1.5 text-xs font-bold text-fm-ink hover:border-fm-focus"
                >
                  <span>{w.label}</span>
                  <span className="font-mono text-fm-muted">({formatShortWallet(w.address)})</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {continueTarget && (
          <Link
            href={`/app/universe/${continueTarget.id}`}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-fm-focus bg-fm-panel p-4 hover:opacity-95 transition-opacity"
          >
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 min-w-0">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-fm-muted">Continue exploring</div>
                <div className="text-base font-bold text-fm-ink truncate">
                  {deriveStoryTitle(continueTarget)}
                </div>
                <p className="text-xs text-fm-muted">
                  {walletNicknameMap.get(continueTarget.wallet?.address) ??
                    formatShortWallet(continueTarget.wallet?.address ?? '')}
                  {continueTarget.branches.length > 1
                    ? ` · ${continueTarget.branches.length} branches`
                    : ''}
                </p>
              </div>
              <ForkAtlasDiagram
                variant="thumb"
                branches={[]}
                summary={continueTarget.diagramSummary}
              />
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fm-ink shrink-0">
              Reopen <ArrowRight className="w-4 h-4" />
            </span>
          </Link>
        )}
      </section>

      {/* Tabs + Wallet Filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label="Multiverse sections" className="inline-flex rounded-xl border border-fm-divider bg-fm-panel p-1">
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'SAVED'}
            onClick={() => setSectionTab('SAVED')}
            className={`min-h-[40px] rounded-lg px-4 py-1.5 text-xs sm:text-sm font-bold transition-colors ${
              sectionTab === 'SAVED'
                ? 'bg-[#BDFF69] text-[#080B10]'
                : 'text-fm-muted hover:text-fm-ink'
            }`}
          >
            Your stories ({filteredPersonal.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'EXAMPLES'}
            onClick={() => setSectionTab('EXAMPLES')}
            className={`min-h-[40px] rounded-lg px-4 py-1.5 text-xs sm:text-sm font-bold transition-colors ${
              sectionTab === 'EXAMPLES'
                ? 'bg-[#8C80FF] text-[#080B10]'
                : 'text-fm-muted hover:text-fm-ink'
            }`}
          >
            Guest examples ({exampleUniverses.length})
          </button>
        </div>

        {sectionTab === 'SAVED' && uniqueTimelineWallets.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="multiverse-wallet-filter" className="text-xs font-semibold text-fm-muted">
              Wallet:
            </label>
            <select
              id="multiverse-wallet-filter"
              value={selectedWalletFilter}
              onChange={(e) => handleWalletFilterChange(e.target.value)}
              className="min-h-[44px] rounded-xl border border-fm-divider bg-fm-panel px-3 py-1.5 text-xs font-semibold text-fm-ink"
            >
              <option value="ALL">All wallets</option>
              {uniqueTimelineWallets.map((w) => (
                <option key={w.address} value={w.address}>
                  {w.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Index Rows */}
      {isLoading ? (
        <div className="py-10 text-center text-sm text-fm-muted">Loading timelines…</div>
      ) : isError ? (
        <div className="rounded-xl border border-[#FF7657] bg-fm-panel p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-fm-ink">Could not load timelines</p>
            <p className="text-xs text-fm-muted">Check your local API connection and try again.</p>
          </div>
          <button
            type="button"
            onClick={() => void refetch()}
            className="min-h-[44px] rounded-xl bg-fm-ink px-4 py-2 text-xs font-bold text-fm-page"
          >
            Retry
          </button>
        </div>
      ) : sectionTab === 'EXAMPLES' ? (
        exampleUniverses.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <p className="text-base font-bold text-fm-ink">No guest examples available</p>
            <Link
              href="/demo"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#8C80FF] px-4 py-2 text-xs font-bold text-[#080B10]"
            >
              <Sparkles className="w-4 h-4" />
              Try the BONK example
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-fm-divider border-t border-b border-fm-divider">
            {exampleUniverses.map((u) => (
              <Link
                key={u.id}
                href={`/app/universe/${u.id}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4 px-2 hover:bg-fm-panel transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 min-w-0">
                  <div className="order-2 sm:order-1">
                    <ForkAtlasDiagram
                      variant="thumb"
                      branches={[]}
                      summary={u.diagramSummary}
                    />
                  </div>
                  <div className="order-1 sm:order-2 min-w-0">
                    <div className="text-sm sm:text-base font-bold text-fm-ink truncate">
                      {deriveStoryTitle(u)}
                    </div>
                    <p className="text-xs text-fm-muted truncate">
                      Public example · {formatShortDate(u.updatedAt ?? u.createdAt)}
                      {u.branches.length > 1 ? ` · ${u.branches.length} branches` : ''}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-fm-ink shrink-0">Open example →</span>
              </Link>
            ))}
          </div>
        )
      ) : filteredPersonal.length === 0 ? (
        selectedWalletFilter !== 'ALL' ? (
          <div className="rounded-xl border border-fm-divider bg-fm-panel p-8 text-center space-y-3">
            <p className="text-base font-bold text-fm-ink">
              No timelines for {activeFilterLabel} yet
            </p>
            <p className="text-xs text-fm-muted">
              Create this wallet’s first fork in Time Machine or switch the filter to view all wallets.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Link
                href={timeMachineHref}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BDFF69] px-4 py-2 text-xs font-bold text-[#080B10]"
              >
                <Plus className="w-4 h-4" />
                Create {activeFilterLabel}&apos;s first fork
              </Link>
              <button
                type="button"
                onClick={() => handleWalletFilterChange('ALL')}
                className="min-h-[44px] rounded-xl border border-fm-divider bg-fm-elevated px-4 py-2 text-xs font-bold text-fm-ink"
              >
                Show all wallets
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-fm-divider bg-fm-panel p-8 text-center space-y-4">
            <h2 className="text-lg font-bold text-fm-ink">No personal timelines yet</h2>
            <p className="text-sm text-fm-muted max-w-md mx-auto">
              Try the BONK example as a guest, or open Time Machine to fork a transaction from any Solana wallet.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/demo"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#8C80FF] px-4 py-2 text-sm font-bold text-[#080B10]"
              >
                <Sparkles className="w-4 h-4" />
                Try the example
              </Link>
              <Link
                href={timeMachineHref}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BDFF69] px-4 py-2 text-sm font-bold text-[#080B10]"
              >
                <Plus className="w-4 h-4" />
                Create a fork
              </Link>
            </div>
          </div>
        )
      ) : (
        <div className="divide-y divide-fm-divider border-t border-b border-fm-divider">
          <label className="block py-3 text-sm font-semibold">
            Search saved stories
            <input type="search" value={search} onChange={event => setSearch(event.target.value)}
              placeholder="Title, wallet nickname or address"
              className="mt-2 block w-full rounded-lg border border-fm-divider bg-fm-panel px-3 min-h-11 text-base font-normal"/>
          </label>
          {matches.length === 0 && (
            <p className="py-4 text-fm-muted">No matching stories. <button type="button" className="underline" onClick={() => setSearch('')}>Clear search</button></p>
          )}
          {matches.map((u) => {
            const walletLabel =
              walletNicknameMap.get(u.wallet?.address) ??
              formatShortWallet(u.wallet?.address ?? '');
            return (
              <Link
                key={u.id}
                href={`/app/universe/${u.id}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4 px-2 hover:bg-fm-panel transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 min-w-0">
                  <div className="order-2 sm:order-1">
                    <ForkAtlasDiagram
                      variant="thumb"
                      branches={[]}
                      summary={u.diagramSummary}
                    />
                  </div>
                  <div className="order-1 sm:order-2 min-w-0">
                    <div className="text-sm sm:text-base font-bold text-fm-ink truncate">
                      {deriveStoryTitle(u)}
                    </div>
                    <p className="text-xs text-fm-muted truncate">
                      {walletLabel} · {formatShortDate(u.updatedAt ?? u.createdAt)}
                      {u.branches.length > 1 ? ` · ${u.branches.length} branches` : ''}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-fm-ink shrink-0">Open story →</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function MultiversePage() {
  return (
    <Suspense
      fallback={
        <div className="py-10 text-center text-sm text-fm-muted">Loading Multiverse…</div>
      }
    >
      <MultiverseLibraryInner />
    </Suspense>
  );
}
