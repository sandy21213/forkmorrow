import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  applyLedgerEvent,
  createInitialLedgerState,
  reconstructBackward,
  reconcileState,
  replayLedgerEvents,
  sortLedgerEvents,
  type DeterministicLedgerEvent,
} from '@forkmorrow/ledger';
import { SOL_MINT } from '@forkmorrow/protocol-adapters';

const WALLET = 'Wa11etTest111111111111111111111111111111111';

describe('Deterministic Ledger & Property-Based Invariants', () => {
  it('orders events deterministically by (network, slot, txIndex, ixIndex, innerIxIndex), not timestamp', () => {
    const e1: DeterministicLedgerEvent = {
      id: '1',
      signature: 'zzzz',
      network: 'mainnet-beta',
      slot: 100,
      txIndex: 2,
      ixIndex: 0,
      innerIxIndex: -1,
      blockTime: 1000,
      eventType: 'INFLOW',
      mintAddress: SOL_MINT,
      decimals: 9,
      amountBase: '100',
      direction: 'INFLOW',
      isExternalFlow: true,
      protocolSlug: 'system-program',
      succeeded: true,
      evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
    };
    const e2: DeterministicLedgerEvent = { ...e1, id: '2', signature: 'aaaa', slot: 100, txIndex: 1, blockTime: 2000 };
    const sorted = sortLedgerEvents([e1, e2]);
    expect(sorted.map((e) => e.id)).toEqual(['2', '1']);
  });

  it('rejects negative balances unless explicitly flagged', () => {
    const state = createInitialLedgerState(WALLET);
    const outflow: DeterministicLedgerEvent = {
      id: 'out1',
      signature: 'sig',
      network: 'mainnet-beta',
      slot: 10,
      txIndex: 0,
      ixIndex: 0,
      innerIxIndex: -1,
      blockTime: 1700000000,
      eventType: 'OUTFLOW',
      mintAddress: SOL_MINT,
      decimals: 9,
      amountBase: '5000',
      direction: 'OUTFLOW',
      isExternalFlow: true,
      protocolSlug: 'system-program',
      succeeded: true,
      evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
    };
    expect(() => applyLedgerEvent(state, outflow)).toThrow(/Insufficient balance/);
  });

  it('failed transactions deduct fee but never transfer assets', () => {
    const events: DeterministicLedgerEvent[] = [
      {
        id: 'in',
        signature: 's1',
        network: 'mainnet-beta',
        slot: 1,
        txIndex: 0,
        ixIndex: 0,
        innerIxIndex: -1,
        blockTime: 100,
        eventType: 'INFLOW',
        mintAddress: SOL_MINT,
        decimals: 9,
        amountBase: '1000000',
        direction: 'INFLOW',
        isExternalFlow: true,
        protocolSlug: 'system-program',
        succeeded: true,
        evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      },
      {
        id: 'fail-fee',
        signature: 's2',
        network: 'mainnet-beta',
        slot: 2,
        txIndex: 0,
        ixIndex: -1,
        innerIxIndex: -1,
        blockTime: 101,
        eventType: 'NETWORK_FEE',
        mintAddress: SOL_MINT,
        decimals: 9,
        amountBase: '5000',
        direction: 'FEE',
        isExternalFlow: false,
        protocolSlug: 'system-program',
        succeeded: false,
        evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      },
      {
        id: 'fail-out',
        signature: 's2',
        network: 'mainnet-beta',
        slot: 2,
        txIndex: 0,
        ixIndex: 0,
        innerIxIndex: -1,
        blockTime: 101,
        eventType: 'OUTFLOW',
        mintAddress: SOL_MINT,
        decimals: 9,
        amountBase: '900000',
        direction: 'OUTFLOW',
        isExternalFlow: true,
        protocolSlug: 'system-program',
        succeeded: false,
        evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
      },
    ];
    const { finalState } = replayLedgerEvents(WALLET, events);
    expect(finalState.balances[SOL_MINT]).toBe('995000');
  });

  it('reconcileState detects exact discrepancies without inserting fake adjustments', () => {
    const { finalState } = replayLedgerEvents(WALLET, []);
    const report = reconcileState(finalState, { [SOL_MINT]: '1000000000' }, 250);
    expect(report.status).toBe('DISCREPANCY_DETECTED');
    expect(report.discrepancies[0]?.deltaBase).toBe('1000000000');
  });

  it('Property: forward replay + backward reconstruction always recovers initial zero state', () => {
    fc.assert(
      fc.property(
        fc.array(fc.bigInt({ min: 1n, max: 1_000_000_000n }), { minLength: 1, maxLength: 20 }),
        (amounts) => {
          const events: DeterministicLedgerEvent[] = amounts.map((amt, i) => ({
            id: `ev-${i}`,
            signature: `sig-${i}`,
            network: 'mainnet-beta',
            slot: 100 + i,
            txIndex: 0,
            ixIndex: 0,
            innerIxIndex: -1,
            blockTime: 1700000000 + i,
            eventType: 'EXTERNAL_INFLOW',
            mintAddress: SOL_MINT,
            decimals: 9,
            amountBase: amt.toString(),
            direction: 'INFLOW',
            isExternalFlow: true,
            protocolSlug: 'system-program',
            succeeded: true,
            evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
          }));

          const run1 = replayLedgerEvents(WALLET, events);
          const run2 = replayLedgerEvents(WALLET, events);
          expect(run1.finalState.stateHash).toBe(run2.finalState.stateHash);

          const recovered = reconstructBackward(run1.finalState, events);
          expect(BigInt(recovered.balances[SOL_MINT] ?? '0')).toBe(0n);
        }
      )
    );
  });
});
