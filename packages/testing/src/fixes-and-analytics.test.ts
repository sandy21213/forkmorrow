import { describe, it, expect } from 'vitest';
import { resolveBalancesBeforeInstruction } from '@forkmorrow/reconstruction';
import {
  formatBaseUnitsExact,
  parseDecimalToBaseUnits,
  previewForkDecision,
  runCounterfactualSimulation,
  type TimelineActionEvent,
} from '@forkmorrow/simulation';
import type { RawSolanaTransaction } from '@forkmorrow/solana';
import {
  computeFunnelMetrics,
  sanitizeAnalyticsPayload,
  type AnalyticsEventRecord,
} from '../../../apps/api/dist/analytics.js';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const UNKNOWN_MINT = 'UnknownMint111111111111111111111111111111111';
const USER = 'User1111111111111111111111111111111111111111';

describe('BONK Preview Decimals, Holdings Ownership & Analytics Regressions', () => {
  it('1. Legacy demo event missing decimalsByMint resolves BONK (5 decimals): 10 SOL -> 52M, 5 SOL -> 26M, 2 SOL -> 10.4M', () => {
    // Legacy event has empty decimalsByMint ({}), simulating old saved demo rows
    const legacyEvent: TimelineActionEvent = {
      id: 'legacy-bonk-ev',
      sequenceIndex: 1,
      slot: 251245100,
      blockTime: 1710000000,
      actionType: 'JUPITER_SWAP',
      protocolSlug: 'jupiter-v6',
      isExternalFlow: false,
      inputs: { [SOL_MINT]: '10000000000' }, // 10 SOL
      outputs: { [BONK_MINT]: '5200000000000' }, // 52M BONK (5 decimals)
      feeLamports: '10000',
      decimalsByMint: {},
    };

    const p10 = previewForkDecision({
      event: legacyEvent,
      balancesBeforeEvent: { [SOL_MINT]: '15000000000' },
      amountInput: '10',
    });
    expect(p10.outputDecimalsKnown).toBe(true);
    expect(p10.outputDecimals).toBe(5);
    expect(formatBaseUnitsExact(BigInt(p10.estimatedOutputBase), p10.outputDecimals)).toBe('52000000');

    const p5 = previewForkDecision({
      event: legacyEvent,
      balancesBeforeEvent: { [SOL_MINT]: '15000000000' },
      amountInput: '5',
    });
    expect(p5.outputDecimals).toBe(5);
    expect(formatBaseUnitsExact(BigInt(p5.estimatedOutputBase), p5.outputDecimals)).toBe('26000000');

    const p2 = previewForkDecision({
      event: legacyEvent,
      balancesBeforeEvent: { [SOL_MINT]: '15000000000' },
      amountInput: '2',
    });
    expect(p2.outputDecimals).toBe(5);
    expect(formatBaseUnitsExact(BigInt(p2.estimatedOutputBase), p2.outputDecimals)).toBe('10400000');

    // Unknown output mint must NOT silently pretend 6 decimals
    const unknownEvent: TimelineActionEvent = {
      ...legacyEvent,
      outputs: { [UNKNOWN_MINT]: '1000000' },
    };
    const pUnknown = previewForkDecision({
      event: unknownEvent,
      balancesBeforeEvent: { [SOL_MINT]: '15000000000' },
      amountInput: '2',
    });
    expect(pUnknown.outputDecimalsKnown).toBe(false);
  });

  it('2. Demo 2 SOL -> pause -> Sell available / Custom / Skip / Stop & Compare with exact base units', () => {
    const events: TimelineActionEvent[] = [
      {
        id: 'ev-0',
        sequenceIndex: 0,
        slot: 100,
        blockTime: 1710000000,
        actionType: 'SWAP',
        protocolSlug: 'jupiter-v6',
        isExternalFlow: false,
        inputs: { [SOL_MINT]: '10000000000' },
        outputs: { [BONK_MINT]: '5200000000000' },
        feeLamports: '10000',
        decimalsByMint: { [SOL_MINT]: 9, [BONK_MINT]: 5, [USDC_MINT]: 6 },
      },
      {
        id: 'ev-1',
        sequenceIndex: 1,
        slot: 110,
        blockTime: 1710001000,
        actionType: 'SWAP',
        protocolSlug: 'raydium',
        isExternalFlow: false,
        inputs: { [BONK_MINT]: '5200000000000' },
        outputs: { [USDC_MINT]: '1612000000' },
        feeLamports: '10000',
        decimalsByMint: { [SOL_MINT]: 9, [BONK_MINT]: 5, [USDC_MINT]: 6 },
      },
    ];

    const paused = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: events,
      modifications: [
        { targetEventId: 'ev-0', modificationType: 'SCALE_INPUT', customInputAmountBase: '2000000000' },
      ],
      continuationPolicy: 'MANUAL_TIMELINE',
    });
    expect(paused.pausedConflict?.availableAfterFeesBase).toBe('1040000000000'); // 10.4M BONK

    // Exact 5-decimal custom sale amount (no JS float error)
    const customParsed = parseDecimalToBaseUnits('5000000.12345', 5);
    expect(customParsed.ok).toBe(true);
    if (!customParsed.ok) return;
    expect(customParsed.baseUnits.toString()).toBe('500000012345');

    const resolvedCustom = runCounterfactualSimulation({
      walletAddress: USER,
      initialBalances: { [SOL_MINT]: '15000000000' },
      baselineEvents: events,
      modifications: [
        { targetEventId: 'ev-0', modificationType: 'SCALE_INPUT', customInputAmountBase: '2000000000' },
        { targetEventId: 'ev-1', modificationType: 'SCALE_INPUT', customInputAmountBase: customParsed.baseUnits.toString() },
      ],
      continuationPolicy: 'MANUAL_TIMELINE',
    });
    expect(resolvedCustom.pausedConflict).toBeNull();
    expect(resolvedCustom.finalBalances[BONK_MINT]).toBe('539999987655');
  });

  it('3. Requires affirmative token account owner & distinguishes single-tx accounts from total holdings', () => {
    const txMissingOwner: RawSolanaTransaction = {
      signature: 'MissingOwnerSig1111111111111111111111111111111',
      slot: 265000200,
      txIndex: 0,
      blockTime: 1710030000,
      succeeded: true,
      err: null,
      feeLamports: '10000',
      computeUnitsConsumed: 20000,
      version: 0,
      sourceProvider: 'helius',
      accountKeys: [{ pubkey: USER, signer: true, writable: true }],
      preBalances: ['5000000000'],
      postBalances: ['4999990000'],
      preTokenBalances: [
        {
          accountIndex: 0,
          mint: BONK_MINT,
          // Missing owner must NOT be assumed owned by USER
          owner: '',
          uiTokenAmount: { amount: '99900000', decimals: 5, uiAmountString: '999' },
        },
        {
          accountIndex: 1,
          mint: USDC_MINT,
          owner: USER,
          uiTokenAmount: { amount: '5000000', decimals: 6, uiAmountString: '5' },
        },
      ],
      postTokenBalances: [],
      instructions: [],
      innerInstructions: [],
      logMessages: [],
    };

    const res = resolveBalancesBeforeInstruction({ walletAddress: USER, tx: txMissingOwner });
    expect(res.holdingsVerifiedByMint[BONK_MINT]).toBeUndefined();
    expect(res.balances[BONK_MINT]).toBeUndefined();
    expect(res.holdingsVerifiedByMint[USDC_MINT]).toBe(true);
    expect(res.accountScope).toBe('SINGLE_TX_ACCOUNTS');
    expect(res.totalHoldingsVerifiedByMint[USDC_MINT]).toBe(false);
  });

  it('4. Analytics sanitization strips private values & non-opaque dedupeKeys', () => {
    const bad = sanitizeAnalyticsPayload({
      eventName: 'valid_decision_preview',
      dedupeKey: 'demo-prev-2000000000', // embeds token amount -> rejected!
      properties: {
        surface: 'demo',
        walletAddress: USER,
        balance: '15000000000',
        branchName: 'My 2 SOL fork',
        customNote: 'Bought 10 SOL BONK',
      },
    });
    expect(bad.ok).toBe(false);

    const badEvent = sanitizeAnalyticsPayload({ eventName: 'arbitrary_event' });
    expect(badEvent.ok).toBe(false);
  });

  it('5. Funnel metrics: exact 24h-168h window, guest claim unification, >5000 events, and empty cohort label', () => {
    const BASE = Date.parse('2026-12-01T00:00:00Z');
    const HOUR = 3_600_000;
    const NOW = BASE + 25 * 24 * HOUR; // 25 days after BASE

    // Empty cohort -> "Not enough data"
    const empty = computeFunnelMetrics([], NOW);
    expect(empty.demoToConsequence.displayLabel).toBe('Not enough data');
    expect(empty.returnedWithin7Days.displayLabel).toBe('Not enough data');

    const guestMap = new Map<string, string>([['guest-1', 'user-1']]);
    const events: AnalyticsEventRecord[] = [
      // Person 1 (guest-1 later claims user-1): demo -> consequence -> replay_completed -> returns in new visit at 24h
      { userId: null, sessionId: 'guest-1', visitId: 'vis_p1_1', schemaVersion: 2, eventName: 'demo_started', createdAt: new Date(BASE) },
      { userId: null, sessionId: 'guest-1', visitId: 'vis_p1_1', schemaVersion: 2, eventName: 'consequence_revealed', createdAt: new Date(BASE + 1000) },
      { userId: 'user-1', sessionId: 'guest-1', visitId: 'vis_p1_1', schemaVersion: 2, eventName: 'replay_completed', createdAt: new Date(BASE + 2000) },
      { userId: 'user-1', sessionId: null, visitId: 'vis_p1_2', schemaVersion: 2, eventName: 'saved_timeline_resumed', createdAt: new Date(BASE + 2000 + 24 * HOUR) },

      // Person 2: returns at 23h ONLY (too early) and 169h (too late) -> does NOT qualify for 7d return
      { userId: 'user-2', sessionId: null, visitId: 'vis_p2_1', schemaVersion: 2, eventName: 'replay_completed', createdAt: new Date(BASE) },
      { userId: 'user-2', sessionId: null, visitId: 'vis_p2_2', schemaVersion: 2, eventName: 'saved_timeline_resumed', createdAt: new Date(BASE + 23 * HOUR) },
      { userId: 'user-2', sessionId: null, visitId: 'vis_p2_3', schemaVersion: 2, eventName: 'saved_timeline_resumed', createdAt: new Date(BASE + 169 * HOUR) },

      // Person 3: second_decision_completed WITHOUT demo_started -> must NOT inflate secondDecision numerator
      { userId: 'user-3', sessionId: null, visitId: 'vis_p3_1', schemaVersion: 2, eventName: 'second_decision_completed', createdAt: new Date(BASE) },

      // Person 4: completed replay only 2 days ago (< 7d observation window) -> excluded from 7d denominator
      { userId: 'user-4', sessionId: null, visitId: 'vis_p4_1', schemaVersion: 2, eventName: 'replay_completed', createdAt: new Date(NOW - 48 * HOUR) },
      { userId: 'user-4', sessionId: null, visitId: 'vis_p4_2', schemaVersion: 2, eventName: 'saved_timeline_resumed', createdAt: new Date(NOW - 12 * HOUR) },
    ];

    // Add >5,200 extra same-visit events for user-bulk (day 20 return test + >5000 pagination scale check)
    for (let i = 0; i < 5200; i++) {
      events.push({
        userId: 'user-bulk',
        sessionId: null,
        visitId: 'vis_bulk_1',
        schemaVersion: 2,
        eventName: i === 0 ? 'replay_completed' : 'valid_decision_preview',
        createdAt: new Date(BASE + i * 100), // all within 9 minutes (same visit)
      });
    }
    // Day 20 return for user-bulk (outside 168h window) -> does NOT count
    events.push({
      userId: 'user-bulk',
      sessionId: null,
      visitId: 'vis_bulk_2',
      schemaVersion: 2,
      eventName: 'saved_timeline_resumed',
      createdAt: new Date(BASE + 20 * 24 * HOUR),
    });

    const report = computeFunnelMetrics(events, NOW, guestMap);
    expect(report.demoToConsequence.denominator).toBe(1);
    expect(report.demoToConsequence.numerator).toBe(1);
    expect(report.secondDecision.numerator).toBe(0); // user-3 had no demo_started!
    // Eligible 7d cohort: user-1 (returned at 24h), user-2 (23h & 169h don't qualify), user-bulk (day 20 doesn't qualify). user-4 (<7d) excluded.
    expect(report.returnedWithin7Days.denominator).toBe(3);
    expect(report.returnedWithin7Days.numerator).toBe(1);
  });
});
