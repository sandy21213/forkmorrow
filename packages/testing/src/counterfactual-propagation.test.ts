import { describe, it, expect } from 'vitest';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import {
  quoteConstantProductSwap,
  runCounterfactualSimulation,
  type TimelineActionEvent,
} from '@forkmorrow/simulation';
import { selectCandleAtOrBefore } from '@forkmorrow/valuation';
import {
  createWalletChallenge,
  signCookieValue,
  verifySignedCookieValue,
  verifySolanaSignature,
} from '@forkmorrow/auth';

const SOL = 'So11111111111111111111111111111111111111112';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const BASELINE: TimelineActionEvent[] = [
  {
    id: 'ev1',
    sequenceIndex: 0,
    slot: 251100000,
    blockTime: 1709280000,
    actionType: 'EXTERNAL_INFLOW_SOL',
    protocolSlug: 'system-program',
    isExternalFlow: true,
    inputs: {},
    outputs: { [SOL]: '15000000000' },
    feeLamports: '5000',
    decimalsByMint: { [SOL]: 9 },
    pricesUsdByMint: { [SOL]: '130.00' },
  },
  {
    id: 'ev2',
    sequenceIndex: 1,
    slot: 251200000,
    blockTime: 1709366400,
    actionType: 'JUPITER_SWAP',
    protocolSlug: 'jupiter-v6',
    isExternalFlow: false,
    inputs: { [SOL]: '10000000000' },
    outputs: { [BONK]: '5200000000000' },
    feeLamports: '25000',
    decimalsByMint: { [SOL]: 9, [BONK]: 5 },
    pricesUsdByMint: { [SOL]: '132.00', [BONK]: '0.000025' },
  },
  {
    id: 'ev3',
    sequenceIndex: 2,
    slot: 252100000,
    blockTime: 1709712000,
    actionType: 'RAYDIUM_SWAP',
    protocolSlug: 'raydium-amm',
    isExternalFlow: false,
    inputs: { [BONK]: '5200000000000' },
    outputs: { [USDC]: '1612000000' },
    feeLamports: '15000',
    decimalsByMint: { [BONK]: 5, [USDC]: 6 },
    pricesUsdByMint: { [BONK]: '0.000031', [USDC]: '1.00' },
  },
];

describe('Counterfactual & Timeline Propagation Engine', () => {
  it('skipping BONK purchase invalidates subsequent BONK -> USDC sale under STRICT_REPLAY', () => {
    const out = runCounterfactualSimulation({
      walletAddress: 'Wa11etTest111111111111111111111111111111111',
      baselineEvents: BASELINE,
      modifications: [{ targetEventId: 'ev2', modificationType: 'SKIP' }],
      continuationPolicy: 'STRICT_REPLAY',
    });

    expect(out.events[1]?.status).toBe('SKIPPED');
    expect(out.events[2]?.status).toBe('FAILED_DEPENDENCY');
    expect(out.comparison.failedDependencyCount).toBe(1);
    expect(out.finalBalances[USDC]).toBeUndefined();
    expect(BigInt(out.finalBalances[SOL] ?? '0')).toBe(14999995000n);
  });

  it('scaling BONK purchase to 50% scales subsequent sale to 50% under PROPORTIONAL_REPLAY', () => {
    const out = runCounterfactualSimulation({
      walletAddress: 'Wa11etTest111111111111111111111111111111111',
      baselineEvents: BASELINE,
      modifications: [{ targetEventId: 'ev2', modificationType: 'SCALE_INPUT', scaleRatio: 0.5 }],
      continuationPolicy: 'PROPORTIONAL_REPLAY',
    });

    expect(out.events[1]?.status).toBe('SCALED');
    expect(out.events[2]?.status).toBe('SCALED');
    expect(out.finalBalances[USDC]).toBe('806000000');
  });

  it('rejects purchasing a token before its historical creation timestamp', () => {
    const out = runCounterfactualSimulation({
      walletAddress: 'Wa11etTest111111111111111111111111111111111',
      baselineEvents: BASELINE,
      modifications: [
        {
          targetEventId: 'ev2',
          modificationType: 'REPLACE_SWAP',
          replacementOutMint: 'FutureToken1111111111111111111111111111111',
          replacementOutAmountBase: '1000000',
        },
      ],
      tokenExistence: {
        FutureToken1111111111111111111111111111111: 1800000000, // after ev2 blockTime
      },
      continuationPolicy: 'STRICT_REPLAY',
    });

    expect(out.events[1]?.status).toBe('FAILED_DEPENDENCY');
    expect(out.warnings.some((w) => w.code === 'TOKEN_DID_NOT_EXIST_AT_FORK_TIME')).toBe(true);
  });

  it('AMM constant-product math computes deterministic output and uncertainty range', () => {
    const quote = quoteConstantProductSwap({
      amountInBase: 10_000_000_000n,
      reserveInBase: 1_000_000_000_000n,
      reserveOutBase: 100_000_000_000n,
      feeBps: 25,
    });
    expect(BigInt(quote.amountOutBase)).toBeGreaterThan(0n);
    expect(BigInt(quote.minOutConservativeBase)).toBeLessThan(BigInt(quote.amountOutBase));
    expect(BigInt(quote.maxOutOptimisticBase)).toBeGreaterThan(BigInt(quote.amountOutBase));
  });

  it('Valuation cutoff prevents look-ahead bias', () => {
    const candles = [
      { timestamp: 1000, open: '1', high: '1', low: '1', close: '1.10', volumeUsd: '100' },
      { timestamp: 2000, open: '1', high: '1', low: '1', close: '9.99', volumeUsd: '100' },
    ];
    const selected = selectCandleAtOrBefore(candles, 1500);
    expect(selected?.close).toBe('1.10');
  });

  it('Auth Ed25519 signature verification & signed cookie roundtrip', () => {
    const kp = nacl.sign.keyPair();
    const address = bs58.encode(kp.publicKey);
    const ch = createWalletChallenge(address, 'forkmorrow.app');
    const sig = nacl.sign.detached(new TextEncoder().encode(ch.message), kp.secretKey);
    expect(
      verifySolanaSignature({
        address,
        message: ch.message,
        signatureBase58: bs58.encode(sig),
      })
    ).toBe(true);

    const cookie = signCookieValue('session-123', 'super-secret-key');
    expect(verifySignedCookieValue(cookie, 'super-secret-key')).toBe('session-123');
    expect(verifySignedCookieValue(cookie, 'wrong-key')).toBeNull();
  });
});
