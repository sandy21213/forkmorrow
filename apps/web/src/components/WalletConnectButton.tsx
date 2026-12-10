'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import { WalletReadyState } from '@solana/wallet-adapter-base';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Wallet,
  CheckCircle2,
  Eye,
  LogOut,
  ShieldCheck,
  X,
  ChevronDown,
  Settings2,
  Sparkles,
  Unplug,
} from 'lucide-react';
import { SPRING_CHUNKY, SPRING_SMOOTH } from './MotionPrimitives';
import { formatShortWallet, useWalletWorkspace } from './WalletWorkspaceProvider';

function StateBadge({ state }: { state: 'DISCONNECTED' | 'CONNECTED' | 'VERIFIED' | 'WATCHING' }) {
  if (state === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[#143D00]/30 bg-[#BDFF69] px-1.5 py-0.5 text-[10px] font-bold text-[#080B10]">
        <ShieldCheck className="w-3 h-3" />
        Ownership verified
      </span>
    );
  }
  if (state === 'CONNECTED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[#8C80FF]/40 bg-[#8C80FF] px-1.5 py-0.5 text-[10px] font-bold text-[#080B10]">
        <CheckCircle2 className="w-3 h-3" />
        Connected
      </span>
    );
  }
  if (state === 'WATCHING') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-fm-divider bg-fm-elevated px-1.5 py-0.5 text-[10px] font-semibold text-fm-muted">
        <Eye className="w-3 h-3" />
        Watching
      </span>
    );
  }
  return null;
}

export function WalletConnectButton() {
  const router = useRouter();
  const { wallets: adapterWallets, connecting, select } = useWallet();
  const {
    session,
    wallets: workspaceWallets,
    viewedWallet,
    viewedAddress,
    viewedState,
    accountPrimaryAddress,
    activeSignerAddress,
    isSecondarySignerConnected,
    signerState,
    isModalOpen,
    openWalletPicker,
    closeWalletPicker,
    selectViewedWallet,
    watchAddress,
    signInWithConnectedWallet,
    disconnectWalletOnly,
    signOutOfForkmorrow,
    authError,
    clearAuthError,
    isBusy,
  } = useWalletWorkspace();

  const [menuOpen, setMenuOpen] = useState(false);
  const [watchInput, setWatchInput] = useState('');
  const [watchNickname, setWatchNickname] = useState('');
  const [watchStatus, setWatchStatus] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const detectedAdapters = adapterWallets.filter(
    (w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable,
  );

  // Escape & focus management for the accessible picker modal
  useEffect(() => {
    if (!isModalOpen) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeWalletPicker();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      prevFocused?.focus?.();
    };
  }, [isModalOpen, closeWalletPicker]);

  // Close dropdown on Escape or outside click
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    const onPointer = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onPointer);
    };
  }, [menuOpen]);

  const handleWatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = watchInput.trim();
    if (trimmed.length < 32 || trimmed.length > 64) {
      setWatchStatus('Enter a valid Solana address (32–44 characters).');
      return;
    }
    setWatchStatus(null);
    try {
      await watchAddress({ address: trimmed, nickname: watchNickname.trim() || undefined });
      setWatchInput('');
      setWatchNickname('');
      closeWalletPicker();
    } catch (err) {
      setWatchStatus(err instanceof Error ? err.message : 'Unable to watch address');
    }
  };

  const hasActiveContext = Boolean(viewedAddress || activeSignerAddress || session?.authenticated);

  const filteredWorkspaceWallets = workspaceWallets.filter((w) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (w.nickname ?? '').toLowerCase().includes(q) || w.address.toLowerCase().includes(q);
  });

  const buttonLabel = viewedWallet
    ? viewedWallet.nickname && viewedWallet.nickname !== formatShortWallet(viewedWallet.address)
      ? `${viewedWallet.nickname} · ${formatShortWallet(viewedWallet.address)}`
      : formatShortWallet(viewedWallet.address)
    : activeSignerAddress
      ? formatShortWallet(activeSignerAddress)
      : 'Wallets';

  return (
    <div className="relative shrink-0" ref={menuRef}>
      {!hasActiveContext ? (
        <motion.button
          type="button"
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.98 }}
          transition={SPRING_CHUNKY}
          onClick={openWalletPicker}
          data-testid="open-wallet-picker"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-fm-divider bg-[#BDFF69] px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-bold text-[#080B10] whitespace-nowrap hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-fm-focus"
        >
          <Wallet className="w-4 h-4 shrink-0" />
          <span>{connecting ? 'Connecting…' : 'Connect wallet'}</span>
        </motion.button>
      ) : (
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          data-testid="wallet-switcher-trigger"
          className="inline-flex min-h-[44px] max-w-[122px] sm:max-w-[240px] items-center gap-1.5 rounded-xl border border-fm-divider bg-fm-panel px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-semibold text-fm-ink hover:border-fm-focus focus-visible:outline focus-visible:outline-2 focus-visible:outline-fm-focus"
        >
          <span
            className={`h-2.5 w-2.5 rounded-full shrink-0 ${
              viewedState === 'VERIFIED'
                ? 'bg-[#BDFF69] border border-[#080B10]/30'
                : viewedState === 'CONNECTED'
                  ? 'bg-[#8C80FF]'
                  : 'bg-fm-muted'
            }`}
          />
          <span className="truncate">{buttonLabel}</span>
          <span className="hidden sm:inline-flex shrink-0">
            <StateBadge state={viewedState} />
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-fm-muted shrink-0" />
        </button>
      )}

      {/* Header Switcher Dropdown / Mobile Sheet */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={SPRING_SMOOTH}
            className="fixed inset-x-3 bottom-20 z-50 sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:mt-2 sm:w-80 rounded-2xl border border-fm-divider bg-fm-panel p-3.5 shadow-xl text-fm-ink"
          >
            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-fm-divider">
              <div className="space-y-1 min-w-0">
                <p className="text-[11px] font-semibold text-fm-muted">Active workspace roles</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StateBadge state={viewedState} />
                  {viewedAddress && (
                    <span className="font-mono text-xs text-fm-ink">
                      Viewing: {formatShortWallet(viewedAddress)}
                    </span>
                  )}
                </div>
                {accountPrimaryAddress && (
                  <p className="text-[11px] text-fm-muted font-mono">
                    Account: {formatShortWallet(accountPrimaryAddress)}
                  </p>
                )}
                <p className="text-[11px] text-fm-muted font-mono">
                  Active signer:{' '}
                  {activeSignerAddress
                    ? `${formatShortWallet(activeSignerAddress)}${isSecondarySignerConnected ? ' (secondary)' : ''}`
                    : 'No signer connected'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close wallet menu"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-fm-divider bg-fm-elevated text-fm-muted hover:text-fm-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Saved wallets switcher */}
            {workspaceWallets.length > 0 && (
              <div className="py-2.5 border-b border-fm-divider space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-fm-muted">Switch viewed wallet</span>
                  <span className="text-[11px] text-fm-muted">No signature needed</span>
                </div>
                {workspaceWallets.length > 4 && (
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by nickname or address"
                    className="w-full rounded-lg border border-fm-divider bg-fm-elevated px-2.5 py-1.5 text-xs text-fm-ink placeholder:text-fm-muted"
                  />
                )}
                <div className="max-h-44 overflow-y-auto space-y-1">
                  {filteredWorkspaceWallets.map((w) => {
                    const isSelected = w.address === viewedAddress;
                    return (
                      <button
                        key={`${w.network}:${w.address}`}
                        type="button"
                        onClick={() => {
                          selectViewedWallet(w.address);
                          setMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition-colors ${
                          isSelected
                            ? 'border-fm-focus bg-fm-selected font-bold text-fm-ink'
                            : 'border-transparent hover:border-fm-divider hover:bg-fm-elevated text-fm-ink'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate">{w.nickname}</div>
                          <div className="font-mono text-[11px] text-fm-muted">
                            {formatShortWallet(w.address)}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-md border border-fm-divider bg-fm-elevated px-1.5 py-0.5 text-[10px] font-semibold text-fm-muted">
                          {w.relationship === 'LINKED' ? 'Linked' : 'Watched'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Signer status & explicit verification */}
            {activeSignerAddress && signerState === 'CONNECTED' && (
              <div className="my-2.5 rounded-xl border border-fm-divider bg-fm-elevated p-2.5 space-y-2">
                <p className="text-xs font-semibold text-fm-ink">
                  Signer connected: <span className="font-mono">{formatShortWallet(activeSignerAddress)}</span>
                </p>
                <p className="text-[11px] leading-relaxed text-fm-muted">
                  Verify ownership with a one-time signature from{' '}
                  <span className="font-mono font-semibold text-fm-ink">
                    {formatShortWallet(activeSignerAddress)}
                  </span>{' '}
                  to save private timelines and link additional wallets. Exploring public history works without signing.
                </p>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void signInWithConnectedWallet()}
                  className="w-full min-h-[40px] rounded-xl bg-[#BDFF69] px-3 py-2 text-xs font-bold text-[#080B10] hover:opacity-95 disabled:opacity-50"
                >
                  {isBusy ? 'Waiting for signature…' : `Verify ${formatShortWallet(activeSignerAddress)}`}
                </button>
              </div>
            )}

            {authError && (
              <div className="my-2 rounded-xl border border-[#FF7657] bg-fm-elevated p-2 text-xs text-fm-ink">
                <p>{authError}</p>
                <button
                  type="button"
                  onClick={clearAuthError}
                  className="mt-1 text-[11px] font-semibold underline text-fm-muted"
                >
                  Dismiss
                </button>
              </div>
            )}

            <div className="pt-2 space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  openWalletPicker();
                }}
                className="w-full flex items-center gap-2 rounded-xl border border-fm-divider bg-fm-elevated px-3 py-2 text-xs font-semibold text-fm-ink hover:border-fm-focus"
              >
                <Wallet className="w-3.5 h-3.5" />
                Connect or watch another wallet
              </button>

              <Link
                href="/app/wallets"
                onClick={() => setMenuOpen(false)}
                className="w-full flex items-center gap-2 rounded-xl border border-fm-divider bg-fm-elevated px-3 py-2 text-xs font-semibold text-fm-ink hover:border-fm-focus"
              >
                <Settings2 className="w-3.5 h-3.5" />
                Manage wallets
              </Link>

              {activeSignerAddress && (
                <button
                  type="button"
                  onClick={() => {
                    void disconnectWalletOnly();
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 rounded-xl border border-fm-divider px-3 py-2 text-xs font-semibold text-fm-muted hover:text-fm-ink hover:bg-fm-elevated"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  Disconnect wallet ({formatShortWallet(activeSignerAddress)})
                </button>
              )}

              {session?.authenticated && (
                <button
                  type="button"
                  onClick={() => {
                    void signOutOfForkmorrow();
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 rounded-xl border border-[#FF7657]/50 px-3 py-2 text-xs font-semibold text-[#C24127] dark:text-[#FF7657] hover:bg-fm-elevated"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out of Forkmorrow
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Accessible 3-Path Wallet Picker Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeWalletPicker}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          >
            <motion.div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="wallet-picker-title"
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              transition={SPRING_CHUNKY}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-fm-divider bg-fm-panel p-5 text-fm-ink shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="wallet-picker-title" className="text-lg font-extrabold text-fm-ink">
                    Choose how to explore
                  </h2>
                  <p className="text-xs text-fm-muted mt-0.5">
                    Forkmorrow never sends transactions or spends funds.
                  </p>
                </div>
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={closeWalletPicker}
                  aria-label="Close dialog"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-fm-divider bg-fm-elevated text-fm-ink hover:border-fm-focus"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Path 1: Connect a wallet */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-bold text-fm-ink">1. Connect a wallet</h3>
                {detectedAdapters.length === 0 ? (
                  <div
                    data-testid="no-wallet-detected"
                    className="rounded-xl border border-fm-divider bg-fm-elevated p-3 text-xs text-fm-muted"
                  >
                    No compatible wallet detected in this browser. You can still watch any public address or try the demo below.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detectedAdapters.map((w) => (
                      <button
                        key={w.adapter.name}
                        type="button"
                        onClick={() => {
                          select(w.adapter.name);
                          closeWalletPicker();
                        }}
                        className="w-full min-h-[44px] flex items-center justify-between rounded-xl border border-fm-divider bg-fm-elevated px-3.5 py-2.5 text-sm font-semibold text-fm-ink hover:border-fm-focus"
                      >
                        <span className="flex items-center gap-2.5">
                          {w.adapter.icon && (
                            <img src={w.adapter.icon} alt="" className="w-5 h-5 rounded" />
                          )}
                          <span>{w.adapter.name}</span>
                        </span>
                        <span className="rounded-md bg-[#BDFF69] px-2 py-0.5 text-[11px] font-bold text-[#080B10]">
                          Ready
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* Path 2: Watch a public address */}
              <section className="space-y-2.5 border-t border-fm-divider pt-4">
                <div>
                  <h3 className="text-xs font-bold text-fm-ink">2. Watch a public address</h3>
                  <p className="text-[11px] text-fm-muted mt-0.5">
                    Read-only, no signature required. Saved in your {session?.authenticated ? 'account watchlist' : 'guest browser session'}.
                  </p>
                </div>
                <form onSubmit={handleWatchSubmit} className="space-y-2">
                  <input
                    type="text"
                    value={watchInput}
                    onChange={(e) => setWatchInput(e.target.value)}
                    placeholder="Paste a Solana public address"
                    aria-label="Solana public address to watch"
                    className="w-full min-h-[44px] rounded-xl border border-fm-divider bg-fm-elevated px-3 py-2 font-mono text-xs text-fm-ink placeholder:text-fm-muted"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={watchNickname}
                      onChange={(e) => setWatchNickname(e.target.value)}
                      placeholder="Optional nickname (e.g. Vault)"
                      aria-label="Optional wallet nickname"
                      className="flex-1 min-h-[44px] rounded-xl border border-fm-divider bg-fm-elevated px-3 py-2 text-xs text-fm-ink placeholder:text-fm-muted"
                    />
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="min-h-[44px] rounded-xl border border-fm-divider bg-fm-ink px-4 py-2 text-xs font-bold text-fm-page hover:opacity-90 disabled:opacity-50"
                    >
                      Watch
                    </button>
                  </div>
                  {watchStatus && (
                    <p className="text-xs text-[#C24127] dark:text-[#FF7657]">{watchStatus}</p>
                  )}
                </form>
              </section>

              {/* Path 3: Try the demo */}
              <section className="border-t border-fm-divider pt-4">
                <button
                  type="button"
                  onClick={() => {
                    closeWalletPicker();
                    router.push('/demo');
                  }}
                  className="w-full min-h-[44px] flex items-center justify-between rounded-xl border border-fm-divider bg-fm-elevated px-3.5 py-2.5 text-sm font-semibold text-fm-ink hover:border-fm-focus"
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#8C80FF]" />
                    <span>3. Try the demo</span>
                  </span>
                  <span className="text-xs text-fm-muted">No wallet needed →</span>
                </button>
              </section>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
