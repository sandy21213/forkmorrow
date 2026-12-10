import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FORKMORROW_TOKENS } from '../../../packages/ui/dist/index.js';
import {
  buildRealitySceneLayout,
  classifyBranchEventsVsParent,
  computeBranchHoldingsAtStep,
  describeRecordedEvent,
  findFirstConsequence,
  GUIDED_DEMO_FALLBACK_BRANCHES,
  orderGuidedBranches,
  parseGuidedExplorerParams,
  resolveBranchByDecisionKey,
  serializeGuidedExplorerParams,
  type ExplorerBranchRecord,
  type ExplorerEventNode,
} from '@forkmorrow/simulation';
import { normalizeUniverseLabels } from '../../../apps/api/dist/helpers.js';

const ROOT = resolve(import.meta.dirname, '../../..');
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

describe('Reality Explorer Remaining Fixes & Behavioral Regressions', () => {
  it('1. Personal-wallet fixture renders non-BONK swap & transfer copy with zero hardcoded demo strings', () => {
    const swapEv: ExplorerEventNode = {
      id: 'personal-ev-1',
      eventIdentity: 'PersonalSig111:0:0',
      sequenceIndex: 0,
      slot: '301000100',
      blockTime: '2025-01-15T12:00:00Z',
      originalSignature: 'PersonalSig111',
      actionType: 'ORCA_SWAP',
      protocolSlug: 'orca',
      status: 'EXECUTED',
      evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      inputAssetsJson: { [SOL_MINT]: '4500000000' },
      outputAssetsJson: { [USDC_MINT]: '640000000' },
      decimalsByMintJson: { [SOL_MINT]: 9, [USDC_MINT]: 6 },
      feeLamports: '5000',
      notes: null,
      isModified: false,
    };
    const transferEv: ExplorerEventNode = {
      id: 'personal-ev-2',
      eventIdentity: 'PersonalSig222:0:0',
      sequenceIndex: 1,
      slot: '301000200',
      blockTime: '2025-01-16T12:00:00Z',
      originalSignature: 'PersonalSig222',
      actionType: 'EXTERNAL_OUTFLOW',
      protocolSlug: 'spl-token',
      status: 'EXECUTED',
      evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      inputAssetsJson: { [USDC_MINT]: '250000000' },
      outputAssetsJson: {},
      decimalsByMintJson: { [USDC_MINT]: 6 },
      feeLamports: '5000',
      notes: null,
      isModified: false,
    };

    const swapDesc = describeRecordedEvent(swapEv);
    expect(swapDesc.headline).toBe('Swapped 4.5 SOL for 640 USDC');
    expect(swapDesc.description).toContain('Jan 15, 2025');
    expect(swapDesc.headline).not.toMatch(/BONK|52M|10 SOL/i);

    const txDesc = describeRecordedEvent(transferEv);
    expect(txDesc.headline).toBe('Transferred 250 USDC');
    expect(txDesc.description).toContain('Jan 16, 2025');
    expect(txDesc.description).not.toMatch(/BONK|sale/i);

    // RealityExplorer.tsx must not contain hardcoded demo BONK strings
    const explorerSrc = readFileSync(
      resolve(ROOT, 'apps/web/src/components/RealityExplorer.tsx'),
      'utf8'
    );
    expect(explorerSrc).not.toContain('Original recorded trade (10 SOL');
    expect(explorerSrc).not.toContain('52M BONK');
  });

  it('2. Distinct 50% branches (Strict Replay vs Hold After Fork) & reveal=0/1 URL round-trip', () => {
    const apiBranches: ExplorerBranchRecord[] = [
      GUIDED_DEMO_FALLBACK_BRANCHES[3]!, // SKIP_STRICT
      GUIDED_DEMO_FALLBACK_BRANCHES[2]!, // BUY_LESS_HOLD
      GUIDED_DEMO_FALLBACK_BRANCHES[0]!, // ORIGINAL
      GUIDED_DEMO_FALLBACK_BRANCHES[1]!, // BUY_LESS_STRICT
    ];
    const ordered = orderGuidedBranches(apiBranches);
    expect(ordered.map((b) => b.id)).toEqual([
      'guided-reality-01',
      'guided-reality-02',
      'guided-reality-03',
      'guided-reality-04',
    ]);

    const strictRes = resolveBranchByDecisionKey(ordered, 'BUY_LESS_STRICT');
    const holdRes = resolveBranchByDecisionKey(ordered, 'BUY_LESS_HOLD');
    const skipRes = resolveBranchByDecisionKey(ordered, 'SKIP_STRICT');
    expect(strictRes.branch?.continuationPolicy).toBe('STRICT_REPLAY');
    expect(holdRes.branch?.continuationPolicy).toBe('HOLD_AFTER_FORK');
    expect(skipRes.branch?.id).toBe('guided-reality-04');
    expect(strictRes.branch?.id).not.toBe(holdRes.branch?.id);

    // Policy-specific explanations
    const strictExplain = findFirstConsequence(strictRes.branch, ordered[0]);
    expect(strictExplain.explanation).toContain('Strict Replay');
    expect(strictExplain.explanation).toContain('26M BONK');
    expect(strictExplain.explanation).toContain('52M BONK');

    const holdExplain = findFirstConsequence(holdRes.branch, ordered[0]);
    expect(holdExplain.explanation).toContain('Hold After Fork');
    expect(holdExplain.explanation).toContain('kept 26M BONK');
    expect(holdExplain.explanation).toContain('did not attempt');

    // URL serialization & parsing preserve exact policy + reveal=0 / reveal=1
    const qsHidden = serializeGuidedExplorerParams({
      reality: 'BUY_LESS_HOLD',
      event: 1,
      reveal: false,
    });
    const parsedHidden = parseGuidedExplorerParams(qsHidden);
    expect(parsedHidden.reality).toBe('BUY_LESS_HOLD');
    expect(parsedHidden.eventSeq).toBe(1);
    expect(parsedHidden.reveal).toBe(false);

    const qsRevealed = serializeGuidedExplorerParams({
      reality: 'BUY_LESS_STRICT',
      event: 2,
      reveal: true,
    });
    const parsedRevealed = parseGuidedExplorerParams(qsRevealed);
    expect(parsedRevealed.reality).toBe('BUY_LESS_STRICT');
    expect(parsedRevealed.eventSeq).toBe(2);
    expect(parsedRevealed.reveal).toBe(true);
  });

  it('3. Nested fork: grandchild with inherited SCALED event selects the later genuinely changed event', () => {
    const makeEv = (
      id: string,
      seq: number,
      status: string,
      inAmt: string,
      isModified = false
    ): ExplorerEventNode => ({
      id,
      eventIdentity: `sig-${seq}:0:0`,
      sequenceIndex: seq,
      slot: String(200 + seq),
      blockTime: `2024-03-0${seq + 1}T10:00:00Z`,
      actionType: 'JUPITER_SWAP',
      status,
      evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      inputAssetsJson: { [USDC_MINT]: inAmt },
      outputAssetsJson: { [SOL_MINT]: '1000000000' },
      decimalsByMintJson: { [USDC_MINT]: 6, [SOL_MINT]: 9 },
      feeLamports: '5000',
      isModified,
      notes: null,
    });

    const baseline: ExplorerBranchRecord = {
      id: 'b-base',
      name: 'Original',
      parentBranchId: null,
      isBaseline: true,
      continuationPolicy: 'STRICT_REPLAY',
      evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      initialBalancesJson: { [USDC_MINT]: '1000000000', [SOL_MINT]: '1000000000' },
      events: [
        makeEv('b0', 0, 'EXECUTED', '100000000'),
        makeEv('b1', 1, 'EXECUTED', '200000000'),
        makeEv('b2', 2, 'EXECUTED', '300000000'),
        makeEv('b3', 3, 'EXECUTED', '400000000'),
      ],
    };

    // Child forks at seq 1 and scales seq 2 & seq 3
    const child: ExplorerBranchRecord = {
      id: 'b-child',
      name: 'Child',
      parentBranchId: 'b-base',
      isBaseline: false,
      continuationPolicy: 'PROPORTIONAL_REPLAY',
      evidenceLevel: 'MARKET_BASED_SIMULATION',
      initialBalancesJson: { [USDC_MINT]: '1000000000', [SOL_MINT]: '1000000000' },
      events: [
        makeEv('c0', 0, 'EXECUTED', '100000000'),
        makeEv('c1', 1, 'SCALED', '100000000', true),
        makeEv('c2', 2, 'SCALED', '150000000', true),
        makeEv('c3', 3, 'SCALED', '200000000', true),
      ],
    };

    // Grandchild forks from child at seq 1 (or seq 2): inherits identical seq 2 SCALED (150 USDC), genuinely changes seq 3 (to 80 USDC)!
    const grandchild: ExplorerBranchRecord = {
      id: 'b-grandchild',
      name: 'Grandchild',
      parentBranchId: 'b-child',
      isBaseline: false,
      continuationPolicy: 'MANUAL_TIMELINE',
      evidenceLevel: 'MARKET_BASED_SIMULATION',
      initialBalancesJson: { [USDC_MINT]: '1000000000', [SOL_MINT]: '1000000000' },
      events: [
        makeEv('g0', 0, 'EXECUTED', '100000000'),
        makeEv('g1', 1, 'SCALED', '50000000', true),
        makeEv('g2', 2, 'SCALED', '150000000', true), // identical to child!
        makeEv('g3', 3, 'SCALED', '80000000', true),  // genuinely changed vs child (200 -> 80)!
      ],
    };

    const finding = findFirstConsequence(grandchild, child);
    expect(finding.found).toBe(true);
    expect(finding.sequenceIndex).toBe(3); // Must NOT select inherited seq 2!

    // Divergence classification on grandchild vs child
    const classified = classifyBranchEventsVsParent(grandchild, child);
    expect(classified.map((c) => c.role)).toEqual([
      'UNCHANGED',
      'FORK_POINT',
      'UNCHANGED',
      'FIRST_CONSEQUENCE',
    ]);

    // Unchanged child reports honestly
    const unchangedChild: ExplorerBranchRecord = {
      ...child,
      id: 'b-unchanged-child',
      parentBranchId: 'b-child',
      events: child.events.map((e) => ({ ...e, id: `u-${e.sequenceIndex}` })),
    };
    const none = findFirstConsequence(unchangedChild, child);
    expect(none.found).toBe(false);
    expect(none.explanation).toBe('No later transaction changed after this decision.');
  });

  it('4. Legacy label normalization, Spectrum holdings, and zero-gradient / reveal-gate invariants hold', () => {
    const demoNormalized = normalizeUniverseLabels({
      isIllustrative: true,
      branches: [
        {
          isBaseline: false,
          name: 'E2E Skip BONK Test',
          events: [{ notes: 'E2E test skip', status: 'SKIPPED' }],
        },
      ],
    });
    expect(demoNormalized.branches?.[0]?.name).toBe('Skip the BONK purchase');
    expect(demoNormalized.branches?.[0]?.events?.[0]?.notes).not.toContain('E2E');

    const snapshots = computeBranchHoldingsAtStep(GUIDED_DEMO_FALLBACK_BRANCHES, 1, {
      [SOL_MINT]: 9,
      [BONK_MINT]: 5,
      [USDC_MINT]: 6,
    });
    expect(snapshots.length).toBe(4);
    expect(snapshots[1]!.holdings.find((h) => h.symbol === 'BONK')?.formatted).toBe('26M BONK');

    expect(FORKMORROW_TOKENS.colors.obsidian).toBe('#080B10');
    const canvasSrc = readFileSync(
      resolve(ROOT, 'apps/web/src/components/RealityExplorerCanvas.tsx'),
      'utf8'
    );
    expect(canvasSrc).not.toMatch(/createLinearGradient|createRadialGradient|linear-gradient|radial-gradient/i);
    expect(canvasSrc).toContain('hideAfterSeq');
  });
});
