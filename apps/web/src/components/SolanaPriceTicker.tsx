'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { TrendingDown, TrendingUp } from 'lucide-react';

interface TickerToken {
  symbol: string;
  mint: string;
  color: string;
  priceUsd: number;
  change24h: number;
}

const FALLBACK_TOKENS: TickerToken[] = [
  { symbol: 'SOL', mint: 'So11111111111111111111111111111111111111112', color: '#63FF9D', priceUsd: 178.42, change24h: 4.18 },
  { symbol: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', color: '#AC8AFF', priceUsd: 1.08, change24h: 6.42 },
  { symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', color: '#FFAA55', priceUsd: 0.000031, change24h: -2.14 },
  { symbol: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', color: '#FF579E', priceUsd: 2.34, change24h: 3.75 },
  { symbol: 'PYTH', mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', color: '#75D7FF', priceUsd: 0.44, change24h: 1.95 },
  { symbol: 'RAY', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', color: '#C8FF57', priceUsd: 4.82, change24h: 5.11 },
  { symbol: 'USDC', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', color: '#75D7FF', priceUsd: 1.0, change24h: 0.01 },
];

function formatTickerPrice(p: number): string {
  if (p < 0.001) return `$${p.toFixed(6)}`;
  if (p < 1) return `$${p.toFixed(3)}`;
  return `$${p.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function SolanaPriceTicker() {
  const { data } = useQuery<{ source?: string; tokens?: TickerToken[] }>({
    queryKey: ['solana-ticker'],
    queryFn: async () => {
      const res = await fetch('/api/v1/market/solana-ticker');
      if (!res.ok) return { tokens: FALLBACK_TOKENS };
      return res.json();
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
  });

  const tokens = data?.tokens && data.tokens.length > 0 ? data.tokens : FALLBACK_TOKENS;
  const doubled = [...tokens, ...tokens];

  return (
    <div
      aria-label="Solana token price ticker"
      className="fm-marquee-wrap border-b-2 border-[#34354A] bg-[#1C1C2A] overflow-hidden py-1.5 select-none"
    >
      <div className="fm-marquee-track items-center gap-6 px-4">
        {doubled.map((t, idx) => {
          const isUp = t.change24h >= 0;
          return (
            <div
              key={`${t.symbol}-${idx}`}
              className="inline-flex items-center gap-2 shrink-0 text-xs font-mono tabular-nums"
            >
              <span
                style={{ backgroundColor: t.color }}
                className="h-2.5 w-2.5 rounded-full shrink-0"
              />
              <span className="font-extrabold text-[#FAF8F0]">{t.symbol}</span>
              <span className="text-[#FAF8F0] font-semibold">{formatTickerPrice(t.priceUsd)}</span>
              <span
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                  isUp
                    ? 'bg-[#63FF9D] text-[#101018]'
                    : 'bg-[#FF6B6B] text-[#101018]'
                }`}
              >
                {isUp ? (
                  <TrendingUp className="w-2.5 h-2.5" />
                ) : (
                  <TrendingDown className="w-2.5 h-2.5" />
                )}
                {isUp ? '+' : ''}
                {t.change24h.toFixed(2)}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
