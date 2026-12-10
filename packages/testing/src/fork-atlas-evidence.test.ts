import { describe, expect, it } from 'vitest';
import { findFirstConsequence, type ExplorerBranchRecord } from '@forkmorrow/simulation';
import { SOL_MINT } from '@forkmorrow/protocol-adapters';
import { buildUniverseDiagramSummary } from '../../../apps/api/dist/multi-wallet.js';

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const UNKNOWN_MINT = 'Unkn0wnMint111111111111111111111111111111111';

describe('Fork Atlas: List Diagram Summary & Evidence-Based Shortfalls', () => {
  it('buildUniverseDiagramSummary classifies blocked, held, resized, unchanged, and incomplete/legacy records as UNKNOWN', () => {
    expect(
      buildUniverseDiagramSummary([
        { isBaseline: true, _count: { events: 0 } },
        { isBaseline: false, continuationPolicy: 'STRICT_REPLAY', _count: { events: 0 } },
      ]),
    ).toMatchObject({ outcome: 'UNKNOWN', outcomeLabel: 'Outcome unknown' });

    expect(
      buildUniverseDiagramSummary([
        {
          isBaseline: true,
          events: [
            { sequenceIndex: 0, status: 'EXECUTED', isModified: false },
            { sequenceIndex: 1, status: 'EXECUTED', isModified: false },
            { sequenceIndex: 2, status: 'EXECUTED', isModified: false },
          ],
        },
        {
          isBaseline: false,
          continuationPolicy: 'STRICT_REPLAY',
          events: [
            { sequenceIndex: 0, status: 'EXECUTED', isModified: false },
            { sequenceIndex: 1, status: 'MODIFIED', isModified: true },
            { sequenceIndex: 2, status: 'FAILED_DEPENDENCY', isModified: false },
          ],
        },
      ]),
    ).toMatchObject({ outcome: 'BLOCKED', outcomeLabel: 'Later sale blocked' });

    expect(
      buildUniverseDiagramSummary([
        {
          isBaseline: true,
          events: [
            { sequenceIndex: 0, status: 'EXECUTED', isModified: false },
            { sequenceIndex: 1, status: 'EXECUTED', isModified: false },
            { sequenceIndex: 2, status: 'EXECUTED', isModified: false },
          ],
        },
        {
          isBaseline: false,
          continuationPolicy: 'HOLD_AFTER_FORK',
          events: [
            { sequenceIndex: 0, status: 'EXECUTED', isModified: false },
            { sequenceIndex: 1, status: 'MODIFIED', isModified: true },
            { sequenceIndex: 2, status: 'SKIPPED', isModified: false },
          ],
        },
      ]),
    ).toMatchObject({ outcome: 'HELD', outcomeLabel: 'Tokens held' });

    expect(
      buildUniverseDiagramSummary([
        { isBaseline: true, events: [] },
        {
          isBaseline: false,
          continuationPolicy: 'PROPORTIONAL_REPLAY',
          events: [
            { sequenceIndex: 0, status: 'EXECUTED', isModified: false },
            { sequenceIndex: 1, status: 'MODIFIED', isModified: true },
            { sequenceIndex: 2, status: 'SCALED', isModified: false },
          ],
        },
      ]),
    ).toMatchObject({ outcome: 'RESIZED', outcomeLabel: 'Later trade resized' });

    expect(
      buildUniverseDiagramSummary([
        { isBaseline: true, events: [] },
        {
          isBaseline: false,
          continuationPolicy: 'STRICT_REPLAY',
          events: [
            { sequenceIndex: 0, status: 'EXECUTED', isModified: false },
            { sequenceIndex: 1, status: 'MODIFIED', isModified: true },
            { sequenceIndex: 2, status: 'EXECUTED', isModified: false },
          ],
        },
      ]),
    ).toMatchObject({ outcome: 'UNCHANGED', outcomeLabel: 'No downstream change' });
  });

  it('findFirstConsequence handles non-BONK SOL swaps, transfers, unknown decimals, and exact base-unit shortfalls that round to the same visible value', () => {
    // 1. Non-BONK SOL -> USDC swap + later USDC transfer
    const parentNonBonk: ExplorerBranchRecord = {
      id: 'b-base',
      name: 'Recorded',
      parentBranchId: null,
      isBaseline: true,
      continuationPolicy: 'STRICT_REPLAY',
      evidenceLevel: 'VERIFIED_HISTORY',
      initialBalancesJson: { [SOL_MINT]: '5000000000' },
      events: [
        {
          id: 'e1',
          sequenceIndex: 0,
          slot: '100',
          actionType: 'JUPITER_SWAP',
          status: 'EXECUTED',
          evidenceLevel: 'VERIFIED_HISTORY',
          inputAssetsJson: { [SOL_MINT]: '2000000000' },
          outputAssetsJson: { [USDC_MINT]: '300000000' },
          notes: null,
          isModified: false,
        },
        {
          id: 'e2',
          sequenceIndex: 1,
          slot: '105',
          actionType: 'EXTERNAL_OUTFLOW',
          status: 'EXECUTED',
          evidenceLevel: 'VERIFIED_HISTORY',
          inputAssetsJson: { [USDC_MINT]: '300000000' },
          outputAssetsJson: {},
          notes: null,
          isModified: false,
        },
      ],
    };
    const childNonBonk: ExplorerBranchRecord = {
      id: 'b-alt',
      name: 'Spent 1 SOL',
      parentBranchId: 'b-base',
      isBaseline: false,
      continuationPolicy: 'STRICT_REPLAY',
      evidenceLevel: 'MARKET_BASED_SIMULATION',
      events: [
        {
          id: 'e1-alt',
          sequenceIndex: 0,
          slot: '100',
          actionType: 'JUPITER_SWAP',
          status: 'MODIFIED',
          evidenceLevel: 'MARKET_BASED_SIMULATION',
          inputAssetsJson: { [SOL_MINT]: '1000000000' },
          outputAssetsJson: { [USDC_MINT]: '150000000' },
          notes: null,
          isModified: true,
        },
        {
          id: 'e2-alt',
          sequenceIndex: 1,
          slot: '105',
          actionType: 'EXTERNAL_OUTFLOW',
          status: 'FAILED_DEPENDENCY',
          evidenceLevel: 'MARKET_BASED_SIMULATION',
          inputAssetsJson: { [USDC_MINT]: '300000000' },
          outputAssetsJson: {},
          notes: null,
          isModified: false,
        },
      ],
    };
    const resNonBonk = findFirstConsequence(childNonBonk, parentNonBonk);
    expect(resNonBonk.found).toBe(true);
    expect(resNonBonk.explanation).not.toContain('BONK');
    expect(resNonBonk.explanation).toContain('transfer');
    expect(resNonBonk.shortfall?.shortfallBase).toBe('150000000');

    // 2. Unknown decimals remain unavailable (never guessed as 6 or 9)
    const parentUnknown: ExplorerBranchRecord = {
      id: 'b-unk-base',
      name: 'Recorded',
      parentBranchId: null,
      isBaseline: true,
      continuationPolicy: 'STRICT_REPLAY',
      evidenceLevel: 'VERIFIED_HISTORY',
      initialBalancesJson: { [UNKNOWN_MINT]: '500' },
      events: [
        {
          id: 'u0',
          sequenceIndex: 0,
          slot: '199',
          actionType: 'EXTERNAL_INFLOW',
          status: 'EXECUTED',
          evidenceLevel: 'VERIFIED_HISTORY',
          inputAssetsJson: {},
          outputAssetsJson: {},
          notes: null,
          isModified: false,
        },
        {
          id: 'u1',
          sequenceIndex: 1,
          slot: '200',
          actionType: 'JUPITER_SWAP',
          status: 'EXECUTED',
          evidenceLevel: 'VERIFIED_HISTORY',
          inputAssetsJson: { [UNKNOWN_MINT]: '500' },
          outputAssetsJson: {},
          notes: null,
          isModified: false,
        },
      ],
    };
    const childUnknown: ExplorerBranchRecord = {
      id: 'b-unk-alt',
      name: 'Blocked',
      parentBranchId: 'b-unk-base',
      isBaseline: false,
      continuationPolicy: 'STRICT_REPLAY',
      evidenceLevel: 'MARKET_BASED_SIMULATION',
      events: [
        {
          id: 'u0-alt',
          sequenceIndex: 0,
          slot: '199',
          actionType: 'EXTERNAL_INFLOW',
          status: 'MODIFIED',
          evidenceLevel: 'MARKET_BASED_SIMULATION',
          inputAssetsJson: {},
          outputAssetsJson: {},
          notes: null,
          isModified: true,
        },
        {
          id: 'u1-alt',
          sequenceIndex: 1,
          slot: '200',
          actionType: 'JUPITER_SWAP',
          status: 'FAILED_DEPENDENCY',
          evidenceLevel: 'MARKET_BASED_SIMULATION',
          inputAssetsJson: { [UNKNOWN_MINT]: '500' },
          outputAssetsJson: {},
          notes: null,
          isModified: false,
        },
      ],
    };
    const resUnknown = findFirstConsequence(childUnknown, parentUnknown);
    expect(resUnknown.shortfall?.decimalsVerified).toBe(false);
    expect(resUnknown.shortfall?.requiredFormatted).toContain('Quantity unavailable');
    expect(resUnknown.explanation).toContain('decimals are unavailable');

    // 3. Two amounts that round to the same visible value (1.000001 SOL vs 1.000000 SOL) still report exact nonzero shortfall
    const parentTiny: ExplorerBranchRecord = {
      id: 'b-tiny-base',
      name: 'Recorded',
      parentBranchId: null,
      isBaseline: true,
      continuationPolicy: 'STRICT_REPLAY',
      evidenceLevel: 'VERIFIED_HISTORY',
      initialBalancesJson: { [SOL_MINT]: '1000000000' }, // 1.000000 SOL
      events: [
        {
          id: 't1',
          sequenceIndex: 0,
          slot: '300',
          actionType: 'EXTERNAL_INFLOW',
          status: 'EXECUTED',
          evidenceLevel: 'VERIFIED_HISTORY',
          inputAssetsJson: {},
          outputAssetsJson: {},
          notes: null,
          isModified: false,
        },
        {
          id: 't2',
          sequenceIndex: 1,
          slot: '301',
          actionType: 'JUPITER_SWAP',
          status: 'EXECUTED',
          evidenceLevel: 'VERIFIED_HISTORY',
          inputAssetsJson: { [SOL_MINT]: '1000001000' }, // 1.000001 SOL -> rounds to 1 SOL at 4dp
          outputAssetsJson: {},
          notes: null,
          isModified: false,
        },
      ],
    };
    const childTiny: ExplorerBranchRecord = {
      id: 'b-tiny-alt',
      name: 'Tiny Shortfall',
      parentBranchId: 'b-tiny-base',
      isBaseline: false,
      continuationPolicy: 'STRICT_REPLAY',
      evidenceLevel: 'MARKET_BASED_SIMULATION',
      events: [
        {
          id: 't1-alt',
          sequenceIndex: 0,
          slot: '300',
          actionType: 'EXTERNAL_INFLOW',
          status: 'MODIFIED',
          evidenceLevel: 'MARKET_BASED_SIMULATION',
          inputAssetsJson: {},
          outputAssetsJson: {},
          notes: null,
          isModified: true,
        },
        {
          id: 't2-alt',
          sequenceIndex: 1,
          slot: '301',
          actionType: 'JUPITER_SWAP',
          status: 'FAILED_DEPENDENCY',
          evidenceLevel: 'MARKET_BASED_SIMULATION',
          inputAssetsJson: { [SOL_MINT]: '1000001000' },
          outputAssetsJson: {},
          notes: null,
          isModified: false,
        },
      ],
    };
    const resTiny = findFirstConsequence(childTiny, parentTiny);
    expect(resTiny.shortfall?.hasNonzeroShortfall).toBe(true);
    expect(resTiny.shortfall?.shortfallBase).toBe('1000');
    expect(resTiny.shortfall?.shortfallFormatted).toBe('0.000001 SOL');
  });
});
