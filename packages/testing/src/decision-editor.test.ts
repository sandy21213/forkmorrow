import { describe, it, expect } from 'vitest';
import {
  formatBaseUnitsExact,
  parseDecimalToBaseUnits,
  previewForkDecision,
  runCounterfactualSimulation,
  type TimelineActionEvent,
} from '@forkmorrow/simulation';
import { computeDecisionFingerprint } from '../../../apps/api/dist/index.js';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USER = 'User1111111111111111111111111111111111111111';

const BASELINE_3_STEP: TimelineActionEvent[] = [
  {
    id: 'ev-0',
    eventIdentity: 'sig0:0:-1',
    sequenceIndex: 0,
    slot: 100,
    blockTime: 1710000000,
    signature: 'sig0',
    succeeded: true,
    actionType: 'SWAP',
    protocolSlug: 'jupiter-v6',
    isExternalFlow: false,
    inputs: { [SOL_MINT]: '10000000000' }, // 10 SOL
    outputs: { [BONK_MINT]: '5200000000000' }, // 52M BONK (5 decimals)
    feeLamports: '10000',
    decimalsByMint: { [SOL_MINT]: 9, [BONK_MINT]: 5, [USDC_MINT]: 6 },
    notes: 'Bought 52M BONK with 10 SOL',
  },
  {
    id: 'ev-1',
    eventIdentity: 'sig1:0:-1',
    sequenceIndex: 1,
    slot: 110,
    blockTime: 1710001000,
    signature: 'sig1',
    succeeded: true,
    actionType: 'SWAP',
    protocolSlug: 'raydium',
    isExternalFlow: false,
    inputs: { [BONK_MINT]: '5200000000000' }, // 52M BONK
    outputs: { [USDC_MINT]: '1612000000' }, // 1,612 USDC
    feeLamports: '10000',
    decimalsByMint: { [SOL_MINT]: 9, [BONK_MINT]: 5, [USDC_MINT]: 6 },
    notes: 'Sold 52M BONK for 1,612 USDC',
  },
];

describe('Decision Editor, Exact Math, Interactive Pause & Timing/Asset Evidence', () => {
  it('A. Custom amount (10 SOL -> 2 SOL) uses exact BigInt arithmetic and produces exact remaining SOL', () => {
    const parsed = parseDecimalToBaseUnits('2', 9);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.baseUnits.toString()).toBe('2000000000');

    const preview = previewForkDecision({
      event: BASELINE_3_STEP[0]!,
      balancesBeforeEvent: { [SOL_MINT]: '15000000000' },
      amountInput: '2',
    });
    expect(preview.valid).toBe(true);
    expect(preview.proposedInputBase).toBe('2000000000');
    expect(preview.retainedBase).toBe('13000000000');
    expect(preview.estimatedOutputBase).toBe('1040000000000'); // 10.4M BONK

    const sim = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: BASELINE_3_STEP,
      modifications: [
        {
          targetEventId: 'ev-0',
          modificationType: 'SCALE_INPUT',
          customInputAmountBase: '2000000000',
        },
      ],
      continuationPolicy: 'PROPORTIONAL_REPLAY',
      isIllustrative: false,
    });

    // 15 SOL - 2 SOL - 0.00001 SOL (ev-0 fee) - 0.00001 SOL (ev-1 fee) = 12,999,980,000 lamports
    expect(sim.finalBalances[SOL_MINT]).toBe('12999980000');
    expect(sim.finalBalances[USDC_MINT]).toBe('322400000'); // 20% of 1,612 USDC
  });

  it('B. Handles 0%, 50%, 100%, 5-decimal token, >100% affordable order, excess precision, and insufficient fee balance', () => {
    // 1. 0% -> Skip
    const zeroSim = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: BASELINE_3_STEP,
      modifications: [
        { targetEventId: 'ev-0', modificationType: 'SCALE_INPUT', customInputAmountBase: '0' },
      ],
      continuationPolicy: 'STRICT_REPLAY',
    });
    expect(zeroSim.events[0]?.status).toBe('SKIPPED');
    expect(zeroSim.finalBalances[SOL_MINT]).toBe('15000000000');

    // 2. 100% -> Unchanged replay
    const unchangedSim = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: BASELINE_3_STEP,
      modifications: [
        {
          targetEventId: 'ev-0',
          modificationType: 'SCALE_INPUT',
          customInputAmountBase: '10000000000',
        },
      ],
      continuationPolicy: 'STRICT_REPLAY',
    });
    expect(unchangedSim.events[0]?.status).toBe('EXECUTED');
    expect(unchangedSim.events[0]?.isModified).toBe(false);
    expect(unchangedSim.finalBalances[USDC_MINT]).toBe('1612000000');

    // 3. 5-decimal token exact parsing + excess precision rejection
    const bonkOk = parseDecimalToBaseUnits('12.34567', 5);
    expect(bonkOk.ok).toBe(true);
    if (bonkOk.ok) expect(formatBaseUnitsExact(bonkOk.baseUnits, 5)).toBe('12.34567');

    const bonkTooPrecise = parseDecimalToBaseUnits('12.345678', 5);
    expect(bonkTooPrecise.ok).toBe(false);

    // 4. Larger than 100% affordable order (12 SOL out of 15 SOL) emits linear estimate warning when no poolContext
    const largerSim = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: BASELINE_3_STEP,
      modifications: [
        {
          targetEventId: 'ev-0',
          modificationType: 'SCALE_INPUT',
          customInputAmountBase: '12000000000',
        },
      ],
      continuationPolicy: 'STRICT_REPLAY',
    });
    expect(largerSim.events[0]?.status).toBe('SCALED');
    expect(largerSim.warnings.some((w) => w.code === 'LARGE_ORDER_LINEAR_ESTIMATE')).toBe(true);

    // 5. Balance that cannot cover fees (10 SOL balance, 10 SOL order + 10000 lamport fee)
    const noFeePreview = previewForkDecision({
      event: BASELINE_3_STEP[0]!,
      balancesBeforeEvent: { [SOL_MINT]: '10000000000' },
      amountInput: '10',
    });
    expect(noFeePreview.valid).toBe(false);
    expect(noFeePreview.sufficientFunds).toBe(false);
  });

  it('C. MANUAL_TIMELINE pauses at 52M vs 26M BONK conflict and supports Sell Available, Skip, and Stop & Compare', () => {
    const pausedSim = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: BASELINE_3_STEP,
      modifications: [
        {
          targetEventId: 'ev-0',
          modificationType: 'SCALE_INPUT',
          customInputAmountBase: '5000000000', // Buy half: 5 SOL -> 26M BONK
        },
      ],
      continuationPolicy: 'MANUAL_TIMELINE',
    });

    expect(pausedSim.pausedConflict).toBeTruthy();
    expect(pausedSim.pausedConflict?.sequenceIndex).toBe(1);
    expect(pausedSim.pausedConflict?.missingMint).toBe(BONK_MINT);
    expect(pausedSim.pausedConflict?.availableAfterFeesBase).toBe('2600000000000');

    // Resolution 1: Sell available 26M BONK
    const sellAvailableSim = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: BASELINE_3_STEP,
      modifications: [
        {
          targetEventId: 'ev-0',
          modificationType: 'SCALE_INPUT',
          customInputAmountBase: '5000000000',
        },
        {
          targetEventId: 'ev-1',
          modificationType: 'SCALE_INPUT',
          customInputAmountBase: pausedSim.pausedConflict!.availableAfterFeesBase,
        },
      ],
      continuationPolicy: 'MANUAL_TIMELINE',
    });
    expect(sellAvailableSim.pausedConflict).toBeNull();
    expect(sellAvailableSim.finalBalances[USDC_MINT]).toBe('806000000');
    expect(sellAvailableSim.finalBalances[SOL_MINT]).toBe('9999980000');

    // Resolution 2: Skip the later sale
    const skipLaterSim = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: BASELINE_3_STEP,
      modifications: [
        {
          targetEventId: 'ev-0',
          modificationType: 'SCALE_INPUT',
          customInputAmountBase: '5000000000',
        },
        { targetEventId: 'ev-1', modificationType: 'SKIP' },
      ],
      continuationPolicy: 'MANUAL_TIMELINE',
    });
    expect(skipLaterSim.pausedConflict).toBeNull();
    expect(skipLaterSim.finalBalances[BONK_MINT]).toBe('2600000000000');

    // Resolution 3: Stop here and compare
    const stopEarlySim = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: BASELINE_3_STEP,
      modifications: [
        {
          targetEventId: 'ev-0',
          modificationType: 'SCALE_INPUT',
          customInputAmountBase: '5000000000',
        },
        {
          targetEventId: 'ev-1',
          modificationType: 'SCALE_INPUT',
          stopAfterEvent: true,
        },
      ],
      continuationPolicy: 'MANUAL_TIMELINE',
    });
    expect(stopEarlySim.stoppedEarlySequenceIndex).toBe(1);
    expect(stopEarlySim.comparison.stoppedEarly).toBe(true);
  });

  it('D. Wait before acting reorders intervening trades; unsupported asset swap returns honest explanation', () => {
    const delayedSim = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '10000000000' },
      baselineEvents: [
        {
          ...BASELINE_3_STEP[0]!,
          id: 'buy-bonk',
          sequenceIndex: 0,
          slot: 100,
          blockTime: 1710000000,
          inputs: { [SOL_MINT]: '6000000000' },
          outputs: { [BONK_MINT]: '4000000000000' },
        },
        {
          ...BASELINE_3_STEP[0]!,
          id: 'sell-bonk',
          sequenceIndex: 1,
          slot: 103,
          blockTime: 1710000300,
          inputs: { [BONK_MINT]: '4000000000000' },
          outputs: { [SOL_MINT]: '7000000000' },
        },
        {
          ...BASELINE_3_STEP[0]!,
          id: 'spend-sol-first',
          sequenceIndex: 2,
          slot: 105,
          blockTime: 1710000500,
          inputs: { [SOL_MINT]: '5000000000' },
          outputs: { [USDC_MINT]: '800000000' },
        },
      ],
      modifications: [
        {
          targetEventId: 'buy-bonk',
          modificationType: 'SCALE_INPUT',
          customInputAmountBase: '6000000000',
          delayToSlot: 110,
          delayToBlockTime: 1710001000,
        },
      ],
      continuationPolicy: 'STRICT_REPLAY',
    });

    // Intervening trades run first (sell-bonk fails w/o BONK, spend-sol-first uses 5 SOL), so delayed 6 SOL buy fails cleanly
    expect(delayedSim.events[0]?.id).toBe('sell-bonk');
    expect(delayedSim.events[1]?.id).toBe('spend-sol-first');
    expect(delayedSim.events[1]?.status).toBe('EXECUTED');
    expect(delayedSim.events[2]?.id).toBe('buy-bonk');
    expect(delayedSim.events[2]?.status).toBe('FAILED_DEPENDENCY');

    // Unsupported asset replacement without route/liquidity quote
    const unsupportedAsset = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: BASELINE_3_STEP,
      modifications: [
        {
          targetEventId: 'ev-0',
          modificationType: 'REPLACE_SWAP',
          replacementOutMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
        },
      ],
      continuationPolicy: 'STRICT_REPLAY',
    });
    expect(unsupportedAsset.events[0]?.status).toBe('FAILED_DEPENDENCY');
    expect(unsupportedAsset.warnings.some((w) => w.code === 'UNSUPPORTED_HISTORICAL_ROUTE')).toBe(true);
  });

  it('E. Operation fingerprint distinguishes distinct amounts and deduplicates identical saves', () => {
    const fp2 = computeDecisionFingerprint({
      walletAddress: USER,
      network: 'mainnet-beta',
      eventIdentity: 'sig0:0:-1',
      normalizedAmountBase: '2000000000',
      continuationPolicy: 'MANUAL_TIMELINE',
    });
    const fp3 = computeDecisionFingerprint({
      walletAddress: USER,
      network: 'mainnet-beta',
      eventIdentity: 'sig0:0:-1',
      normalizedAmountBase: '3000000000',
      continuationPolicy: 'MANUAL_TIMELINE',
    });
    const fp2Repeat = computeDecisionFingerprint({
      walletAddress: USER,
      network: 'mainnet-beta',
      eventIdentity: 'sig0:0:-1',
      normalizedAmountBase: '2000000000',
      continuationPolicy: 'MANUAL_TIMELINE',
    });

    expect(fp2).not.toBe(fp3);
    expect(fp2).toBe(fp2Repeat);
  });
});
