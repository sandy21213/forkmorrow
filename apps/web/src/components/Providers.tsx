'use client';

import React, { useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { ThemeProvider } from './ThemeProvider';
import { WalletWorkspaceProvider } from './WalletWorkspaceProvider';

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
          },
        },
      })
  );

  const endpoint = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  // Empty array enables automatic Solana Wallet Standard discovery (Phantom, Solflare, Backpack, etc.)
  const wallets = useMemo(() => [], []);

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <WalletWorkspaceProvider>
              <MotionConfig reducedMotion="user">{children}</MotionConfig>
            </WalletWorkspaceProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
