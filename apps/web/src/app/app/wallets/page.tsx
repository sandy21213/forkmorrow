'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  Eye,
  GitCompare,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Unlink,
  Wallet,
  X,
} from 'lucide-react';
import { formatShortWallet, useWalletWorkspace } from '@/components/WalletWorkspaceProvider';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';

interface PerWalletSnapshot {
  walletAddress: string;
  walletLabel: string;
  network: string;
  snapshotSlot: number | null;
  snapshotTimestamp: string | null;
  snapshotSource: 'LEDGER_CHECKPOINT' | 'TX_POST_BALANCE_SCOPED' | 'MISSING';
  isCompleteWalletSnapshot: boolean;
  completenessPct: number;
  balances: Array<{
    mint: string;
    symbol: string;
    amountBase: string;
    decimals: number | null;
    decimalsVerified: boolean;
    formatted: string;
  }>;
}

interface OverviewResponse {
  wallets: Array<{
    walletId: string;
    address: string;
    network: string;
    nickname: string;
    relationship: 'LINKED' | 'WATCHED';
    verifiedAt: string | null;
    completenessPct: number;
  }>;
  overview: {
    combinedTotalStatus: 'AVAILABLE' | 'UNAVAILABLE';
    combinedTotalReason: string | null;
    commonCutoffSlot: number | null;
    commonCutoffTimestamp: string | null;
    valuationTimestamp: string | null;
    perWalletSnapshots: PerWalletSnapshot[];
    combinedRecordedBalances: Array<{
      mint: string;
      symbol: string;
      amountBase: string;
      formatted: string;
      decimals: number;
      partialCoverage: boolean;
      contributingWalletCount: number;
      estimatedUsd: string | null;
      priceTimestamp: string | null;
    }>;
    hasPartialCoverage: boolean;
    missingValuationMints: string[];
    note: string;
  };
  activity: Array<{
    network: string;
    signature: string;
    slot: number;
    blockTime: string | null;
    succeeded: boolean;
    feeLamports: string;
    isInternalTransfer: boolean;
    headline: string;
    transfers: Array<{
      actionType: string;
      mint: string | null;
      symbol: string | null;
      formatted: string;
      direction: string;
      walletAddress: string;
      walletLabel: string;
      isInternalTransfer: boolean;
    }>;
    participatingWallets: Array<{ address: string; label: string; direction: string }>;
  }>;
  comparison: {
    walletA: { address: string; nickname: string; relationship: string };
    walletB: { address: string; nickname: string; relationship: string };
    cutoffStatus: 'SHARED' | 'MISMATCHED' | 'PARTIAL';
    cutoffReason: string | null;
    commonCutoffSlot: number | null;
    commonCutoffTimestamp: string | null;
    dateRangeStart: string | null;
    dateRangeEnd: string | null;
    units: string;
    coverageA: 'COMPLETE' | 'PARTIAL' | 'MISSING';
    coverageB: 'COMPLETE' | 'PARTIAL' | 'MISSING';
    truncatedHistory: boolean;
    valuationTimestamp: string | null;
    sharedInternalTransferCount: number;
    sharedInternalTransfers: Array<{
      signature: string;
      headline: string;
      blockTime: string | null;
    }>;
    walletASnapshot: PerWalletSnapshot | null;
    walletBSnapshot: PerWalletSnapshot | null;
  } | null;
}

function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Timestamp unavailable';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Timestamp unavailable';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function WalletsPage() {
  const {
    session,
    wallets,
    viewedWallet,
    viewedAddress,
    accountPrimaryAddress,
    activeSignerAddress,
    signerState,
    selectViewedWallet,
    watchAddress,
    unwatchAddress,
    linkConnectedWallet,
    unlinkWallet,
    updateNickname,
    openWalletPicker,
    authError,
    clearAuthError,
    isBusy,
  } = useWalletWorkspace();

  const [watchAddr, setWatchAddr] = useState('');
  const [watchNick, setWatchNick] = useState('');
  const [linkNick, setLinkNick] = useState('');
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [editingAddr, setEditingAddr] = useState<string | null>(null);
  const [editingNick, setEditingNick] = useState('');
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const watchInputRef = useRef<HTMLInputElement | null>(null);

  const overviewQuery = useQuery<OverviewResponse>({
    queryKey: ['wallet-overview', compareA, compareB, wallets.length],
    queryFn: async () => {
      const qs = new URLSearchParams({ network: 'mainnet-beta' });
      if (compareA && compareB && compareA !== compareB) {
        qs.set('compareA', compareA);
        qs.set('compareB', compareB);
      }
      const res = await fetch(`/api/v1/wallets/overview?${qs.toString()}`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to load multi-wallet overview');
      return res.json();
    },
  });

  const handleWatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = watchAddr.trim();
    if (trimmed.length < 32 || trimmed.length > 64) {
      setFormMsg('Enter a valid Solana address (32–44 characters).');
      return;
    }
    setFormMsg(null);
    try {
      await watchAddress({ address: trimmed, nickname: watchNick.trim() || undefined });
      setWatchAddr('');
      setWatchNick('');
      setFormMsg('Address added to your watchlist (read-only).');
    } catch (err) {
      setFormMsg(err instanceof Error ? err.message : 'Unable to add watched address');
    }
  };

  const handleLink = async () => {
    setFormMsg(null);
    await linkConnectedWallet(linkNick.trim() || undefined);
    setLinkNick('');
  };

  const hasValidTarget = Boolean(viewedAddress && (wallets.length > 0 || activeSignerAddress === viewedAddress));
  const viewedLabel = viewedWallet?.nickname || (viewedAddress ? formatShortWallet(viewedAddress) : 'wallet');

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="rounded-2xl border border-fm-divider bg-fm-panel p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-fm-ink">
              Your wallets
            </h1>
            <p className="mt-1.5 text-sm text-fm-muted max-w-2xl">
              Switch between saved wallets without reconnecting. Nicknames, watched addresses, and wallet links stay private by default.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {hasValidTarget && viewedAddress ? (
              <>
                <Link
                  href={`/app/time-machine?wallet=${encodeURIComponent(viewedAddress)}`}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BDFF69] px-4 py-2 text-sm font-bold text-[#080B10] hover:opacity-95"
                >
                  Explore {viewedLabel}
                </Link>
                <button
                  type="button"
                  onClick={openWalletPicker}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-fm-divider bg-fm-elevated px-4 py-2 text-sm font-semibold text-fm-ink hover:border-fm-focus"
                >
                  <Wallet className="w-4 h-4" />
                  Connect / Switch signer
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => watchInputRef.current?.focus()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BDFF69] px-4 py-2 text-sm font-bold text-[#080B10] hover:opacity-95"
                >
                  <Plus className="w-4 h-4" />
                  Watch an address
                </button>
                <button
                  type="button"
                  onClick={openWalletPicker}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-fm-divider bg-fm-elevated px-4 py-2 text-sm font-semibold text-fm-ink hover:border-fm-focus"
                >
                  <Wallet className="w-4 h-4" />
                  Connect wallet
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {(authError || formMsg) && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-fm-divider bg-fm-panel px-4 py-3 text-sm text-fm-ink">
          <span>{authError || formMsg}</span>
          <button
            type="button"
            onClick={() => {
              clearAuthError();
              setFormMsg(null);
            }}
            className="text-xs font-semibold text-fm-muted hover:text-fm-ink"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Saved Wallets List (Desktop table + Mobile cards) */}
      <section className="rounded-2xl border border-fm-divider bg-fm-panel p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-fm-ink">Saved &amp; watched wallets</h2>
          <span className="text-xs text-fm-muted">
            {wallets.length} {wallets.length === 1 ? 'wallet' : 'wallets'} in workspace
          </span>
        </div>

        {wallets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-fm-divider bg-fm-elevated p-6 text-center space-y-2">
            <p className="text-sm font-semibold text-fm-ink">No saved or watched wallets yet.</p>
            <p className="text-xs text-fm-muted">
              Watch any public Solana address below without signing, or connect a wallet extension.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-fm-divider text-xs text-fm-muted">
                    <th className="py-2.5 pr-4 font-semibold">Nickname</th>
                    <th className="py-2.5 pr-4 font-semibold">Address</th>
                    <th className="py-2.5 pr-4 font-semibold">Relationship</th>
                    <th className="py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-fm-divider">
                  {wallets.map((w) => {
                    const isActive = w.address === viewedAddress;
                    const isEditing = editingAddr === w.address;
                    const isPrimary = accountPrimaryAddress === w.address;
                    return (
                      <tr key={`${w.network}:${w.address}`} className="align-middle">
                        <td className="py-3 pr-4">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editingNick}
                                onChange={(e) => setEditingNick(e.target.value)}
                                placeholder="Nickname"
                                className="rounded-lg border border-fm-divider bg-fm-elevated px-2.5 py-1 text-xs text-fm-ink"
                              />
                              <button
                                type="button"
                                aria-label="Save nickname"
                                onClick={() => {
                                  void updateNickname(w.address, editingNick.trim() || null, w.network);
                                  setEditingAddr(null);
                                }}
                                className="rounded-lg bg-[#BDFF69] p-1.5 text-[#080B10]"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Cancel edit"
                                onClick={() => setEditingAddr(null)}
                                className="rounded-lg border border-fm-divider p-1.5 text-fm-muted"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-fm-ink">
                                {w.nickname || formatShortWallet(w.address)}
                              </span>
                              <button
                                type="button"
                                aria-label={`Rename ${w.address}`}
                                onClick={() => {
                                  setEditingAddr(w.address);
                                  setEditingNick(w.nickname ?? '');
                                }}
                                className="text-fm-muted hover:text-fm-ink"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs text-fm-muted">
                          {formatShortWallet(w.address)}
                        </td>
                        <td className="py-3 pr-4">
                          {w.address === activeSignerAddress ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#BDFF69] px-2 py-0.5 text-[11px] font-bold text-[#080B10]">
                              <ShieldCheck className="w-3 h-3" />
                              Connected for signing
                            </span>
                          ) : w.relationship === 'LINKED' ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-fm-divider bg-fm-elevated px-2 py-0.5 text-[11px] font-bold text-fm-ink">
                              <ShieldCheck className="w-3 h-3" />
                              {isPrimary ? 'Linked (Primary)' : 'Linked'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-fm-divider bg-fm-elevated px-2 py-0.5 text-[11px] font-semibold text-fm-muted">
                              <Eye className="w-3 h-3" />
                              Watching
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => selectViewedWallet(w.address)}
                              className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-bold ${
                                isActive
                                  ? 'bg-fm-ink text-fm-page'
                                  : 'border border-fm-divider bg-fm-elevated text-fm-ink hover:border-fm-focus'
                              }`}
                            >
                              {isActive ? 'Exploring now' : 'Switch to wallet'}
                            </button>
                            {w.relationship === 'WATCHED' && (
                              <button
                                type="button"
                                onClick={() => void unwatchAddress(w.address, w.network)}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-fm-divider px-2.5 py-1 text-xs font-semibold text-fm-muted hover:text-fm-ink"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Remove
                              </button>
                            )}
                            {w.relationship === 'LINKED' && !isPrimary && (
                              <button
                                type="button"
                                onClick={() => void unlinkWallet(w.address, w.network)}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-fm-divider px-2.5 py-1 text-xs font-semibold text-fm-muted hover:text-fm-ink"
                              >
                                <Unlink className="w-3.5 h-3.5" />
                                Unlink
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden space-y-3">
              {wallets.map((w) => {
                const isActive = w.address === viewedAddress;
                const isPrimary = accountPrimaryAddress === w.address;
                return (
                  <div
                    key={`${w.network}:${w.address}`}
                    className="rounded-xl border border-fm-divider bg-fm-elevated p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-fm-ink break-all">
                          {w.nickname || formatShortWallet(w.address)}
                        </p>
                        <p className="font-mono text-xs text-fm-muted">
                          {formatShortWallet(w.address)}
                        </p>
                      </div>
                      <span className="rounded-md border border-fm-divider bg-fm-panel px-2 py-0.5 text-[11px] font-semibold text-fm-ink">
                        {w.address === activeSignerAddress
                          ? 'Connected for signing'
                          : w.relationship === 'LINKED'
                            ? isPrimary
                              ? 'Linked (Primary)'
                              : 'Linked'
                            : 'Watching'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => selectViewedWallet(w.address)}
                        className={`min-h-[44px] flex-1 rounded-xl px-3 py-2 text-xs font-bold ${
                          isActive
                            ? 'bg-fm-ink text-fm-page'
                            : 'border border-fm-divider bg-fm-panel text-fm-ink'
                        }`}
                      >
                        {isActive ? 'Exploring now' : 'Switch to wallet'}
                      </button>
                      {w.relationship === 'WATCHED' && (
                        <button
                          type="button"
                          onClick={() => void unwatchAddress(w.address, w.network)}
                          className="min-h-[44px] rounded-xl border border-fm-divider px-3 py-2 text-xs font-semibold text-fm-muted"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Watch & Link Actions */}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-fm-divider bg-fm-panel p-5 space-y-3">
          <h2 className="text-base font-extrabold text-fm-ink">Watch a public address</h2>
          <p className="text-xs text-fm-muted">
            Read-only exploration with no signature required. Grants access only to public onchain data.
          </p>
          <form onSubmit={handleWatch} className="space-y-2.5">
            <input
              ref={watchInputRef}
              type="text"
              value={watchAddr}
              onChange={(e) => setWatchAddr(e.target.value)}
              placeholder="Solana address (e.g. Vault or public trader)"
              className="w-full min-h-[44px] rounded-xl border border-fm-divider bg-fm-elevated px-3 py-2 font-mono text-xs text-fm-ink placeholder:text-fm-muted"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={watchNick}
                onChange={(e) => setWatchNick(e.target.value)}
                placeholder="Nickname (e.g. Vault)"
                className="flex-1 min-h-[44px] rounded-xl border border-fm-divider bg-fm-elevated px-3 py-2 text-xs text-fm-ink placeholder:text-fm-muted"
              />
              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-fm-ink px-4 py-2 text-xs font-bold text-fm-page hover:opacity-90 disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                Watch
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-2xl border border-fm-divider bg-fm-panel p-5 space-y-3">
          <h2 className="text-base font-extrabold text-fm-ink">Link a wallet I own</h2>
          <p className="text-xs text-fm-muted">
            Connect the secondary wallet in your extension and sign a one-time linking challenge bound to your current account. Never merges accounts or alters your primary sign-in wallet.
          </p>
          {!session?.authenticated ? (
            <div className="rounded-xl border border-fm-divider bg-fm-elevated p-3 text-xs text-fm-muted">
              Sign in with your primary wallet first to link additional owned wallets.
            </div>
          ) : !activeSignerAddress ? (
            <div className="space-y-2">
              {accountPrimaryAddress && (
                <p className="text-xs font-mono text-fm-muted">
                  Signed-in account: {formatShortWallet(accountPrimaryAddress)} · No active extension signer
                </p>
              )}
              <button
                type="button"
                onClick={openWalletPicker}
                className="min-h-[44px] rounded-xl border border-fm-divider bg-fm-elevated px-4 py-2 text-xs font-bold text-fm-ink hover:border-fm-focus"
              >
                Connect wallet to link
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-fm-divider bg-fm-elevated px-3 py-2 text-xs text-fm-ink space-y-0.5">
                {accountPrimaryAddress && (
                  <div className="text-fm-muted font-mono">
                    Account: {formatShortWallet(accountPrimaryAddress)}
                  </div>
                )}
                <div>
                  Signing wallet: <span className="font-mono font-bold">{formatShortWallet(activeSignerAddress)}</span>{' '}
                  ({signerState.toLowerCase()})
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={linkNick}
                  onChange={(e) => setLinkNick(e.target.value)}
                  placeholder="Nickname (e.g. Trading)"
                  className="flex-1 min-h-[44px] rounded-xl border border-fm-divider bg-fm-elevated px-3 py-2 text-xs text-fm-ink placeholder:text-fm-muted"
                />
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleLink()}
                  className="min-h-[44px] rounded-xl bg-[#BDFF69] px-4 py-2 text-xs font-bold text-[#080B10] hover:opacity-95 disabled:opacity-50"
                >
                  {isBusy ? 'Signing…' : `Link ${formatShortWallet(activeSignerAddress)}`}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* All Wallets Overview */}
      <section className="rounded-2xl border border-fm-divider bg-fm-panel p-5 space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-extrabold text-fm-ink">All wallets overview</h2>
            <p className="text-xs text-fm-muted">
              {overviewQuery.data?.overview.note ??
                'Recorded onchain balances only. Hypothetical counterfactual branches are never added into wallet totals.'}
            </p>
          </div>
          {overviewQuery.data?.overview.hasPartialCoverage && (
            <span className="inline-flex items-center rounded-md border border-[#FF7657] px-2.5 py-1 text-xs font-bold text-fm-ink">
              Partial history coverage
            </span>
          )}
        </div>

        {overviewQuery.isLoading ? (
          <div className="rounded-xl border border-fm-divider bg-fm-elevated p-4 text-xs text-fm-muted">
            Loading multi-wallet overview…
          </div>
        ) : overviewQuery.isError ? (
          <div className="rounded-xl border border-[#FF7657] bg-fm-elevated p-4 text-xs text-fm-ink">
            Could not load wallet overview.
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Recorded Holdings */}
            <div className="rounded-xl border border-fm-divider bg-fm-elevated p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-fm-muted">
                  Recorded holdings
                </h3>
                {overviewQuery.data?.overview.commonCutoffTimestamp && (
                  <span className="text-[11px] font-mono text-fm-muted">
                    Cutoff: {fmtDateTime(overviewQuery.data.overview.commonCutoffTimestamp)}
                  </span>
                )}
              </div>

              {overviewQuery.data?.overview.combinedTotalStatus === 'AVAILABLE' &&
              overviewQuery.data.overview.combinedRecordedBalances.length > 0 ? (
                <ul className="space-y-2">
                  {overviewQuery.data.overview.combinedRecordedBalances.map((b) => (
                    <li
                      key={b.mint}
                      className="flex items-center justify-between gap-2 text-sm border-b border-fm-divider pb-2 last:border-b-0 last:pb-0"
                    >
                      <div>
                        <span className="font-mono font-bold text-fm-ink">{b.formatted}</span>
                        <span className="ml-2 text-xs text-fm-muted">
                          ({b.contributingWalletCount} {b.contributingWalletCount === 1 ? 'wallet' : 'wallets'})
                        </span>
                      </div>
                      <span className="text-xs text-fm-muted">
                        {b.estimatedUsd
                          ? `$${b.estimatedUsd}${b.priceTimestamp ? ` · ${fmtDateTime(b.priceTimestamp)}` : ''}`
                          : 'Price unavailable'}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="space-y-2.5">
                  {overviewQuery.data?.overview.combinedTotalReason && (
                    <p className="rounded-lg border border-fm-divider bg-fm-panel p-2.5 text-xs text-fm-ink">
                      {overviewQuery.data.overview.combinedTotalReason}
                    </p>
                  )}
                  {overviewQuery.data?.overview.perWalletSnapshots.map((ps) => (
                    <div
                      key={`${ps.network}:${ps.walletAddress}`}
                      className="rounded-lg border border-fm-divider bg-fm-panel p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-fm-ink">{ps.walletLabel}</span>
                        <span className="font-mono text-[11px] text-fm-muted">
                          {ps.snapshotSource === 'LEDGER_CHECKPOINT'
                            ? fmtDateTime(ps.snapshotTimestamp)
                            : ps.snapshotSource === 'TX_POST_BALANCE_SCOPED'
                              ? `Tx-scoped (${fmtDateTime(ps.snapshotTimestamp)})`
                              : 'No snapshot synced'}
                        </span>
                      </div>
                      {ps.balances.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {ps.balances.map((b) => (
                            <span
                              key={b.mint}
                              className="rounded border border-fm-divider bg-fm-elevated px-2 py-0.5 font-mono text-[11px] text-fm-ink"
                            >
                              {b.formatted}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-fm-muted">
                          No recorded balance snapshot synced yet.
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="pt-1">
                <CoinGeckoAttribution variant="inline" />
              </div>
            </div>

            {/* Deduplicated Activity */}
            <div className="rounded-xl border border-fm-divider bg-fm-elevated p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-fm-muted">
                Combined activity (deduplicated by signature)
              </h3>
              {overviewQuery.data?.activity.length ? (
                <ul className="space-y-2 max-h-60 overflow-y-auto">
                  {overviewQuery.data.activity.slice(0, 12).map((item) => (
                    <li
                      key={`${item.network}:${item.signature}`}
                      className="rounded-lg border border-fm-divider bg-fm-panel px-3 py-2 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-fm-ink">{item.headline}</span>
                        {item.isInternalTransfer && (
                          <span className="rounded bg-[#8C80FF] px-1.5 py-0.5 text-[10px] font-bold text-[#080B10]">
                            Internal
                          </span>
                        )}
                      </div>
                      {item.transfers.length > 1 && (
                        <div className="text-[11px] text-fm-muted">
                          {item.transfers.length} transfer legs recorded
                        </div>
                      )}
                      <div className="flex items-center justify-between text-[11px] font-mono text-fm-muted">
                        <span>{formatShortWallet(item.signature)}</span>
                        <span>Fee: {item.feeLamports} lamports</span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-fm-muted">No synced activity across workspace wallets yet.</p>
              )}
            </div>
          </div>
        )}

        {/* Optional Two-Wallet Comparison */}
        {wallets.length >= 2 && (
          <div className="rounded-xl border border-fm-divider bg-fm-elevated p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-fm-ink">
              <GitCompare className="w-4 h-4 text-[#8C80FF]" />
              <span>Compare two wallets</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                aria-label="First wallet to compare"
                value={compareA}
                onChange={(e) => setCompareA(e.target.value)}
                className="min-h-[44px] rounded-xl border border-fm-divider bg-fm-panel px-3 py-2 text-xs text-fm-ink"
              >
                <option value="">Select wallet A</option>
                {wallets.map((w) => (
                  <option key={w.address} value={w.address}>
                    {w.nickname || formatShortWallet(w.address)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Second wallet to compare"
                value={compareB}
                onChange={(e) => setCompareB(e.target.value)}
                className="min-h-[44px] rounded-xl border border-fm-divider bg-fm-panel px-3 py-2 text-xs text-fm-ink"
              >
                <option value="">Select wallet B</option>
                {wallets.map((w) => (
                  <option key={w.address} value={w.address}>
                    {w.nickname || formatShortWallet(w.address)}
                  </option>
                ))}
              </select>
            </div>
            {overviewQuery.data?.comparison && (
              <div className="rounded-xl border border-fm-divider bg-fm-panel p-3 text-xs text-fm-ink space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">
                    {overviewQuery.data.comparison.walletA.nickname} ({overviewQuery.data.comparison.coverageA}) vs{' '}
                    {overviewQuery.data.comparison.walletB.nickname} ({overviewQuery.data.comparison.coverageB})
                  </p>
                  <span className="font-mono text-[11px] text-fm-muted">
                    Cutoff: {overviewQuery.data.comparison.cutoffStatus}
                  </span>
                </div>
                {overviewQuery.data.comparison.cutoffReason && (
                  <p className="text-fm-muted">{overviewQuery.data.comparison.cutoffReason}</p>
                )}
                <p className="text-fm-muted">
                  Units: {overviewQuery.data.comparison.units} · Shared internal transfers:{' '}
                  <span className="font-mono font-bold text-fm-ink">
                    {overviewQuery.data.comparison.sharedInternalTransferCount}
                  </span>
                  {overviewQuery.data.comparison.truncatedHistory ? ' · History truncated at 150 txs' : ''}
                </p>
                {overviewQuery.data.comparison.dateRangeStart && (
                  <p className="font-mono text-[11px] text-fm-muted">
                    Activity range: {fmtDateTime(overviewQuery.data.comparison.dateRangeStart)} →{' '}
                    {fmtDateTime(overviewQuery.data.comparison.dateRangeEnd)}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
