import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { extractWalletBalanceDeltas, SOL_MINT } from '@forkmorrow/protocol-adapters';
import { compareBranches, runCounterfactualSimulation, type ComparableBranch, type TimelineActionEvent } from '@forkmorrow/simulation';
import { WalletReconstructionService } from '@forkmorrow/reconstruction';
import type { RawSolanaTransaction, SolanaArchivalProvider } from '@forkmorrow/solana';
import { maskUniversePayload } from '../../../apps/api/dist/helpers.js';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USER_WALLET = 'UserWa11et111111111111111111111111111111111';
const SPONSOR_WALLET = 'Sponsor111111111111111111111111111111111111';

function walkFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((e) => full.endsWith(e))) {
      results.push(full);
    }
  }
  return results;
}

describe('Regression Suite: Compare, Accuracy, Fee Payer, Share Masking & Zero Gradients', () => {
  it('1. compareBranches computes A vs B directly (not B vs parent) and handles identical & insufficient states', () => {
    const branchA: ComparableBranch = {
      id: 'b-skip',
      name: 'Skipped BONK Swap',
      isBaseline: false,
      initialBalancesJson: { [SOL_MINT]: '15000000000' },
      events: [
        {
          id: 'e1',
          eventIdentity: 'sig1:0:-1',
          sequenceIndex: 0,
          actionType: 'EXTERNAL_INFLOW',
          status: 'EXECUTED',
          inputAssetsJson: {},
          outputAssetsJson: { [SOL_MINT]: '15000000000' },
          feeLamports: '0',
        },
        {
          id: 'e2',
          eventIdentity: 'sig2:0:-1',
          sequenceIndex: 1,
          actionType: 'JUPITER_SWAP',
          status: 'SKIPPED',
          isModified: true,
          inputAssetsJson: {},
          outputAssetsJson: {},
          feeLamports: '0',
        },
      ],
    };

    const branchB: ComparableBranch = {
      id: 'b-half',
      name: 'Bought Half (50%)',
      isBaseline: false,
      initialBalancesJson: { [SOL_MINT]: '15000000000' },
      events: [
        {
          id: 'e1b',
          eventIdentity: 'sig1:0:-1',
          sequenceIndex: 0,
          actionType: 'EXTERNAL_INFLOW',
          status: 'EXECUTED',
          inputAssetsJson: {},
          outputAssetsJson: { [SOL_MINT]: '15000000000' },
          feeLamports: '0',
        },
        {
          id: 'e2b',
          eventIdentity: 'sig2:0:-1',
          sequenceIndex: 1,
          actionType: 'JUPITER_SWAP',
          status: 'SCALED',
          isModified: true,
          inputAssetsJson: { [SOL_MINT]: '5000000000' },
          outputAssetsJson: { [BONK_MINT]: '2600000000000' },
          feeLamports: '5000',
        },
      ],
    };

    const report = compareBranches(branchA, branchB, {
      selectedEventSeq: 1,
      decimalsByMint: { [SOL_MINT]: 9, [BONK_MINT]: 5 },
    });
    expect(report.outcome).toBe('DIVERGENT');
    expect(report.firstDivergence?.sequenceIndex).toBe(1);
    expect(report.headline).toContain('skipping the purchase');
    expect(report.headline).toContain('Buying half left you with');
    expect(report.balancesAtSelectedEvent.b?.[BONK_MINT]).toBe('2600000000000');

    const identical = compareBranches(branchA, { ...branchA, id: 'b-copy' });
    expect(identical.outcome).toBe('IDENTICAL');
    expect(identical.headline).toContain('identical outcomes');

    const insufficient = compareBranches(undefined, branchB);
    expect(insufficient.outcome).toBe('INSUFFICIENT_EVIDENCE');
  });

  it('2. Failed transaction never produces token deltas and deducts fee only for the actual fee payer', () => {
    const failedTx: RawSolanaTransaction = {
      signature: 'FailedTxSig11111111111111111111111111111111',
      slot: 260000001,
      txIndex: 1,
      blockTime: 1710000000,
      succeeded: false,
      err: { InstructionError: [0, 'Custom'] },
      feeLamports: '15000',
      computeUnitsConsumed: 12000,
      version: 0,
      sourceProvider: 'helius',
      accountKeys: [
        { pubkey: USER_WALLET, signer: true, writable: true },
        { pubkey: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', signer: false, writable: false },
      ],
      preBalances: ['1000000000', '0'],
      postBalances: ['999985000', '0'],
      preTokenBalances: [
        {
          accountIndex: 0,
          mint: USDC_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '5000000', decimals: 6, uiAmountString: '5' },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 0,
          mint: USDC_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '5000000', decimals: 6, uiAmountString: '5' },
        },
      ],
      instructions: [],
      innerInstructions: [],
      logMessages: ['Program failed'],
    };

    expect(extractWalletBalanceDeltas(failedTx, USER_WALLET)).toEqual([]);

    const timeline: TimelineActionEvent[] = [
      {
        id: 'ev-failed',
        eventIdentity: `${failedTx.signature}:0:-1`,
        sequenceIndex: 0,
        slot: failedTx.slot,
        blockTime: failedTx.blockTime,
        signature: failedTx.signature,
        succeeded: false,
        actionType: 'FAILED_TRANSACTION',
        protocolSlug: 'jupiter-v6',
        isExternalFlow: false,
        inputs: { [USDC_MINT]: '999999' }, // must be ignored because succeeded === false
        outputs: { [BONK_MINT]: '100000' },
        feeLamports: '15000',
        decimalsByMint: { [SOL_MINT]: 9, [USDC_MINT]: 6 },
      },
    ];

    const out = runCounterfactualSimulation({
      walletAddress: USER_WALLET,
      initialBalances: { [SOL_MINT]: '1000000000' },
      baselineEvents: timeline,
      modifications: [],
      continuationPolicy: 'STRICT_REPLAY',
    });

    expect(out.finalBalances[SOL_MINT]).toBe('999985000');
    expect(out.finalBalances[BONK_MINT]).toBeUndefined();
    expect(out.events[0]?.inputs).toEqual({});
    expect(out.events[0]?.outputs).toEqual({});
  });

  it('3. Sponsored transaction charges 0 fee to user wallet when feePayer is accountKeys[0]', async () => {
    const sponsoredTx: RawSolanaTransaction = {
      signature: 'SponsoredSig1111111111111111111111111111111',
      slot: 260000010,
      txIndex: 0,
      blockTime: 1710000100,
      succeeded: true,
      err: null,
      feeLamports: '20000',
      computeUnitsConsumed: 15000,
      version: 0,
      sourceProvider: 'helius',
      accountKeys: [
        { pubkey: SPONSOR_WALLET, signer: true, writable: true },
        { pubkey: USER_WALLET, signer: true, writable: true },
      ],
      preBalances: ['500000000', '1000000000'],
      postBalances: ['499980000', '1000000000'],
      preTokenBalances: [],
      postTokenBalances: [
        {
          accountIndex: 1,
          mint: USDC_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '10000000', decimals: 6, uiAmountString: '10' },
        },
      ],
      instructions: [],
      innerInstructions: [],
      logMessages: [],
    };

    const mockProvider: SolanaArchivalProvider = {
      name: 'mock',
      getCapabilities: async () => ({
        providerName: 'mock',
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
        notes: ['mock'],
      }),
      discoverWalletAccounts: async (addr) => ({
        walletAddress: addr,
        network: 'mainnet-beta',
        discoveredAt: new Date().toISOString(),
        solLamports: '1000000000',
        tokenAccounts: [{ address: 'ata1', owner: addr, mint: USDC_MINT, amountBase: '10000000', decimals: 6, programId: 'Tokenkeg', isClosed: false }],
        stakeAccounts: [],
      }),
      fetchTransactions: async () => ({
        transactions: [sponsoredTx],
        hasMore: false,
        nextCursor: undefined,
        sourceProvider: 'mock',
      }),
      fetchTransactionBySignature: async () => sponsoredTx,
    };

    const svc = new WalletReconstructionService(mockProvider, mockProvider);
    const out = await svc.reconstructWallet(USER_WALLET);
    expect(out.transactions[0]?.feePayer).toBe(SPONSOR_WALLET);
    expect(out.finalState.totalFeesLamports).toBe('0');
    expect(out.finalState.balances[USDC_MINT]).toBe('10000000');
  });

  it('4. Server-side share privacy masking redacts addresses & balances across nested summaries, events & warnings', () => {
    const rawUniverse = {
      name: `Wallet ${USER_WALLET} Timeline`,
      description: `Tracked ${USER_WALLET} holding 26M BONK`,
      isIllustrative: false,
      wallet: { address: USER_WALLET },
      branches: [
        {
          name: `Branch for ${USER_WALLET}`,
          initialBalancesJson: { [SOL_MINT]: '15000000000' },
          events: [
            {
              inputAssetsJson: { [SOL_MINT]: '10000000000' },
              outputAssetsJson: { [BONK_MINT]: '5200000000000' },
              valuationUsd: '1400.00',
              notes: `Swapped 10 SOL for 52M BONK from ${USER_WALLET}`,
            },
          ],
          simulationRuns: [
            {
              manifest: { priceReferencesJson: [{ priceUsd: '140' }], modifiedEventsJson: [{ amount: '100' }] },
              result: {
                finalBalancesJson: { [USDC_MINT]: '1612000000' },
                netValueUsd: '1612.00',
                summaryJson: {
                  baselineBalances: { [USDC_MINT]: '1612000000' },
                  alternativeBalances: { [USDC_MINT]: '806000000' },
                  netDeltaUsd: '-806.00',
                  firstAffectedReason: 'Your branch held 26M BONK. The sale needed 52M BONK.',
                },
              },
              warnings: [{ message: 'Your branch held 26M BONK. The sale needed 52M BONK.' }],
            },
          ],
        },
      ],
    };

    const masked = maskUniversePayload(rawUniverse, {
      hideAddresses: true,
      hideBalances: true,
      isOwner: false,
    });

    expect(masked.isAddressMasked).toBe(true);
    expect(masked.isBalancesMasked).toBe(true);
    expect(masked.wallet.address).not.toBe(USER_WALLET);
    const jsonStr = JSON.stringify(masked);
    expect(jsonStr).not.toContain(USER_WALLET);
    expect(jsonStr).not.toContain('15000000000');
    expect(jsonStr).not.toContain('5200000000000');
    expect(jsonStr).not.toContain('1612000000');
    expect(jsonStr).not.toContain('26M BONK');

    // Owner retains full private view
    const ownerView = maskUniversePayload(rawUniverse, {
      hideAddresses: true,
      hideBalances: true,
      isOwner: true,
    });
    expect(ownerView.wallet.address).toBe(USER_WALLET);
    expect(JSON.stringify(ownerView)).toContain('1612000000');
  });

  it('5. Static source scan confirms zero gradients across apps/web/src and packages/ui/src', () => {
    const root = resolve(import.meta.dirname, '..', '..', '..');
    const files = [
      ...walkFiles(join(root, 'apps', 'web', 'src'), ['.ts', '.tsx', '.css']),
      ...walkFiles(join(root, 'packages', 'ui', 'src'), ['.ts', '.tsx', '.css']),
    ];
    const forbidden = /(linear-gradient|radial-gradient|conic-gradient|bg-gradient-|linearGradient|radialGradient|solana-gradient|solana-btn-gradient)/;
    const hits: string[] = [];
    for (const f of files) {
      const content = readFileSync(f, 'utf8');
      if (forbidden.test(content)) {
        hits.push(f);
      }
    }
    expect(hits).toEqual([]);
  });
});
