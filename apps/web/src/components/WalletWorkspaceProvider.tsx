'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import bs58 from 'bs58';
import {
  deriveWalletRoles,
  type SignerState,
  type WalletViewState,
} from '@/lib/wallet-roles';

export type WalletRelationship = 'LINKED' | 'WATCHED';
export type { SignerState, WalletViewState };

export interface WorkspaceWallet {
  id: string;
  address: string;
  network: string;
  nickname: string | null;
  relationship: WalletRelationship;
  verifiedAt?: string;
}

interface SessionResponse {
  authenticated: boolean;
  guestActive?: boolean;
  user: {
    id: string;
    primaryWallet: string;
    displayName: string | null;
    role: string;
  } | null;
  linkedWallets?: Array<{
    address: string;
    network: string;
    nickname: string | null;
    verifiedAt: string;
  }>;
}

interface WorkspaceResponse {
  wallets: WorkspaceWallet[];
  primaryWalletAddress?: string | null;
  activeSignerAddress: string | null;
  authenticated: boolean;
  guestActive: boolean;
}

interface WalletWorkspaceContextValue {
  session: SessionResponse | undefined;
  workspace: WorkspaceResponse | undefined;
  wallets: WorkspaceWallet[];
  viewedWallet: WorkspaceWallet | null;
  viewedAddress: string | null;
  accountPrimaryAddress: string | null;
  activeSignerAddress: string | null;
  connectedSignerAddress: string | null;
  isSecondarySignerConnected: boolean;
  signerVerified: boolean;
  signerState: SignerState;
  viewedState: WalletViewState;
  isModalOpen: boolean;
  openWalletPicker: () => void;
  closeWalletPicker: () => void;
  selectViewedWallet: (address: string | null) => void;
  watchAddress: (input: { address: string; network?: string; nickname?: string }) => Promise<void>;
  unwatchAddress: (address: string, network?: string) => Promise<void>;
  linkConnectedWallet: (nickname?: string, network?: string) => Promise<void>;
  unlinkWallet: (address: string, network?: string) => Promise<void>;
  updateNickname: (address: string, nickname: string | null, network?: string) => Promise<void>;
  signInWithConnectedWallet: () => Promise<void>;
  disconnectWalletOnly: () => Promise<void>;
  signOutOfForkmorrow: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  authError: string | null;
  clearAuthError: () => void;
  isBusy: boolean;
}

const VIEWED_WALLET_STORAGE_KEY = 'forkmorrow.viewedWallet';
const WalletWorkspaceContext = createContext<WalletWorkspaceContextValue | null>(null);

export function formatShortWallet(address: string): string {
  if (address.length <= 10) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export function WalletWorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { publicKey, connected, signMessage, disconnect } = useWallet();
  const queryClient = useQueryClient();
  const connectedSignerAddress = publicKey?.toBase58() ?? null;

  const [viewedAddress, setViewedAddress] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const previousConnectedRef = useRef<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEWED_WALLET_STORAGE_KEY);
      if (saved) setViewedAddress(saved);
    } catch {
      // ignore storage failure
    }
  }, []);

  const sessionQuery = useQuery<SessionResponse>({
    queryKey: ['auth-session'],
    queryFn: async () => {
      const res = await fetch('/api/v1/auth/session', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to check session');
      return res.json();
    },
    staleTime: 15_000,
  });

  const workspaceQuery = useQuery<WorkspaceResponse>({
    queryKey: ['wallet-workspace'],
    queryFn: async () => {
      const res = await fetch('/api/v1/wallets/workspace', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load wallet workspace');
      return res.json();
    },
    staleTime: 15_000,
  });

  const refreshWorkspace = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['auth-session'] }),
      queryClient.invalidateQueries({ queryKey: ['wallet-workspace'] }),
      queryClient.invalidateQueries({ queryKey: ['wallet-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['universes'] }),
    ]);
  }, [queryClient]);

  // Recover cleanly when extension account changes: never show the previous account's verified state as the new signer's state
  useEffect(() => {
    const prev = previousConnectedRef.current;
    previousConnectedRef.current = connectedSignerAddress;
    if (prev && connectedSignerAddress && prev !== connectedSignerAddress) {
      setAuthError(null);
      void queryClient.invalidateQueries({ queryKey: ['auth-session'] });
      void queryClient.invalidateQueries({ queryKey: ['wallet-workspace'] });
    }
  }, [connectedSignerAddress, queryClient]);

  const wallets = useMemo<WorkspaceWallet[]>(() => {
    return workspaceQuery.data?.wallets ?? [];
  }, [workspaceQuery.data?.wallets]);

  const selectViewedWallet = useCallback(
    (address: string | null) => {
      setViewedAddress(address);
      try {
        if (address) {
          window.localStorage.setItem(VIEWED_WALLET_STORAGE_KEY, address);
        } else {
          window.localStorage.removeItem(VIEWED_WALLET_STORAGE_KEY);
        }
      } catch {
        // ignore storage error
      }
      void queryClient.invalidateQueries({ queryKey: ['universes'] });
    },
    [queryClient],
  );

  const linkedAddresses = useMemo(() => {
    const set = new Set<string>();
    if (sessionQuery.data?.user?.primaryWallet) set.add(sessionQuery.data.user.primaryWallet);
    for (const w of sessionQuery.data?.linkedWallets ?? []) set.add(w.address);
    for (const w of wallets) {
      if (w.relationship === 'LINKED') set.add(w.address);
    }
    return set;
  }, [sessionQuery.data, wallets]);

  const roles = useMemo(
    () =>
      deriveWalletRoles({
        authenticated: Boolean(sessionQuery.data?.authenticated),
        accountPrimaryAddress: sessionQuery.data?.user?.primaryWallet ?? null,
        linkedAddresses,
        connected,
        connectedSignerAddress,
        explicitViewedAddress: viewedAddress,
        workspaceAddresses: wallets.map((w) => w.address),
      }),
    [
      sessionQuery.data?.authenticated,
      sessionQuery.data?.user?.primaryWallet,
      linkedAddresses,
      connected,
      connectedSignerAddress,
      viewedAddress,
      wallets,
    ],
  );

  const resolvedViewedAddress = roles.viewedAddress;

  const viewedWallet = useMemo<WorkspaceWallet | null>(() => {
    if (!resolvedViewedAddress) return null;
    const match = wallets.find((w) => w.address === resolvedViewedAddress);
    if (match) return match;
    if (roles.activeSignerAddress && resolvedViewedAddress === roles.activeSignerAddress) {
      return {
        id: 'connected-signer',
        address: roles.activeSignerAddress,
        network: 'mainnet-beta',
        nickname: null,
        relationship: 'WATCHED',
      };
    }
    return {
      id: 'ad-hoc-watch',
      address: resolvedViewedAddress,
      network: 'mainnet-beta',
      nickname: null,
      relationship: 'WATCHED',
    };
  }, [resolvedViewedAddress, wallets, roles.activeSignerAddress]);

  const signerVerified = roles.signerVerified;
  const signerState = roles.signerState;
  const viewedState = roles.viewedState;

  const signInWithConnectedWallet = useCallback(async () => {
    if (!connectedSignerAddress) {
      setAuthError('Connect a wallet first before signing in.');
      return;
    }
    if (!signMessage) {
      setAuthError('This wallet does not support message signing. You can still watch any public address.');
      return;
    }
    setIsBusy(true);
    setAuthError(null);
    try {
      const challengeRes = await fetch('/api/v1/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ address: connectedSignerAddress }),
      });
      const challengeData = await challengeRes.json();
      if (!challengeRes.ok) {
        throw new Error(challengeData.error || 'Failed to request verification challenge');
      }
      const messageBytes = new TextEncoder().encode(challengeData.message);
      const signatureBytes = await signMessage(messageBytes);
      const signature = bs58.encode(signatureBytes);

      const verifyRes = await fetch('/api/v1/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          address: connectedSignerAddress,
          nonce: challengeData.nonce,
          signature,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) {
        throw new Error(verifyData.error || 'Signature verification failed');
      }
      selectViewedWallet(connectedSignerAddress);
      await refreshWorkspace();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Verification cancelled or failed';
      setAuthError(
        msg.toLowerCase().includes('reject') || msg.toLowerCase().includes('cancel')
          ? 'Signature request was cancelled. Your wallet remains connected in read-only mode.'
          : msg,
      );
    } finally {
      setIsBusy(false);
    }
  }, [connectedSignerAddress, signMessage, selectViewedWallet, refreshWorkspace]);

  const linkConnectedWallet = useCallback(
    async (nickname?: string, network = 'mainnet-beta') => {
      if (!sessionQuery.data?.authenticated) {
        setAuthError('Sign in to your Forkmorrow account before linking another wallet.');
        return;
      }
      if (!connectedSignerAddress) {
        setAuthError('Connect the wallet you want to link in your extension first.');
        return;
      }
      if (!signMessage) {
        setAuthError('This wallet does not support message signing.');
        return;
      }
      setIsBusy(true);
      setAuthError(null);
      try {
        const challengeRes = await fetch('/api/v1/wallets/link/challenge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ address: connectedSignerAddress, network }),
        });
        const challengeData = await challengeRes.json();
        if (!challengeRes.ok) {
          throw new Error(challengeData.error || 'Unable to start wallet link');
        }
        const messageBytes = new TextEncoder().encode(challengeData.message);
        const signatureBytes = await signMessage(messageBytes);
        const signature = bs58.encode(signatureBytes);

        const verifyRes = await fetch('/api/v1/wallets/link/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            address: connectedSignerAddress,
            network,
            nonce: challengeData.nonce,
            signature,
            nickname: nickname?.trim() || undefined,
          }),
        });
        const verifyData = await verifyRes.json();
        if (!verifyRes.ok) {
          throw new Error(verifyData.error || 'Could not link wallet');
        }
        selectViewedWallet(connectedSignerAddress);
        await refreshWorkspace();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Linking cancelled or failed';
        setAuthError(
          msg.toLowerCase().includes('reject') || msg.toLowerCase().includes('cancel')
            ? 'Link signature was cancelled. Your existing Forkmorrow account was not changed.'
            : msg,
        );
      } finally {
        setIsBusy(false);
      }
    },
    [sessionQuery.data?.authenticated, connectedSignerAddress, signMessage, selectViewedWallet, refreshWorkspace],
  );

  const watchAddress = useCallback(
    async (input: { address: string; network?: string; nickname?: string }) => {
      setIsBusy(true);
      setAuthError(null);
      try {
        const res = await fetch('/api/v1/wallets/watch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            address: input.address.trim(),
            network: input.network ?? 'mainnet-beta',
            nickname: input.nickname?.trim() || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not watch address');
        selectViewedWallet(data.wallet.address);
        await refreshWorkspace();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Could not watch address');
        throw err;
      } finally {
        setIsBusy(false);
      }
    },
    [selectViewedWallet, refreshWorkspace],
  );

  const unwatchAddress = useCallback(
    async (address: string, network = 'mainnet-beta') => {
      setIsBusy(true);
      setAuthError(null);
      try {
        const res = await fetch(
          `/api/v1/wallets/watch/${encodeURIComponent(address)}?network=${encodeURIComponent(network)}`,
          { method: 'DELETE', credentials: 'include' },
        );
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to remove watched address');
        }
        if (viewedAddress === address) {
          selectViewedWallet(sessionQuery.data?.user?.primaryWallet ?? null);
        }
        await refreshWorkspace();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to remove watched address');
      } finally {
        setIsBusy(false);
      }
    },
    [viewedAddress, selectViewedWallet, sessionQuery.data?.user?.primaryWallet, refreshWorkspace],
  );

  const unlinkWallet = useCallback(
    async (address: string, network = 'mainnet-beta') => {
      setIsBusy(true);
      setAuthError(null);
      try {
        const res = await fetch(
          `/api/v1/wallets/link/${encodeURIComponent(address)}?network=${encodeURIComponent(network)}`,
          { method: 'DELETE', credentials: 'include' },
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to unlink wallet');
        if (viewedAddress === address) {
          selectViewedWallet(sessionQuery.data?.user?.primaryWallet ?? null);
        }
        await refreshWorkspace();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to unlink wallet');
      } finally {
        setIsBusy(false);
      }
    },
    [viewedAddress, selectViewedWallet, sessionQuery.data?.user?.primaryWallet, refreshWorkspace],
  );

  const updateNickname = useCallback(
    async (address: string, nickname: string | null, network = 'mainnet-beta') => {
      setIsBusy(true);
      setAuthError(null);
      try {
        const res = await fetch(`/api/v1/wallets/${encodeURIComponent(address)}/nickname`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ nickname, network }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update nickname');
        await refreshWorkspace();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to update nickname');
      } finally {
        setIsBusy(false);
      }
    },
    [refreshWorkspace],
  );

  const disconnectWalletOnly = useCallback(async () => {
    setAuthError(null);
    await disconnect();
  }, [disconnect]);

  const signOutOfForkmorrow = useCallback(async () => {
    setIsBusy(true);
    setAuthError(null);
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'include' });
      selectViewedWallet(null);
      await refreshWorkspace();
    } finally {
      setIsBusy(false);
    }
  }, [selectViewedWallet, refreshWorkspace]);

  const value = useMemo<WalletWorkspaceContextValue>(
    () => ({
      session: sessionQuery.data,
      workspace: workspaceQuery.data,
      wallets,
      viewedWallet,
      viewedAddress: resolvedViewedAddress,
      accountPrimaryAddress: roles.accountPrimaryAddress,
      activeSignerAddress: roles.activeSignerAddress,
      connectedSignerAddress: roles.activeSignerAddress,
      isSecondarySignerConnected: roles.isSecondarySignerConnected,
      signerVerified,
      signerState,
      viewedState,
      isModalOpen,
      openWalletPicker: () => setIsModalOpen(true),
      closeWalletPicker: () => setIsModalOpen(false),
      selectViewedWallet,
      watchAddress,
      unwatchAddress,
      linkConnectedWallet,
      unlinkWallet,
      updateNickname,
      signInWithConnectedWallet,
      disconnectWalletOnly,
      signOutOfForkmorrow,
      refreshWorkspace,
      authError,
      clearAuthError: () => setAuthError(null),
      isBusy,
    }),
    [
      sessionQuery.data,
      workspaceQuery.data,
      wallets,
      viewedWallet,
      resolvedViewedAddress,
      roles.accountPrimaryAddress,
      roles.activeSignerAddress,
      roles.isSecondarySignerConnected,
      signerVerified,
      signerState,
      viewedState,
      isModalOpen,
      selectViewedWallet,
      watchAddress,
      unwatchAddress,
      linkConnectedWallet,
      unlinkWallet,
      updateNickname,
      signInWithConnectedWallet,
      disconnectWalletOnly,
      signOutOfForkmorrow,
      refreshWorkspace,
      authError,
      isBusy,
    ],
  );

  return (
    <WalletWorkspaceContext.Provider value={value}>{children}</WalletWorkspaceContext.Provider>
  );
}

export function useWalletWorkspace(): WalletWorkspaceContextValue {
  const ctx = useContext(WalletWorkspaceContext);
  if (!ctx) {
    throw new Error('useWalletWorkspace must be used inside WalletWorkspaceProvider');
  }
  return ctx;
}
