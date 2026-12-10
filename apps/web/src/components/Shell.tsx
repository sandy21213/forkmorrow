'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { ForkmorrowLogo } from '@forkmorrow/ui';
import { Sun, Moon, Monitor, GitBranch, Clock, Home, Sparkles, User, Wallet } from 'lucide-react';
import { WalletConnectButton } from './WalletConnectButton';
import { SPRING_CHUNKY } from './MotionPrimitives';
import { SolanaBackdrop } from './Solana3DStage';
import { useTheme, type ThemePreference } from './ThemeProvider';
import { CoinGeckoAttribution } from './CoinGeckoAttribution';

const CONSUMER_NAV = [
  { href: '/app', label: 'Home', mobileLabel: 'Home', icon: Home, activeBg: 'bg-[#BDFF69]' },
  { href: '/app/wallets', label: 'Wallets', mobileLabel: 'Wallets', icon: Wallet, activeBg: 'bg-[#BDFF69]' },
  { href: '/app/time-machine', label: 'Time Machine', mobileLabel: 'Explore', icon: Clock, activeBg: 'bg-[#BDFF69]' },
  { href: '/app/multiverse', label: 'Multiverse', mobileLabel: 'Stories', icon: GitBranch, activeBg: 'bg-[#8C80FF]' },
  { href: '/app/replay', label: 'Replay', mobileLabel: 'Replay', icon: Sparkles, activeBg: 'bg-[#FF7657]' },
  { href: '/app/profile', label: 'Profile', mobileLabel: 'Profile', icon: User, activeBg: 'bg-[#BDFF69]' },
];

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];

export function ThemeToggle() {
  const { preference, effectiveTheme, setPreference } = useTheme();
  const cycleOrder: ThemePreference[] = ['system', 'light', 'dark'];
  const nextPref = cycleOrder[(cycleOrder.indexOf(preference) + 1) % cycleOrder.length] ?? 'light';
  const ActiveIcon = preference === 'system' ? Monitor : effectiveTheme === 'light' ? Sun : Moon;

  return (
    <>
      {/* Compact single-button cycle control on narrow mobile (< 640px) */}
      <button
        type="button"
        onClick={() => setPreference(nextPref)}
        aria-label={`Color theme: ${preference}. Switch to ${nextPref}`}
        data-testid="theme-cycle-mobile"
        className="sm:hidden inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-fm-divider bg-fm-elevated text-fm-ink hover:border-fm-focus focus-visible:outline focus-visible:outline-2 focus-visible:outline-fm-focus"
      >
        <ActiveIcon className="w-4 h-4" />
      </button>

      {/* Full 3-state switcher on sm+ */}
      <div
        role="group"
        aria-label="Color theme"
        className="hidden sm:inline-flex items-center rounded-xl border border-fm-divider bg-fm-elevated p-0.5 shrink-0"
      >
        {THEME_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = preference === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setPreference(opt.value)}
              aria-label={`${opt.label} theme`}
              aria-pressed={active}
              data-testid={`theme-${opt.value}`}
              className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-fm-ink text-fm-page'
                  : 'text-fm-muted hover:text-fm-ink'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

export function PublicNav() {
  return (
    <>
      <SolanaBackdrop />
      <header className="sticky top-0 z-40 border-b border-fm-divider bg-fm-page">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-2.5 sm:px-6 gap-1.5 sm:gap-2 min-w-0">
          <Link href="/" className="flex items-center gap-2 min-w-0 shrink">
            <ForkmorrowLogo className="w-7 h-7 sm:w-8 sm:h-8 shrink-0" />
            <span className="font-extrabold text-sm sm:text-base tracking-tight text-fm-ink truncate">Forkmorrow</span>
          </Link>
          <nav aria-label="Public navigation" className="hidden md:flex items-center gap-6 text-sm text-fm-muted">
            <Link href="/demo" className="hover:text-fm-ink transition-colors font-semibold">
              Example
            </Link>
            <Link href="/app/wallets" className="hover:text-fm-ink transition-colors font-semibold">
              Wallets
            </Link>
            <Link href="/app/time-machine" className="hover:text-fm-ink transition-colors font-semibold">
              Time Machine
            </Link>
            <Link href="/app/multiverse" className="hover:text-fm-ink transition-colors font-semibold">
              Multiverse
            </Link>
            <Link href="/methodology" className="hover:text-fm-ink transition-colors font-semibold">
              Methodology
            </Link>
          </nav>
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            <WalletConnectButton />
          </div>
        </div>
      </header>
    </>
  );
}

export function ConsumerShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen flex flex-col pb-20 md:pb-0 relative bg-fm-page text-fm-ink">
      <SolanaBackdrop />
      <header className="sticky top-0 z-40 border-b border-fm-divider bg-fm-page">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-2.5 sm:px-6 gap-1.5 sm:gap-2 min-w-0">
          <Link href="/" className="flex items-center gap-2 min-w-0 shrink">
            <ForkmorrowLogo className="w-7 h-7 shrink-0" />
            <span className="font-extrabold text-sm sm:text-base tracking-tight text-fm-ink truncate">Forkmorrow</span>
          </Link>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-1 rounded-xl border border-fm-divider bg-fm-panel p-1"
          >
            {CONSUMER_NAV.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === '/app' ? pathname === '/app' : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs lg:text-sm font-bold transition-colors ${
                    active ? 'text-[#080B10]' : 'text-fm-muted hover:text-fm-ink'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="consumerActiveTab"
                      transition={SPRING_CHUNKY}
                      className={`absolute inset-0 rounded-lg ${item.activeBg}`}
                    />
                  )}
                  <Icon className="w-4 h-4 relative z-10" />
                  <span className="relative z-10">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            <WalletConnectButton />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:py-8 sm:px-6 min-w-0">
        {children}
      </main>

      <footer className="border-t border-fm-divider py-6 text-center text-xs text-fm-muted">
        <div className="mx-auto max-w-7xl px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span className="flex flex-wrap items-center justify-center gap-2">
            <span>Forkmorrow · Read-only Solana multiverse.</span>
            <CoinGeckoAttribution variant="footer" />
          </span>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link href="/demo" className="hover:text-fm-ink">Example</Link>
            <Link href="/methodology" className="hover:text-fm-ink">Methodology</Link>
            <Link href="/supported-protocols" className="hover:text-fm-ink">Protocols</Link>
            <Link href="/privacy" className="hover:text-fm-ink">Privacy</Link>
            <Link href="/terms" className="hover:text-fm-ink">Terms</Link>
          </div>
        </div>
      </footer>

      {/* Labeled Mobile Bottom Navigation (320px–767px) */}
      <nav
        aria-label="Mobile Primary Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-50 border-t border-fm-divider bg-fm-page px-1 py-1.5"
      >
        <div className="grid grid-cols-6 gap-1">
          {CONSUMER_NAV.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/app' ? pathname === '/app' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center rounded-xl py-1.5 min-h-[46px] text-[10px] font-bold transition-colors ${
                  active ? 'bg-[#BDFF69] text-[#080B10]' : 'text-fm-muted hover:text-fm-ink'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5" />
                <span className="truncate max-w-full px-0.5">{item.mobileLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
