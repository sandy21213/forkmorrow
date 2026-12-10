'use client';

import React from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';

export const SPRING_CHUNKY = { type: 'spring' as const, stiffness: 420, damping: 26, mass: 0.8 };
export const SPRING_SMOOTH = { type: 'spring' as const, stiffness: 280, damping: 26 };

export function ChunkyButton({
  children,
  className = '',
  variant = 'primary',
  ...props
}: HTMLMotionProps<'button'> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'aurora' | 'pink';
}) {
  const styles =
    variant === 'primary'
      ? 'bg-[#BDFF69] text-[#080B10] border-2 border-[#080B10] shadow-[4px_4px_0_0_#080B10] hover:bg-[#CBFF85]'
      : variant === 'aurora'
        ? 'bg-[#8C80FF] text-[#080B10] border-2 border-[#080B10] shadow-[4px_4px_0_0_#080B10] hover:bg-[#9F95FF]'
        : variant === 'pink'
          ? 'bg-[#FF7657] text-[#080B10] border-2 border-[#080B10] shadow-[4px_4px_0_0_#080B10] hover:bg-[#FF8B70]'
          : variant === 'secondary'
            ? 'bg-[#EDEDE4] text-[#080B10] border-2 border-[#080B10] shadow-[4px_4px_0_0_#080B10] hover:bg-white'
            : 'bg-[#1A2029] text-[#EDEDE4] border border-[#2B3340] shadow-[3px_3px_0_0_#080B10] hover:border-[#BDFF69]';

  return (
    <motion.button
      whileHover={{ y: -1.5 }}
      whileTap={{ y: 1.5, scale: 0.98 }}
      transition={SPRING_CHUNKY}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-extrabold tracking-tight transition-colors disabled:opacity-50 disabled:pointer-events-none ${styles} ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  );
}

export function TactileCard({
  children,
  className = '',
  delay = 0,
  style,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  style?: React.CSSProperties;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...SPRING_SMOOTH, delay }}
      style={style}
      className={`rounded-2xl border border-[#2B3340] bg-[#1A2029] shadow-[4px_4px_0_0_#080B10] ${className}`}
    >
      {children}
    </motion.div>
  );
}

const KNOWN_TOKENS: Record<string, { symbol: string; name: string; color: string }> = {
  So11111111111111111111111111111111111111112: { symbol: 'SOL', name: 'Solana', color: 'text-[#63FF9D]' },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', name: 'USD Coin', color: 'text-[#75D7FF]' },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', name: 'Tether USD', color: 'text-[#63FF9D]' },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: 'BONK', name: 'Bonk', color: 'text-[#FFAA55]' },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: 'JUP', name: 'Jupiter', color: 'text-[#63FF9D]' },
};

export function formatTokenSymbol(mint: string): string {
  return KNOWN_TOKENS[mint]?.symbol ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

export function formatBaseAmount(amountBase: string, decimals: number): string {
  const num = Number(amountBase) / 10 ** decimals;
  if (Number.isNaN(num)) return amountBase;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (num >= 1) return num.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return num.toPrecision(4);
}

export function humanizeActionTitle(actionType: string, protocolSlug?: string): {
  title: string;
  subtitle: string;
  badgeColor: string;
} {
  switch (actionType) {
    case 'JUPITER_SWAP':
      return { title: 'Swapped tokens via Jupiter', subtitle: 'Routed DEX swap', badgeColor: 'bg-[#101018] text-[#63FF9D] border-[#63FF9D]' };
    case 'RAYDIUM_SWAP':
      return { title: 'Swapped tokens on Raydium', subtitle: 'AMM liquidity pool', badgeColor: 'bg-[#101018] text-[#AC8AFF] border-[#AC8AFF]' };
    case 'ORCA_SWAP':
      return { title: 'Swapped tokens on Orca', subtitle: 'Whirlpool concentrated liquidity', badgeColor: 'bg-[#101018] text-[#75D7FF] border-[#75D7FF]' };
    case 'METEORA_SWAP':
      return { title: 'Swapped tokens on Meteora', subtitle: 'Dynamic liquidity pool', badgeColor: 'bg-[#101018] text-[#FFAA55] border-[#FFAA55]' };
    case 'EXTERNAL_INFLOW':
    case 'EXTERNAL_INFLOW_SOL':
      return { title: 'Received funds into wallet', subtitle: 'External deposit (not trading profit)', badgeColor: 'bg-[#101018] text-[#63FF9D] border-[#63FF9D]' };
    case 'EXTERNAL_OUTFLOW':
      return { title: 'Sent funds out of wallet', subtitle: 'External transfer', badgeColor: 'bg-[#101018] text-[#FAF8F0] border-[#34354A]' };
    case 'FAILED_TRANSACTION':
      return { title: 'Transaction failed onchain', subtitle: 'Network fee paid, no tokens moved', badgeColor: 'bg-[#101018] text-[#FF6B6B] border-[#FF6B6B]' };
    default:
      return {
        title: protocolSlug && protocolSlug !== 'unknown-program' ? `Interacted with ${protocolSlug}` : 'Solana onchain interaction',
        subtitle: 'Verified onchain activity',
        badgeColor: 'bg-[#101018] text-[#B4B6C8] border-[#34354A]',
      };
  }
}

export function AnimatedHeading({
  words,
  className = '',
}: {
  words: Array<{ text: string; highlightBg?: string }>;
  className?: string;
}) {
  return (
    <span className={`inline-flex flex-wrap gap-x-2.5 gap-y-1.5 ${className}`}>
      {words.map((w, idx) => (
        <motion.span
          key={`${w.text}-${idx}`}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...SPRING_CHUNKY, delay: idx * 0.05 }}
          className={
            w.highlightBg
              ? `inline-block rounded-lg px-2.5 text-[#101018] ${w.highlightBg}`
              : 'inline-block'
          }
        >
          {w.text}
        </motion.span>
      ))}
    </span>
  );
}

export function StaggerSection({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={SPRING_SMOOTH}
      className={className}
    >
      {children}
    </motion.section>
  );
}
