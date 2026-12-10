import { describe, it, expect } from 'vitest';
import { ProtocolAdapterRegistry, SOL_MINT } from '@forkmorrow/protocol-adapters';
import { resolveForkStartingState } from '@forkmorrow/reconstruction';
import {
  HeliusArchivalProvider,
  type RawSolanaTransaction,
  type SolanaArchivalProvider,
  type TransactionPageOptions,
} from '@forkmorrow/solana';
import { runCounterfactualSimulation } from '@forkmorrow/simulation';
import {
  resolveEffectivePrivacy,
  serializeUniverseResponse,
  type CallerIdentity,
} from '../../../apps/api/dist/helpers.js';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USER_WALLET = 'User1111111111111111111111111111111111111111';

describe('Starting State Resolution, Unattributable Multi-Swap & Shared Title/ID Privacy', () => {
  it('1. Establishes opening balance directly from transaction preBalances & preTokenBalances without extra backfill', async () => {
    const swapTx: RawSolanaTransaction = {
      signature: 'PreBalSwapSig11111111111111111111111111111111',
      slot: 265000010,
      txIndex: 0,
      blockTime: 1710010000,
      succeeded: true,
      err: null,
      feeLamports: '10000',
      computeUnitsConsumed: 25000,
      version: 0,
      sourceProvider: 'helius',
      accountKeys: [
        { pubkey: USER_WALLET, signer: true, writable: true },
        { pubkey: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', signer: false, writable: false },
      ],
      preBalances: ['15000000000', '0'],
      postBalances: ['4999990000', '0'],
      preTokenBalances: [],
      postTokenBalances: [
        {
          accountIndex: 0,
          mint: BONK_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '5200000000000', decimals: 5, uiAmountString: '52000000' },
        },
      ],
      instructions: [{ programIdIndex: 1, accounts: [0], data: '' }],
      innerInstructions: [],
      logMessages: [],
    };

    const res = await resolveForkStartingState({
      walletAddress: USER_WALLET,
      initialTransactions: [swapTx],
      targetSignature: swapTx.signature,
    });

    expect(res.ok).toBe(true);
    expect(res.startingStateSource).toBe('TX_PRE_BALANCES');
    expect(res.startingBalances[SOL_MINT]).toBe('15000000000');
  });

  it('2. Detects repeated provider cursor and stops bounded backfill without infinite scrolling', async () => {
    const txNoPreSol: RawSolanaTransaction = {
      signature: 'NoPreSolSig1111111111111111111111111111111111',
      slot: 265000020,
      txIndex: 0,
      blockTime: 1710010100,
      succeeded: true,
      err: null,
      feeLamports: '10000',
      computeUnitsConsumed: 25000,
      version: 0,
      sourceProvider: 'helius',
      accountKeys: [
        { pubkey: USER_WALLET, signer: true, writable: true },
        { pubkey: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', signer: false, writable: false },
      ],
      preBalances: ['0', '0'],
      postBalances: ['0', '0'],
      preTokenBalances: [
        {
          accountIndex: 0,
          mint: USDC_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '100000000', decimals: 6, uiAmountString: '100' },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 0,
          mint: USDC_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '0', decimals: 6, uiAmountString: '0' },
        },
      ],
      instructions: [{ programIdIndex: 1, accounts: [0], data: '' }],
      innerInstructions: [],
      logMessages: [],
    };

    const stuckProvider: SolanaArchivalProvider = {
      name: 'stuck-mock',
      getCapabilities: async () => ({
        providerName: 'stuck-mock',
        supportsFullHistoryPagination: true,
        supportsAtaDiscovery: true,
        supportsHistoricalAccountState: false,
        supportsHistoricalProgramBinaries: false,
        supportsHistoricalExecution: false,
        supportsParsedTransactions: true,
        supportsToken2022: true,
        supportsVersionedTransactions: true,
        supportsExactSlotOrdering: true,
        supportsArchivalLookup: false,
        earliestAvailableSlot: null,
        latestAvailableSlot: null,
        notes: [],
      }),
      discoverWalletAccounts: async (addr) => ({
        walletAddress: addr,
        network: 'mainnet-beta',
        discoveredAt: new Date().toISOString(),
        solLamports: '0',
        tokenAccounts: [],
        stakeAccounts: [],
      }),
      fetchTransactions: async () => ({
        transactions: [],
        hasMore: true,
        nextCursor: 'STUCK_CURSOR_1',
        sourceProvider: 'stuck-mock',
      }),
      fetchTransactionBySignature: async () => null,
    };

    const res = await resolveForkStartingState({
      walletAddress: USER_WALLET,
      initialTransactions: [txNoPreSol],
      targetSignature: txNoPreSol.signature,
      knownCheckpointBalances: { [SOL_MINT]: '1000000000' }, // Missing USDC opening balance -> triggers backfill
      knownCheckpointSlot: 265000020,
      archivalProvider: stuckProvider,
      maxBackfillPages: 3,
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('REPEATED_PROVIDER_CURSOR');
    expect(res.coveredWindow.backfillPagesFetched).toBeLessThanOrEqual(3);
  });

  it('3. Unattributable multi-swap never double-counts whole-transaction net deltas and stops without backfill', async () => {
    const sig = 'UnattrMultiSwapSig111111111111111111111111111';
    const tx: RawSolanaTransaction = {
      signature: sig,
      slot: 266000000,
      txIndex: 0,
      blockTime: 1710020000,
      succeeded: true,
      err: null,
      feeLamports: '10000',
      computeUnitsConsumed: 35000,
      version: 0,
      sourceProvider: 'helius',
      accountKeys: [
        { pubkey: USER_WALLET, signer: true, writable: true },
        { pubkey: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', signer: false, writable: false },
        { pubkey: '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', signer: false, writable: false },
      ],
      preBalances: ['15000000000', '0', '0'],
      postBalances: ['4999990000', '0', '0'],
      preTokenBalances: [],
      postTokenBalances: [
        {
          accountIndex: 0,
          mint: BONK_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '5200000000000', decimals: 5, uiAmountString: '52000000' },
        },
      ],
      // Two swap instructions with NO per-instruction parsed amounts or innerInstructions
      instructions: [
        { programIdIndex: 1, accounts: [0], data: '' },
        { programIdIndex: 2, accounts: [0], data: '' },
      ],
      innerInstructions: [],
      logMessages: [],
    };

    const registry = new ProtocolAdapterRegistry();
    const decoded = registry.decodeTransaction(tx, USER_WALLET);
    expect(decoded).toHaveLength(2);
    expect(decoded[0]?.attributionStatus).toBe('UNATTRIBUTABLE_MULTI_SWAP');
    expect(decoded[0]?.deltas).toEqual([]);
    expect(decoded[1]?.isSupportedForCounterfactual).toBe(false);
    expect(decoded[0]?.unsupportedReason).toBe(
      'The transaction contains two swaps, but the available records do not identify the amounts for each swap.'
    );

    // Resolving starting state for an unattributable event must fail immediately with UNSUPPORTED_ATTRIBUTION & 0 backfill
    const res = await resolveForkStartingState({
      walletAddress: USER_WALLET,
      initialTransactions: [tx],
      targetEventIdentity: `${sig}:1:-1`,
    });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('UNSUPPORTED_ATTRIBUTION');
    expect(res.coveredWindow.backfillPagesFetched).toBe(0);
  });

  it('4. Strips userId, guestSessionId, and sensitive titles from shared/derived recipient responses', () => {
    const anon: CallerIdentity = { userId: null, guestSessionId: null, role: 'GUEST', primaryWallet: null };
    const u = {
      id: 'u-priv-1',
      name: 'My 15 SOL experiment',
      description: 'Testing 10 SOL swap',
      isPublic: true,
      isIllustrative: false,
      userId: 'internal-user-123',
      guestSessionId: 'internal-guest-456',
      wallet: { id: 'w-1', address: USER_WALLET, network: 'mainnet-beta' },
      branches: [
        { id: 'b-1', name: '15 SOL Baseline', isBaseline: true, events: [] },
        { id: 'b-2', name: '26M BONK Alt', isBaseline: false, events: [] },
      ],
    };

    const policy = resolveEffectivePrivacy(u, { hideAddressesOnShare: true, hideBalancesOnShare: true }, anon);
    const out = serializeUniverseResponse(u, policy) as Record<string, unknown>;
    expect(out.userId).toBeUndefined();
    expect(out.guestSessionId).toBeUndefined();
    expect(out.isOwner).toBe(false);
    expect(out.name).toBe('Shared Solana Timeline');
    const branches = out.branches as Array<{ name: string }>;
    expect(branches[0]?.name).toBe('Original Shared Branch');
    expect(branches[1]?.name).toBe('Shared Branch #2');
  });

  it('5. Recovers missing opening balance across 2 backward pages using beforeSignature/maxSlot and onProgress', async () => {
    const earlierWindowTx: RawSolanaTransaction = {
      signature: 'EarlierWindowTx1111111111111111111111111111111',
      slot: 265000025,
      txIndex: 0,
      blockTime: 1710010150,
      succeeded: true,
      err: null,
      feeLamports: '5000',
      computeUnitsConsumed: 15000,
      version: 0,
      sourceProvider: 'helius',
      accountKeys: [
        { pubkey: USER_WALLET, signer: true, writable: true },
      ],
      preBalances: ['5000000000'],
      postBalances: ['4999995000'],
      // Touches only SOL; does NOT establish USDC opening balance for selectedTx
      preTokenBalances: [],
      postTokenBalances: [],
      instructions: [],
      innerInstructions: [],
      logMessages: [],
    };

    const selectedTx: RawSolanaTransaction = {
      signature: 'SelectedSwapSig111111111111111111111111111111',
      slot: 265000030,
      txIndex: 0,
      blockTime: 1710010200,
      succeeded: true,
      err: null,
      feeLamports: '10000',
      computeUnitsConsumed: 25000,
      version: 0,
      sourceProvider: 'helius',
      accountKeys: [
        { pubkey: USER_WALLET, signer: true, writable: true },
        { pubkey: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', signer: false, writable: false },
      ],
      preBalances: ['4999995000', '0'],
      postBalances: ['4999985000', '0'],
      preTokenBalances: [
        {
          accountIndex: 0,
          mint: USDC_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '100000000', decimals: 6, uiAmountString: '100' },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 0,
          mint: BONK_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '1000000', decimals: 5, uiAmountString: '10' },
        },
      ],
      instructions: [{ programIdIndex: 1, accounts: [0], data: '' }],
      innerInstructions: [],
      logMessages: [],
    };

    const page1Tx: RawSolanaTransaction = {
      ...earlierWindowTx,
      signature: 'Page1TxSig11111111111111111111111111111111111',
      slot: 265000020,
    };

    const page2Tx: RawSolanaTransaction = {
      ...earlierWindowTx,
      signature: 'Page2TxSig11111111111111111111111111111111111',
      slot: 265000010,
      preBalances: ['5000005000'],
      postBalances: ['5000000000'],
      preTokenBalances: [
        {
          accountIndex: 0,
          mint: USDC_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '100000000', decimals: 6, uiAmountString: '100' },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 0,
          mint: USDC_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '100000000', decimals: 6, uiAmountString: '100' },
        },
      ],
    };

    const recordedOptions: TransactionPageOptions[] = [];
    const progressEvents: Array<{ stage: string; pagesChecked: number; txCount: number }> = [];

    const mockProvider: SolanaArchivalProvider = {
      name: 'mock-helius',
      async getCapabilities() {
        return {
          providerName: 'mock-helius',
          supportsFullHistoryPagination: true,
          supportsAtaDiscovery: true,
          supportsHistoricalAccountState: false,
          supportsHistoricalProgramBinaries: false,
          supportsHistoricalExecution: false,
          earliestAvailableSlot: 1,
          latestAvailableSlot: 300000000,
          notes: [],
        };
      },
      async discoverWalletAccounts() {
        throw new Error('not needed');
      },
      async fetchTransactions(_wallet, opts = {}) {
        recordedOptions.push(opts);
        if (recordedOptions.length === 1) {
          return {
            transactions: [page1Tx],
            nextCursor: 'helius-cursor-page-2',
            hasMore: true,
            sourceProvider: 'mock-helius',
          };
        }
        return {
          transactions: [page2Tx],
          nextCursor: undefined,
          hasMore: false,
          sourceProvider: 'mock-helius',
        };
      },
      async fetchTransactionBySignature() {
        return null;
      },
    };

    const res = await resolveForkStartingState({
      walletAddress: USER_WALLET,
      initialTransactions: [earlierWindowTx, selectedTx],
      targetSignature: selectedTx.signature,
      // Stale checkpoint with a slot gap must NOT mask missing pre-balances
      knownCheckpointBalances: { [SOL_MINT]: '999' },
      knownCheckpointSlot: 265000000,
      archivalProvider: mockProvider,
      onProgress: (info) => {
        progressEvents.push(info);
      },
    });

    expect(res.ok).toBe(true);
    expect(res.startingStateSource).toBe('BACKFILLED_HISTORY');
    expect(res.coveredWindow.backfillPagesFetched).toBe(2);
    expect(res.startingBalances[USDC_MINT]).toBe('100000000');
    expect(progressEvents).toHaveLength(2);
    expect(recordedOptions[0]?.cursorToken).toBeUndefined();
    expect(recordedOptions[0]?.beforeSignature).toBe(earlierWindowTx.signature);
    expect(recordedOptions[0]?.maxSlot).toBe(earlierWindowTx.slot);
    expect(recordedOptions[1]?.cursorToken).toBe('helius-cursor-page-2');
  });

  it('6. HeliusArchivalProvider strips Helius cursorToken when falling back to StandardRpcArchivalProvider', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'Method not found' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    try {
      const helius = new HeliusArchivalProvider('https://helius.invalid', 'mainnet-beta');
      let capturedOpts: TransactionPageOptions | undefined;
      (helius as unknown as { fallback: SolanaArchivalProvider }).fallback = {
        name: 'solana-standard-rpc',
        async getCapabilities() {
          throw new Error('not used');
        },
        async discoverWalletAccounts() {
          throw new Error('not used');
        },
        async fetchTransactions(_w, opts = {}) {
          capturedOpts = opts;
          return { transactions: [], hasMore: false, sourceProvider: 'solana-standard-rpc' };
        },
        async fetchTransactionBySignature() {
          return null;
        },
      };

      await helius.fetchTransactions(USER_WALLET, {
        cursorToken: 'helius-opaque-pagination-token',
        beforeSignature: 'SomeSig111111111111111111111111111111111111111',
        limit: 10,
      });

      expect(capturedOpts?.cursorToken).toBeUndefined();
      expect(capturedOpts?.beforeSignature).toBe('SomeSig111111111111111111111111111111111111111');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('7. Counterfactual simulation identifies firstAffectedDownstreamEventId and dependencies', () => {
    const sim = runCounterfactualSimulation({
      walletAddress: USER_WALLET,
      network: 'mainnet-beta',
      initialBalances: { [USDC_MINT]: '100000000', [SOL_MINT]: '1000000000' },
      baselineEvents: [
        {
          id: 'ev-0',
          sequenceIndex: 0,
          slot: 100,
          blockTime: 1710000000,
          signature: 'Sig0',
          succeeded: true,
          actionType: 'SWAP',
          protocolSlug: 'jupiter',
          isExternalFlow: false,
          inputs: { [USDC_MINT]: '100000000' },
          outputs: { [BONK_MINT]: '5000000' },
          feeLamports: '5000',
          decimalsByMint: { [SOL_MINT]: 9, [USDC_MINT]: 6, [BONK_MINT]: 5 },
          notes: 'Buy BONK',
        },
        {
          id: 'ev-1',
          sequenceIndex: 1,
          slot: 101,
          blockTime: 1710000100,
          signature: 'Sig1',
          succeeded: true,
          actionType: 'SWAP',
          protocolSlug: 'jupiter',
          isExternalFlow: false,
          inputs: { [BONK_MINT]: '5000000' },
          outputs: { [SOL_MINT]: '2000000000' },
          feeLamports: '5000',
          decimalsByMint: { [SOL_MINT]: 9, [USDC_MINT]: 6, [BONK_MINT]: 5 },
          notes: 'Sell BONK for SOL',
        },
      ],
      modifications: [{ targetEventId: 'ev-0', modificationType: 'SKIP' }],
      continuationPolicy: 'STRICT_REPLAY',
      verifiedHistoricalExecution: true,
      isIllustrative: false,
    });

    expect(sim.comparison.firstChangedEventId).toBe('ev-0');
    expect(sim.comparison.firstAffectedDownstreamEventId).toBe('ev-1');
    expect(sim.events[1]?.status).toBe('FAILED_DEPENDENCY');
    expect(sim.comparison.failedDependencyCount).toBe(1);
  });
});
