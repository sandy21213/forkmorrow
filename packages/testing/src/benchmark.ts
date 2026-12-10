import { performance } from 'node:perf_hooks';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { replayLedgerEvents, type DeterministicLedgerEvent } from '@forkmorrow/ledger';
import { runCounterfactualSimulation, type TimelineActionEvent } from '@forkmorrow/simulation';
import { SOL_MINT } from '@forkmorrow/protocol-adapters';

function buildSyntheticEvents(count: number): {
  ledger: DeterministicLedgerEvent[];
  timeline: TimelineActionEvent[];
} {
  const ledger: DeterministicLedgerEvent[] = [];
  const timeline: TimelineActionEvent[] = [];

  ledger.push({
    id: 'init',
    signature: 'sig-init',
    network: 'mainnet-beta',
    slot: 250_000_000,
    txIndex: 0,
    ixIndex: 0,
    innerIxIndex: -1,
    blockTime: 1709000000,
    eventType: 'EXTERNAL_INFLOW',
    mintAddress: SOL_MINT,
    decimals: 9,
    amountBase: '1000000000000',
    direction: 'INFLOW',
    isExternalFlow: true,
    protocolSlug: 'system-program',
    succeeded: true,
    evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
  });

  timeline.push({
    id: 'ev-0',
    sequenceIndex: 0,
    slot: 250_000_000,
    blockTime: 1709000000,
    actionType: 'EXTERNAL_INFLOW',
    protocolSlug: 'system-program',
    isExternalFlow: true,
    inputs: {},
    outputs: { [SOL_MINT]: '1000000000000' },
    feeLamports: '5000',
    decimalsByMint: { [SOL_MINT]: 9 },
  });

  for (let i = 1; i < count; i++) {
    ledger.push({
      id: `l-${i}`,
      signature: `sig-${i}`,
      network: 'mainnet-beta',
      slot: 250_000_000 + i,
      txIndex: 0,
      ixIndex: 0,
      innerIxIndex: -1,
      blockTime: 1709000000 + i * 10,
      eventType: 'EXTERNAL_OUTFLOW',
      mintAddress: SOL_MINT,
      decimals: 9,
      amountBase: '1000000',
      direction: 'OUTFLOW',
      isExternalFlow: false,
      protocolSlug: 'system-program',
      succeeded: true,
      evidenceLevel: 'VERIFIED_HISTORICAL_STATE',
    });
    timeline.push({
      id: `ev-${i}`,
      sequenceIndex: i,
      slot: 250_000_000 + i,
      blockTime: 1709000000 + i * 10,
      actionType: 'SYSTEM_TRANSFER',
      protocolSlug: 'system-program',
      isExternalFlow: false,
      inputs: { [SOL_MINT]: '1000000' },
      outputs: {},
      feeLamports: '5000',
      decimalsByMint: { [SOL_MINT]: 9 },
    });
  }

  return { ledger, timeline };
}

const sizes = [50, 500, 2000];
const rows: string[] = [];

for (const n of sizes) {
  const { ledger, timeline } = buildSyntheticEvents(n);
  const t0 = performance.now();
  replayLedgerEvents('BenchWa11et11111111111111111111111111111111', ledger);
  const ledgerMs = (performance.now() - t0).toFixed(2);

  const t1 = performance.now();
  runCounterfactualSimulation({
    walletAddress: 'BenchWa11et11111111111111111111111111111111',
    baselineEvents: timeline,
    modifications: [{ targetEventId: 'ev-1', modificationType: 'SKIP' }],
    continuationPolicy: 'STRICT_REPLAY',
  });
  const simMs = (performance.now() - t1).toFixed(2);

  rows.push(`| ${n} events | ${ledgerMs} ms | ${simMs} ms |`);
}

const report = `# Forkmorrow Performance Benchmark Report

Measured on Node.js ${process.version} (${process.platform}/${process.arch}) at ${new Date().toISOString()}.

| History Size | Deterministic Ledger Replay | Counterfactual Fork + Propagation |
| --- | --- | --- |
${rows.join('\n')}
`;

writeFileSync(resolve(process.cwd(), '../../BENCHMARK_REPORT.md'), report);
console.log(report);
