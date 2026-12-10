import { describe, it, expect } from 'vitest';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { replayLedgerEvents, type DeterministicLedgerEvent } from '@forkmorrow/ledger';
import { SOL_MINT } from '@forkmorrow/protocol-adapters';
import { runCounterfactualSimulation, type TimelineActionEvent } from '@forkmorrow/simulation';
import { baseUnitsToDecimal } from '@forkmorrow/valuation';
import { createWalletChallenge, verifySolanaSignature } from '@forkmorrow/auth';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SYNTHETIC_WALLET = 'SyntheticWa11et11111111111111111111111111111';

describe('Acceptance Checks: Personal Journey, Accuracy & Privacy', () => {
  it('1. Synthetic arithmetic fixture: verifies base-unit accounting, fees, and Buy Half propagation', () => {
    const ledgerEvents: DeterministicLedgerEvent[] = [
      {
        id: 'dep',
        signature: 'SyntheticSigA1111111111111111111111111111111',
        network: 'mainnet-beta',
        slot: 251100420,
        txIndex: 0,
        ixIndex: 0,
        innerIxIndex: -1,
        blockTime: 1709288100,
        eventType: 'EXTERNAL_INFLOW',
        mintAddress: SOL_MINT,
        decimals: 9,
        amountBase: '15000000000',
        direction: 'INFLOW',
        isExternalFlow: true,
        protocolSlug: 'system-program',
        succeeded: true,
        evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      },
      {
        id: 'swap1-out',
        signature: 'SyntheticSigB1111111111111111111111111111111',
        network: 'mainnet-beta',
        slot: 251245100,
        txIndex: 0,
        ixIndex: 0,
        innerIxIndex: -1,
        blockTime: 1709389320,
        eventType: 'JUPITER_SWAP',
        mintAddress: SOL_MINT,
        decimals: 9,
        amountBase: '10000000000',
        direction: 'OUTFLOW',
        isExternalFlow: false,
        protocolSlug: 'jupiter-v6',
        succeeded: true,
        evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      },
      {
        id: 'swap1-in',
        signature: 'SyntheticSigB1111111111111111111111111111111',
        network: 'mainnet-beta',
        slot: 251245100,
        txIndex: 0,
        ixIndex: 1,
        innerIxIndex: -1,
        blockTime: 1709389320,
        eventType: 'JUPITER_SWAP',
        mintAddress: BONK_MINT,
        decimals: 5,
        amountBase: '5200000000000',
        direction: 'INFLOW',
        isExternalFlow: false,
        protocolSlug: 'jupiter-v6',
        succeeded: true,
        evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      },
      {
        id: 'swap1-fee',
        signature: 'SyntheticSigB1111111111111111111111111111111',
        network: 'mainnet-beta',
        slot: 251245100,
        txIndex: 0,
        ixIndex: -1,
        innerIxIndex: -1,
        blockTime: 1709389320,
        eventType: 'NETWORK_FEE',
        mintAddress: SOL_MINT,
        decimals: 9,
        amountBase: '25000',
        direction: 'FEE',
        isExternalFlow: false,
        protocolSlug: 'system-program',
        succeeded: true,
        evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      },
      {
        id: 'swap2-out',
        signature: 'SyntheticSigC1111111111111111111111111111111',
        network: 'mainnet-beta',
        slot: 252100900,
        txIndex: 0,
        ixIndex: 0,
        innerIxIndex: -1,
        blockTime: 1709751900,
        eventType: 'RAYDIUM_SWAP',
        mintAddress: BONK_MINT,
        decimals: 5,
        amountBase: '5200000000000',
        direction: 'OUTFLOW',
        isExternalFlow: false,
        protocolSlug: 'raydium-amm',
        succeeded: true,
        evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      },
      {
        id: 'swap2-in',
        signature: 'SyntheticSigC1111111111111111111111111111111',
        network: 'mainnet-beta',
        slot: 252100900,
        txIndex: 0,
        ixIndex: 1,
        innerIxIndex: -1,
        blockTime: 1709751900,
        eventType: 'RAYDIUM_SWAP',
        mintAddress: USDC_MINT,
        decimals: 6,
        amountBase: '1612000000',
        direction: 'INFLOW',
        isExternalFlow: false,
        protocolSlug: 'raydium-amm',
        succeeded: true,
        evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      },
      {
        id: 'swap2-fee',
        signature: 'SyntheticSigC1111111111111111111111111111111',
        network: 'mainnet-beta',
        slot: 252100900,
        txIndex: 0,
        ixIndex: -1,
        innerIxIndex: -1,
        blockTime: 1709751900,
        eventType: 'NETWORK_FEE',
        mintAddress: SOL_MINT,
        decimals: 9,
        amountBase: '15000',
        direction: 'FEE',
        isExternalFlow: false,
        protocolSlug: 'system-program',
        succeeded: true,
        evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      },
    ];

    const { finalState } = replayLedgerEvents(SYNTHETIC_WALLET, ledgerEvents);
    expect(finalState.balances[SOL_MINT]).toBe('4999960000');
    expect(finalState.balances[USDC_MINT]).toBe('1612000000');
    expect(finalState.totalFeesLamports).toBe('40000');
    expect(finalState.externalInflows[SOL_MINT]).toBe('15000000000');

    const timeline: TimelineActionEvent[] = [
      {
        id: 't1',
        sequenceIndex: 0,
        slot: 251100420,
        blockTime: 1709288100,
        actionType: 'EXTERNAL_INFLOW',
        protocolSlug: 'system-program',
        isExternalFlow: true,
        inputs: {},
        outputs: { [SOL_MINT]: '15000000000' },
        feeLamports: '5000',
        decimalsByMint: { [SOL_MINT]: 9 },
      },
      {
        id: 't2',
        sequenceIndex: 1,
        slot: 251245100,
        blockTime: 1709389320,
        actionType: 'JUPITER_SWAP',
        protocolSlug: 'jupiter-v6',
        isExternalFlow: false,
        inputs: { [SOL_MINT]: '10000000000' },
        outputs: { [BONK_MINT]: '5200000000000' },
        feeLamports: '25000',
        decimalsByMint: { [SOL_MINT]: 9, [BONK_MINT]: 5 },
      },
      {
        id: 't3',
        sequenceIndex: 2,
        slot: 252100900,
        blockTime: 1709751900,
        actionType: 'RAYDIUM_SWAP',
        protocolSlug: 'raydium-amm',
        isExternalFlow: false,
        inputs: { [BONK_MINT]: '5200000000000' },
        outputs: { [USDC_MINT]: '1612000000' },
        feeLamports: '15000',
        decimalsByMint: { [BONK_MINT]: 5, [USDC_MINT]: 6 },
      },
    ];

    const out = runCounterfactualSimulation({
      walletAddress: SYNTHETIC_WALLET,
      baselineEvents: timeline,
      modifications: [{ targetEventId: 't2', modificationType: 'SCALE_INPUT', scaleRatio: 0.5 }],
      continuationPolicy: 'PROPORTIONAL_REPLAY',
      requireVerifiedStartingState: true,
      startingStateVerified: false,
    });

    expect(out.evidenceLevel).toBe('MARKET_BASED_SIMULATION');
    expect(out.comparison.firstChangedEventId).toBe('t2');
    expect(out.comparison.firstAffectedDownstreamEventId).toBe('t3');
    expect(out.finalBalances[USDC_MINT]).toBe('806000000');
    expect(out.comparison.netDeltaUsd).toBeNull();
    expect(out.warnings.some((w) => w.code === 'INCOMPLETE_STARTING_STATE')).toBe(true);
  });

  it('2. 5-decimal token (BONK) regression: resolves 5 decimals instead of hardcoded 6', () => {
    const halfBonkBase = '2600000000000';
    const bonkUi = baseUnitsToDecimal(halfBonkBase, 5);
    expect(bonkUi.toString()).toBe('26000000'); // 26M BONK, NOT 2.6M
  });

  it('3. SIWS challenge follows strict Phantom/Solflare formatting and verifies Ed25519 signature', () => {
    const kp = nacl.sign.keyPair();
    const address = bs58.encode(kp.publicKey);
    const ch = createWalletChallenge(address, 'localhost:3000', 300_000, 'http://localhost:3000');
    const lines = ch.message.split('\n');
    expect(lines[0]).toBe('localhost:3000 wants you to sign in with your Solana account:');
    expect(lines[1]).toBe(address);
    expect(lines[2]).toBe('');
    expect(lines[3]).toBe('Sign in to Forkmorrow to verify wallet ownership (read-only, no funds moved).');
    expect(lines[4]).toBe('');
    expect(lines[5]).toBe('URI: http://localhost:3000');
    expect(lines[6]).toBe('Version: 1');
    expect(lines[7]).toBe('Chain ID: mainnet');

    const sig = nacl.sign.detached(new TextEncoder().encode(ch.message), kp.secretKey);
    expect(
      verifySolanaSignature({
        address,
        message: ch.message,
        signatureBase58: bs58.encode(sig),
      })
    ).toBe(true);
  });

  it('4. Server-side evidence level distinguishes ILLUSTRATIVE_DEMO from MARKET_BASED_SIMULATION', () => {
    const out = runCounterfactualSimulation({
      walletAddress: SYNTHETIC_WALLET,
      baselineEvents: [],
      modifications: [],
      continuationPolicy: 'STRICT_REPLAY',
      isIllustrative: true,
    });
    expect(out.evidenceLevel).toBe('ILLUSTRATIVE_DEMO');
  });
});
