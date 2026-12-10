import { describe, it, expect } from 'vitest';
import { ProtocolAdapterRegistry, SOL_MINT } from '@forkmorrow/protocol-adapters';
import { compareBranches, runCounterfactualSimulation, type ComparableBranch, type TimelineActionEvent } from '@forkmorrow/simulation';
import type { RawSolanaTransaction } from '@forkmorrow/solana';
import {
  normalizeUniverseLabels,
  resolveEffectivePrivacy,
  serializeUniverseResponse,
  type CallerIdentity,
} from '../../../apps/api/dist/helpers.js';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const OWNER_WALLET = 'OwnerWa11et111111111111111111111111111111111';
const VIEWER2_WALLET = 'Viewer2Wa11et1111111111111111111111111111111';

describe('Privacy-Through-Fork, Multi-Swap Selection, Failed Onchain & Compare Divergence', () => {
  it('1. Preserves original owner privacy across shared view, derived copy, nested fork, reload, and re-share', () => {
    const owner: CallerIdentity = { userId: 'u-owner', guestSessionId: null, role: 'USER', primaryWallet: OWNER_WALLET };
    const viewer2: CallerIdentity = { userId: 'u-viewer2', guestSessionId: null, role: 'USER', primaryWallet: VIEWER2_WALLET };
    const anonGuest: CallerIdentity = { userId: null, guestSessionId: 'guest-anon', role: 'GUEST', primaryWallet: null };

    const sourceUniverse = {
      id: 'u-src-1',
      name: `Wallet ${OWNER_WALLET} Secret Timeline`,
      description: `Held 26M BONK for ${OWNER_WALLET}`,
      isPublic: true,
      isIllustrative: false,
      shareSlug: 'u-share-1',
      userId: 'u-owner',
      guestSessionId: null,
      sourceUniverseId: null,
      privacyRedactionJson: null,
      secretInternalColumn: 'MUST_NEVER_APPEAR_IN_ALLOWLIST_OUTPUT',
      wallet: { id: 'w-secret-id', address: OWNER_WALLET, network: 'mainnet-beta' },
      branches: [
        {
          id: 'b-base',
          name: `Original ${OWNER_WALLET}`,
          isBaseline: true,
          initialBalancesJson: { [SOL_MINT]: '15000000000' },
          events: [
            {
              id: 'ev-1',
              sequenceIndex: 0,
              slot: '251245100',
              originalSignature: '5SecretOnchainSig111111111111111111111111111',
              eventIdentity: '5SecretOnchainSig111111111111111111111111111:0:-1',
              actionType: 'JUPITER_SWAP',
              status: 'EXECUTED',
              inputAssetsJson: { [SOL_MINT]: '10000000000' },
              outputAssetsJson: { [BONK_MINT]: '5200000000000' },
              feeLamports: '15000',
              valuationUsd: '1400.00',
              notes: `Swapped 10 SOL for 52M BONK by ${OWNER_WALLET}`,
            },
          ],
          simulationRuns: [
            {
              id: 'run-1',
              manifest: {
                startingStateHash: 'secretHashStart',
                resultingStateHash: 'secretHashEnd',
                priceReferencesJson: [{ mintAddress: BONK_MINT, priceUsd: '0.000025' }],
                modifiedEventsJson: [{ targetEventId: 'ev-1' }],
              },
              result: {
                finalBalancesJson: { [BONK_MINT]: '5200000000000' },
                netValueUsd: '1400.00',
                summaryJson: {
                  baselineBalances: { [BONK_MINT]: '5200000000000' },
                  firstAffectedReason: 'Your branch held 26M BONK. The sale needed 52M BONK.',
                },
              },
              warnings: [{ message: `Warning for ${OWNER_WALLET}: held 26M BONK` }],
            },
          ],
        },
      ],
    };

    // Owner sees full unredacted view & can fork
    const ownerPolicy = resolveEffectivePrivacy(sourceUniverse, { hideAddressesOnShare: true, hideBalancesOnShare: true }, owner);
    const ownerRes = serializeUniverseResponse(sourceUniverse, ownerPolicy);
    expect(ownerPolicy.canFork).toBe(true);
    expect(ownerRes.wallet.address).toBe(OWNER_WALLET);
    expect(ownerRes.branches?.[0]?.events?.[0]?.originalSignature).toBe('5SecretOnchainSig111111111111111111111111111');
    expect(JSON.stringify(ownerRes)).not.toContain('MUST_NEVER_APPEAR_IN_ALLOWLIST_OUTPUT');

    // Viewer2 & Guest when hideBalancesOnShare: true -> read-only, canFork: false, zero secret fields
    const strictPrefs = { hideAddressesOnShare: true, hideBalancesOnShare: true };
    const guestPolicy = resolveEffectivePrivacy(sourceUniverse, strictPrefs, anonGuest);
    expect(guestPolicy.canFork).toBe(false);
    const guestRes = serializeUniverseResponse(sourceUniverse, guestPolicy);
    const guestStr = JSON.stringify(guestRes);
    expect(guestStr).not.toContain(OWNER_WALLET);
    expect(guestStr).not.toContain('5SecretOnchainSig');
    expect(guestStr).not.toContain('251245100');
    expect(guestStr).not.toContain('15000000000');
    expect(guestStr).not.toContain('5200000000000');
    expect(guestStr).not.toContain('secretHashStart');
    expect(guestStr).not.toContain('MUST_NEVER_APPEAR_IN_ALLOWLIST_OUTPUT');

    // Viewer2 owns a derived copy (e.g. owner allowed balances, hid addresses):
    // Becoming owner of the derivative must NEVER reveal OWNER_WALLET or signatures, even on re-share!
    const derivedCopy = {
      ...sourceUniverse,
      id: 'u-derived-2',
      userId: viewer2.userId,
      isPublic: true, // even if Viewer 2 re-shares it!
      sourceUniverseId: sourceUniverse.id,
      privacyRedactionJson: { hideAddresses: true, hideBalances: false, isDerived: true },
    };
    const viewer2Policy = resolveEffectivePrivacy(derivedCopy, { hideAddressesOnShare: false, hideBalancesOnShare: false }, viewer2);
    expect(viewer2Policy.isDerived).toBe(true);
    expect(viewer2Policy.hideAddresses).toBe(true);
    const viewer2Res = serializeUniverseResponse(derivedCopy, viewer2Policy);
    expect(JSON.stringify(viewer2Res)).not.toContain(OWNER_WALLET);
    expect(JSON.stringify(viewer2Res)).not.toContain('5SecretOnchainSig');

    // Legacy derived fallback without privacyRedactionJson protects both address and balances
    const legacyDerived = {
      ...sourceUniverse,
      id: 'u-legacy-derived',
      name: 'My Copied Timeline (Your Fork)',
      userId: viewer2.userId,
      privacyRedactionJson: null,
    };
    const legacyPolicy = resolveEffectivePrivacy(legacyDerived, { hideAddressesOnShare: false, hideBalancesOnShare: false }, viewer2);
    expect(legacyPolicy.hideAddresses).toBe(true);
    expect(legacyPolicy.hideBalances).toBe(true);
    expect(legacyPolicy.canFork).toBe(false);
  });

  it('2. Multi-swap transaction decodes two distinct swaps and forking the 2nd preserves the 1st', () => {
    const sig = 'MultiSwapTxSig1111111111111111111111111111111';
    const tx: RawSolanaTransaction = {
      signature: sig,
      slot: 261000000,
      txIndex: 0,
      blockTime: 1710000500,
      succeeded: true,
      err: null,
      feeLamports: '10000',
      computeUnitsConsumed: 45000,
      version: 0,
      sourceProvider: 'helius',
      accountKeys: [
        { pubkey: OWNER_WALLET, signer: true, writable: true },
        { pubkey: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', signer: false, writable: false },
        { pubkey: '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', signer: false, writable: false },
      ],
      preBalances: ['15000000000', '0', '0'],
      postBalances: ['4999990000', '0', '0'],
      preTokenBalances: [],
      postTokenBalances: [],
      instructions: [
        {
          programIdIndex: 1,
          accounts: [0],
          data: '',
          parsed: {
            inMint: SOL_MINT,
            inAmountBase: '10000000000',
            inDecimals: 9,
            outMint: USDC_MINT,
            outAmountBase: '1500000000',
            outDecimals: 6,
          },
        } as unknown as RawSolanaTransaction['instructions'][number],
        {
          programIdIndex: 2,
          accounts: [0],
          data: '',
          parsed: {
            inMint: USDC_MINT,
            inAmountBase: '1500000000',
            inDecimals: 6,
            outMint: BONK_MINT,
            outAmountBase: '5200000000000',
            outDecimals: 5,
          },
        } as unknown as RawSolanaTransaction['instructions'][number],
      ],
      innerInstructions: [],
      logMessages: [],
    };

    const registry = new ProtocolAdapterRegistry();
    const decoded = registry.decodeTransaction(tx, OWNER_WALLET);
    expect(decoded).toHaveLength(2);
    expect(decoded[0]?.eventIdentity).toBe(`${sig}:0:-1`);
    expect(decoded[1]?.eventIdentity).toBe(`${sig}:1:-1`);

    const timeline: TimelineActionEvent[] = decoded.map((d, idx) => ({
      id: `ev-${idx}`,
      eventIdentity: d.eventIdentity,
      sequenceIndex: idx,
      slot: tx.slot,
      blockTime: tx.blockTime,
      signature: sig,
      succeeded: true,
      feePayer: OWNER_WALLET,
      actionType: d.actionType,
      protocolSlug: d.protocolSlug,
      isExternalFlow: false,
      inputs: Object.fromEntries(
        d.deltas.filter((x) => x.direction === 'OUTFLOW').map((x) => [x.mint, x.deltaBase.replace('-', '')])
      ),
      outputs: Object.fromEntries(
        d.deltas.filter((x) => x.direction === 'INFLOW').map((x) => [x.mint, x.deltaBase])
      ),
      feeLamports: idx === 0 ? tx.feeLamports : '0',
      decimalsByMint: { [SOL_MINT]: 9, [USDC_MINT]: 6, [BONK_MINT]: 5 },
    }));

    // Fork ONLY the 2nd swap (ev-1, Raydium USDC -> BONK) by skipping it
    const sim = runCounterfactualSimulation({
      walletAddress: OWNER_WALLET,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: timeline,
      modifications: [{ targetEventId: 'ev-1', modificationType: 'SKIP' }],
      continuationPolicy: 'STRICT_REPLAY',
    });

    expect(sim.events[0]?.status).toBe('EXECUTED');
    expect(sim.events[0]?.eventIdentity).toBe(`${sig}:0:-1`);
    expect(sim.events[1]?.status).toBe('SKIPPED');
    expect(sim.events[1]?.eventIdentity).toBe(`${sig}:1:-1`);
    expect(sim.finalBalances[USDC_MINT]).toBe('1500000000');
    expect(sim.finalBalances[BONK_MINT]).toBeUndefined();
  });

  it('3. Illustrative demo normalization renames only legacy demo labels & Compare opens at trade #2 with clear explanation', () => {
    const rawDemo = {
      isIllustrative: true,
      branches: [
        { id: 'b0', isBaseline: true, name: 'Reality (Verified Baseline)' },
        { id: 'b1', isBaseline: false, name: 'E2E Skip BONK Test' },
        { id: 'b2', isBaseline: false, name: '50% BONK Size (STRICT REPLAY)' },
      ],
    };
    const norm = normalizeUniverseLabels(rawDemo);
    expect(norm.branches[0]?.name).toBe('Original example');
    expect(norm.branches[1]?.name).toBe('Skip the BONK purchase');
    expect(norm.branches[2]?.name).toBe('50% BONK Size (STRICT REPLAY)');

    const skipBranch: ComparableBranch = {
      id: 'b1',
      name: 'Skip the BONK purchase',
      isBaseline: false,
      initialBalancesJson: {},
      events: [
        { id: 's0', sequenceIndex: 0, actionType: 'EXTERNAL_INFLOW', status: 'EXECUTED', outputAssetsJson: { [SOL_MINT]: '15000000000' } },
        { id: 's1', sequenceIndex: 1, actionType: 'JUPITER_SWAP', status: 'SKIPPED', isModified: true },
        { id: 's2', sequenceIndex: 2, actionType: 'RAYDIUM_SWAP', status: 'FAILED_DEPENDENCY', isModified: true },
      ],
    };
    const halfBranch: ComparableBranch = {
      id: 'b2',
      name: '50% BONK Size (STRICT REPLAY)',
      isBaseline: false,
      initialBalancesJson: {},
      events: [
        { id: 'h0', sequenceIndex: 0, actionType: 'EXTERNAL_INFLOW', status: 'EXECUTED', outputAssetsJson: { [SOL_MINT]: '15000000000' } },
        { id: 'h1', sequenceIndex: 1, actionType: 'JUPITER_SWAP', status: 'SCALED', isModified: true, inputAssetsJson: { [SOL_MINT]: '5000000000' }, outputAssetsJson: { [BONK_MINT]: '2600000000000' } },
        { id: 'h2', sequenceIndex: 2, actionType: 'RAYDIUM_SWAP', status: 'FAILED_DEPENDENCY', isModified: true },
      ],
    };

    // Without selectedEventSeq: lands on firstDivergence (sequenceIndex === 1 -> trade #2)
    const reportDefault = compareBranches(skipBranch, halfBranch);
    expect(reportDefault.firstDivergence?.sequenceIndex).toBe(1);
    expect(reportDefault.headline).toBe(
      'You kept 15 SOL by skipping the purchase. Buying half left you with 10 SOL and 26M BONK.'
    );

    // Explicit event=0 preserves event #1 balances
    const reportEvent0 = compareBranches(skipBranch, halfBranch, { selectedEventSeq: 0 });
    expect(reportEvent0.balancesAtSelectedEvent.a?.[BONK_MINT]).toBeUndefined();
  });
});
