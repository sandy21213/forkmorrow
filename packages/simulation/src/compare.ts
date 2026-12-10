import { Decimal } from 'decimal.js';

const SOL_MINT = 'So11111111111111111111111111111111111111112';

const KNOWN_SYMBOLS: Record<string, string> = {
  [SOL_MINT]: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'BONK',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'JUP',
};

export interface ComparableEvent {
  id: string;
  eventIdentity?: string | null;
  sequenceIndex: number;
  slot?: string | number | bigint | null;
  originalSignature?: string | null;
  actionType: string;
  protocolSlug?: string | null;
  status: string;
  inputAssetsJson?: Record<string, string> | null;
  outputAssetsJson?: Record<string, string> | null;
  decimalsByMintJson?: Record<string, number> | null;
  feeLamports?: string | bigint | null;
  notes?: string | null;
  isModified?: boolean;
}

export interface ComparableBranch {
  id: string;
  name: string;
  isBaseline: boolean;
  initialBalancesJson?: Record<string, string> | null;
  events: ComparableEvent[];
  simulationRuns?: Array<{
    result?: {
      finalBalancesJson?: Record<string, string> | null;
      netValueUsd?: string | null;
      summaryJson?: {
        baselineBalances?: Record<string, string>;
        alternativeBalances?: Record<string, string>;
        baselineFeesLamports?: string;
        alternativeFeesLamports?: string;
      } | null;
    } | null;
  }>;
}

export interface AlignedComparisonRow {
  key: string;
  sequenceIndex: number;
  eventIdentity: string;
  eventA: ComparableEvent | null;
  eventB: ComparableEvent | null;
  differed: boolean;
  balancesAfterA: Record<string, string> | null;
  balancesAfterB: Record<string, string> | null;
}

export interface BranchComparisonReport {
  outcome: 'IDENTICAL' | 'DIVERGENT' | 'INSUFFICIENT_EVIDENCE';
  headline: string;
  firstDivergence: AlignedComparisonRow | null;
  firstConsequence: AlignedComparisonRow | null;
  alignedRows: AlignedComparisonRow[];
  balancesAtSelectedEvent: {
    a: Record<string, string> | null;
    b: Record<string, string> | null;
  };
  endingBalances: {
    a: Record<string, string> | null;
    b: Record<string, string> | null;
  };
  feesLamports: {
    a: string;
    b: string;
  };
}

function getEventKey(ev: ComparableEvent): string {
  if (ev.eventIdentity) return ev.eventIdentity;
  if (ev.originalSignature) return `${ev.originalSignature}:${ev.sequenceIndex}`;
  return `seq:${ev.sequenceIndex}`;
}

function normalizeAssets(map?: Record<string, string> | null): string {
  if (!map) return '';
  return Object.entries(map)
    .filter(([, v]) => BigInt(v || '0') !== 0n)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v}`)
    .join(',');
}

function eventsDiffer(a: ComparableEvent | null, b: ComparableEvent | null): boolean {
  if (!a || !b) return Boolean(a || b);
  if (a.status !== b.status) return true;
  if (Boolean(a.isModified) !== Boolean(b.isModified)) return true;
  if (a.actionType !== b.actionType) return true;
  if (normalizeAssets(a.inputAssetsJson) !== normalizeAssets(b.inputAssetsJson)) return true;
  if (normalizeAssets(a.outputAssetsJson) !== normalizeAssets(b.outputAssetsJson)) return true;
  return false;
}

function applyEventToBalances(
  balances: Record<string, string> | null,
  ev: ComparableEvent | null
): Record<string, string> | null {
  if (!balances) return null;
  if (!ev) return { ...balances };
  const next: Record<string, string> = { ...balances };
  if (ev.status === 'SKIPPED' || ev.status === 'FAILED_DEPENDENCY' || ev.status === 'HELD') {
    return next;
  }
  for (const [mint, amt] of Object.entries(ev.inputAssetsJson ?? {})) {
    const cur = BigInt(next[mint] ?? '0') - BigInt(amt || '0');
    if (cur <= 0n) delete next[mint];
    else next[mint] = cur.toString();
  }
  for (const [mint, amt] of Object.entries(ev.outputAssetsJson ?? {})) {
    const cur = BigInt(next[mint] ?? '0') + BigInt(amt || '0');
    if (cur <= 0n) delete next[mint];
    else next[mint] = cur.toString();
  }
  const fee = BigInt(ev.feeLamports ? ev.feeLamports.toString() : '0');
  if (fee > 0n) {
    const curSol = BigInt(next[SOL_MINT] ?? '0') - fee;
    if (curSol <= 0n) delete next[SOL_MINT];
    else next[SOL_MINT] = curSol.toString();
  }
  return next;
}

function formatSymbol(mint: string): string {
  return KNOWN_SYMBOLS[mint] ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

function formatCleanHuman(base: string, decimals: number): string {
  const num = new Decimal(base).div(new Decimal(10).pow(decimals)).toNumber();
  if (!Number.isFinite(num)) return base;
  if (num >= 1_000_000) return `${Number((num / 1_000_000).toFixed(2))}M`;
  if (num >= 1_000) return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return Number(num.toFixed(4)).toString();
}

function formatBalancePhrase(
  balances: Record<string, string> | null,
  decimalsByMint: Record<string, number>
): string | null {
  if (!balances) return null;
  const entries = Object.entries(balances).filter(([, v]) => BigInt(v || '0') > 0n);
  if (entries.length === 0) return '0 tokens';
  const parts = entries.map(([mint, amt]) => {
    const dec = decimalsByMint[mint] ?? (mint === SOL_MINT ? 9 : mint.startsWith('DezX') ? 5 : 6);
    return `${formatCleanHuman(amt, dec)} ${formatSymbol(mint)}`;
  });
  if (parts.length === 1) return parts[0]!;
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
}

function describeStatus(status: string): string {
  if (status === 'FAILED_ONCHAIN') return 'failed onchain';
  if (status === 'UNKNOWN_STATUS') return 'unknown status';
  if (status === 'FAILED_DEPENDENCY') return 'blocked in simulation';
  if (status === 'SCALED') return 'scaled';
  if (status === 'SKIPPED') return 'skipped by you';
  if (status === 'HELD') return 'held';
  if (status === 'MODIFIED') return 'modified';
  return 'executed';
}

function resolveBranchFinalBalances(
  branch: ComparableBranch | undefined,
  otherBranch: ComparableBranch | undefined,
  computedEnd: Record<string, string> | null
): Record<string, string> | null {
  if (!branch) return null;
  const run = branch.simulationRuns?.[0];
  if (run?.result?.finalBalancesJson) return run.result.finalBalancesJson;
  if (branch.isBaseline) {
    const fromSelf = run?.result?.summaryJson?.baselineBalances;
    if (fromSelf) return fromSelf;
    const fromOther = otherBranch?.simulationRuns?.[0]?.result?.summaryJson?.baselineBalances;
    if (fromOther) return fromOther;
  }
  return computedEnd;
}

function sumBranchFees(branch: ComparableBranch | undefined): string {
  if (!branch) return '0';
  let total = 0n;
  for (const ev of branch.events) {
    if (ev.status === 'SKIPPED' || ev.status === 'FAILED_DEPENDENCY' || ev.status === 'HELD') {
      continue;
    }
    total += BigInt(ev.feeLamports ? ev.feeLamports.toString() : '0');
  }
  return total.toString();
}

export function compareBranches(
  branchA: ComparableBranch | undefined,
  branchB: ComparableBranch | undefined,
  options: {
    selectedEventSeq?: number;
    decimalsByMint?: Record<string, number>;
  } = {}
): BranchComparisonReport {
  if (!branchA || !branchB) {
    return {
      outcome: 'INSUFFICIENT_EVIDENCE',
      headline: 'Insufficient branch data to compare.',
      firstDivergence: null,
      firstConsequence: null,
      alignedRows: [],
      balancesAtSelectedEvent: { a: null, b: null },
      endingBalances: { a: null, b: null },
      feesLamports: { a: '0', b: '0' },
    };
  }

  const eventsA = [...branchA.events].sort((x, y) => x.sequenceIndex - y.sequenceIndex);
  const eventsB = [...branchB.events].sort((x, y) => x.sequenceIndex - y.sequenceIndex);

  const mapA = new Map<string, ComparableEvent>();
  const mapB = new Map<string, ComparableEvent>();
  const orderedKeys: string[] = [];
  const seenKeys = new Set<string>();

  for (const ev of eventsA) {
    const k = getEventKey(ev);
    mapA.set(k, ev);
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      orderedKeys.push(k);
    }
  }
  for (const ev of eventsB) {
    const k = getEventKey(ev);
    mapB.set(k, ev);
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      orderedKeys.push(k);
    }
  }

  let runningA: Record<string, string> | null = branchA.initialBalancesJson
    ? { ...branchA.initialBalancesJson }
    : null;
  let runningB: Record<string, string> | null = branchB.initialBalancesJson
    ? { ...branchB.initialBalancesJson }
    : null;

  const alignedRows: AlignedComparisonRow[] = orderedKeys.map((key, idx) => {
    const eventA = mapA.get(key) ?? null;
    const eventB = mapB.get(key) ?? null;
    runningA = applyEventToBalances(runningA, eventA);
    runningB = applyEventToBalances(runningB, eventB);
    return {
      key,
      sequenceIndex: eventA?.sequenceIndex ?? eventB?.sequenceIndex ?? idx,
      eventIdentity: key,
      eventA,
      eventB,
      differed: eventsDiffer(eventA, eventB),
      balancesAfterA: runningA ? { ...runningA } : null,
      balancesAfterB: runningB ? { ...runningB } : null,
    };
  });

  alignedRows.sort((x, y) => x.sequenceIndex - y.sequenceIndex);

  const firstDivergence = alignedRows.find((r) => r.differed) ?? null;
  const firstConsequence = firstDivergence
    ? alignedRows.find((r) => r.sequenceIndex > firstDivergence.sequenceIndex && r.differed) ?? null
    : null;

  const endA = resolveBranchFinalBalances(branchA, branchB, runningA);
  const endB = resolveBranchFinalBalances(branchB, branchA, runningB);

  const selectedSeq = options.selectedEventSeq ?? firstDivergence?.sequenceIndex ?? 0;
  const selectedRow =
    alignedRows.find((r) => r.sequenceIndex === selectedSeq) ??
    alignedRows[alignedRows.length - 1] ??
    null;

  const decimals = options.decimalsByMint ?? {};

  let outcome: BranchComparisonReport['outcome'] = 'DIVERGENT';
  let headline = '';

  if (alignedRows.length === 0 || (!endA && !endB)) {
    outcome = 'INSUFFICIENT_EVIDENCE';
    headline =
      'Insufficient historical evidence to compare these two branches—required balances or event records are missing.';
  } else if (!firstDivergence && normalizeAssets(endA) === normalizeAssets(endB)) {
    outcome = 'IDENTICAL';
    headline = `${branchA.name} and ${branchB.name} have identical outcomes across all ${alignedRows.length} events.`;
  } else if (firstDivergence) {
    const stepNum = firstDivergence.sequenceIndex + 1;
    const isSkipA = firstDivergence.eventA?.status === 'SKIPPED';
    const isSkipB = firstDivergence.eventB?.status === 'SKIPPED';
    const isHalfA = firstDivergence.eventA?.status === 'SCALED';
    const isHalfB = firstDivergence.eventB?.status === 'SCALED';
    const phraseA = formatBalancePhrase(endA, decimals);
    const phraseB = formatBalancePhrase(endB, decimals);

    if ((isSkipA && isHalfB) || (isSkipB && isHalfA)) {
      const skipPhrase = isSkipA ? phraseA : phraseB;
      const halfPhrase = isHalfA ? phraseA : phraseB;
      if (skipPhrase && halfPhrase) {
        headline = `You kept ${skipPhrase} by skipping the purchase. Buying half left you with ${halfPhrase}.`;
      } else {
        headline = `You skipped trade #${stepNum} in one branch while buying half in the other (balance snapshot unavailable).`;
      }
    } else if (
      (isSkipA && firstConsequence?.eventA?.status === 'FAILED_DEPENDENCY') ||
      (isSkipB && firstConsequence?.eventB?.status === 'FAILED_DEPENDENCY')
    ) {
      const refEv = isSkipA ? firstDivergence.eventB : firstDivergence.eventA;
      const outMint = Object.keys(refEv?.outputAssetsJson ?? {})[0];
      const sym = outMint ? formatSymbol(outMint) : 'tokens';
      const skipPhrase = isSkipA ? phraseA : phraseB;
      headline = skipPhrase
        ? `You skipped the ${sym} purchase and kept ${skipPhrase}, so the later sale had no ${sym} to sell.`
        : `You skipped the ${sym} purchase, so the later sale had no ${sym} to sell.`;
    } else if (phraseA && phraseB) {
      headline = `Branches diverged at trade #${stepNum}: ${branchA.name} ended with ${phraseA}, while ${branchB.name} ended with ${phraseB}.`;
    } else {
      const statusA = describeStatus(firstDivergence.eventA?.status ?? 'MISSING');
      const statusB = describeStatus(firstDivergence.eventB?.status ?? 'MISSING');
      headline = `Branches diverged at trade #${stepNum} (${branchA.name}: ${statusA} vs ${branchB.name}: ${statusB}). Ending balance snapshot is unavailable.`;
    }
  } else {
    outcome = 'IDENTICAL';
    headline = `${branchA.name} and ${branchB.name} produced identical outcomes.`;
  }

  return {
    outcome,
    headline,
    firstDivergence,
    firstConsequence,
    alignedRows,
    balancesAtSelectedEvent: {
      a: selectedRow?.balancesAfterA ?? null,
      b: selectedRow?.balancesAfterB ?? null,
    },
    endingBalances: {
      a: endA,
      b: endB,
    },
    feesLamports: {
      a: sumBranchFees(branchA),
      b: sumBranchFees(branchB),
    },
  };
}
