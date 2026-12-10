import { Decimal } from 'decimal.js';

export type GuidedRealityKey =
  | 'ORIGINAL'
  | 'BUY_LESS_STRICT'
  | 'BUY_LESS_HOLD'
  | 'BUY_LESS_PROPORTIONAL'
  | 'SKIP_STRICT';

export type GuidedDecisionKey = GuidedRealityKey;

export interface ExplorerEventNode {
  id: string;
  eventIdentity?: string | null;
  sequenceIndex: number;
  slot: string;
  blockTime?: string | null;
  originalSignature?: string | null;
  actionType: string;
  protocolSlug?: string | null;
  status: string;
  evidenceLevel: string;
  inputAssetsJson: Record<string, string>;
  outputAssetsJson: Record<string, string>;
  decimalsByMintJson?: Record<string, number> | null;
  feeLamports?: string;
  valuationUsd?: string | null;
  notes: string | null;
  isModified: boolean;
}

export interface ExplorerDependencyRecord {
  id: string;
  sourceEventId: string;
  targetEventId: string;
  dependencyType: string;
  mintAddress: string | null;
  isSatisfied: boolean;
  resolution: string | null;
}

export interface ExplorerBranchRecord {
  id: string;
  name: string;
  parentBranchId: string | null;
  forkSlot?: string | null;
  forkSignature?: string | null;
  isBaseline: boolean;
  continuationPolicy: string;
  evidenceLevel: string;
  initialBalancesJson?: Record<string, string> | null;
  events: ExplorerEventNode[];
  dependencies?: ExplorerDependencyRecord[];
  simulationRuns?: Array<{
    result?: {
      finalBalancesJson?: Record<string, string> | null;
      netValueUsd?: string | null;
      summaryJson?: {
        firstChangedEventId?: string | null;
        firstAffectedDownstreamEventId?: string | null;
        firstChangedSequenceIndex?: number | null;
        firstAffectedSequenceIndex?: number | null;
        firstAffectedReason?: string | null;
      } | null;
    } | null;
  }>;
}

export interface RealityNode3D {
  key: string;
  branchId: string;
  eventId: string;
  sequenceIndex: number;
  x: number;
  y: number;
  z: number;
  color: string;
  shape: 'CIRCLE' | 'DIAMOND' | 'OCTAGON';
  status: string;
  title: string;
  subtitle: string;
  dateLabel: string;
  event: ExplorerEventNode;
}

export interface RealityEdge3D {
  key: string;
  kind: 'CHRONOLOGICAL' | 'CAUSAL_DEPENDENCY';
  fromKey: string;
  toKey: string;
  branchId: string;
  color: string;
  dashed: boolean;
}

export interface RealityBranchMeta {
  id: string;
  name: string;
  shortIndex: string;
  isBaseline: boolean;
  decisionKey: GuidedRealityKey | null;
  color: string;
  linePattern: 'SOLID' | 'DASHED' | 'DOTTED';
  divergenceSeq: number;
  parentBranchId: string | null;
  depth: number;
}

export interface RealitySceneLayout {
  nodes: RealityNode3D[];
  edges: RealityEdge3D[];
  branches: RealityBranchMeta[];
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  };
}

export interface ConsequenceTechnicalEvidence {
  rawNotes: string | null;
  rawReason: string | null;
  signature: string | null;
  slot: string | null;
  feeLamports: string | null;
  mints: string[];
  rawBaseUnits: Record<string, string>;
}

export interface ConsequenceShortfall {
  mint: string;
  symbol: string;
  decimals: number | null;
  decimalsVerified: boolean;
  requiredBase: string;
  availableBase: string | null;
  shortfallBase: string | null;
  requiredFormatted: string;
  availableFormatted: string | null;
  shortfallFormatted: string | null;
  hasNonzeroShortfall: boolean;
}

export interface ConsequenceFinding {
  found: boolean;
  sequenceIndex: number | null;
  event: ExplorerEventNode | null;
  headline: string;
  explanation: string;
  coverageNote?: string;
  shortfall?: ConsequenceShortfall;
  technicalEvidence?: ConsequenceTechnicalEvidence;
}

export type DivergenceEventRole =
  | 'FORK_POINT'
  | 'FIRST_CONSEQUENCE'
  | 'CHANGED_DOWNSTREAM'
  | 'UNCHANGED';

export interface ClassifiedBranchEvent {
  event: ExplorerEventNode;
  role: DivergenceEventRole;
}

export interface BranchHoldingEntry {
  mint: string;
  symbol: string;
  amountBase: string;
  formatted: string;
  deltaFormatted: string | null;
}

export interface BranchSpectrumSnapshot {
  branchId: string;
  branchName: string;
  isBaseline: boolean;
  color: string;
  statusAtStep: string;
  feesLamports: string;
  holdingsVerified: boolean;
  coverageMissingReason: string | null;
  holdings: BranchHoldingEntry[];
}

export interface ParsedGuidedExplorerParams {
  reality: string | null;
  eventSeq: number | null;
  reveal: boolean | null;
  openEditor: boolean;
}

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const EXPLORER_VERIFIED_DECIMALS: Record<string, number> = {
  [SOL_MINT]: 9,
  [USDC_MINT]: 6,
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 6,
  [BONK_MINT]: 5,
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 6,
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: 6,
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: 6,
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': 6,
};

const EXPLORER_KNOWN_SYMBOLS: Record<string, string> = {
  [SOL_MINT]: 'SOL',
  [USDC_MINT]: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  [BONK_MINT]: 'BONK',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'JUP',
};

const UTC_SHORT_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

const UTC_FULL_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

export function formatExplorerSymbol(mint: string): string {
  return EXPLORER_KNOWN_SYMBOLS[mint] ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

export function tryResolveExplorerDecimals(
  mint: string,
  decimalsByMint: Record<string, number> = {},
  eventDecimals?: Record<string, number> | null
): number | null {
  if (eventDecimals && typeof eventDecimals[mint] === 'number') return eventDecimals[mint]!;
  if (typeof decimalsByMint[mint] === 'number') return decimalsByMint[mint]!;
  if (EXPLORER_VERIFIED_DECIMALS[mint] !== undefined) return EXPLORER_VERIFIED_DECIMALS[mint]!;
  return null;
}

export function resolveExplorerDecimals(
  mint: string,
  decimalsByMint: Record<string, number> = {},
  eventDecimals?: Record<string, number> | null
): number {
  return tryResolveExplorerDecimals(mint, decimalsByMint, eventDecimals) ?? (mint === SOL_MINT ? 9 : 6);
}

function formatExactDecimalQty(baseStr: string, decimals: number): string {
  const dec = new Decimal(baseStr || '0').div(new Decimal(10).pow(decimals));
  if (dec.isZero()) return '0';
  const abs = dec.abs();
  if (abs.gte(1_000_000)) return `${Number(dec.div(1_000_000).toFixed(2))}M`;
  if (abs.gte(1_000)) return dec.toNumber().toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (abs.gte(1)) return dec.toNumber().toLocaleString('en-US', { maximumFractionDigits: 4 });
  return dec.toFixed(decimals).replace(/\.?0+$/, '');
}

export function formatExplorerQty(baseStr: string, decimals: number): string {
  const num = new Decimal(baseStr || '0').div(new Decimal(10).pow(decimals)).toNumber();
  if (Number.isNaN(num)) return baseStr;
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `${Number((num / 1_000_000).toFixed(2))}M`;
  if (abs >= 1_000) return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (abs >= 1) return num.toLocaleString('en-US', { maximumFractionDigits: 4 });
  if (abs === 0) return '0';
  return num.toPrecision(4);
}

function formatDateLabel(ev: ExplorerEventNode): string {
  if (ev.blockTime) {
    const d = new Date(ev.blockTime);
    if (!Number.isNaN(d.getTime())) return UTC_SHORT_DATE_FMT.format(d);
  }
  return `Slot #${Number(ev.slot).toLocaleString('en-US')}`;
}

export function formatFullUtcEventDate(ev: ExplorerEventNode): string {
  if (ev.blockTime) {
    const d = new Date(ev.blockTime);
    if (!Number.isNaN(d.getTime())) return UTC_FULL_DATE_FMT.format(d);
  }
  return `Slot #${Number(ev.slot).toLocaleString('en-US')}`;
}

function isTransferAction(actionType: string): boolean {
  return (
    actionType === 'EXTERNAL_OUTFLOW' ||
    actionType === 'EXTERNAL_INFLOW' ||
    actionType === 'EXTERNAL_INFLOW_SOL' ||
    actionType.includes('TRANSFER')
  );
}

/**
 * Generates an accurate, wallet-agnostic summary from any recorded event's actual
 * action type, assets, decimals, and timestamp. Never assumes BONK or demo text.
 */
export function describeRecordedEvent(
  ev: ExplorerEventNode | null | undefined,
  decimalsByMint: Record<string, number> = {}
): { headline: string; description: string; dateText: string; summaryChip: string | null } {
  if (!ev) {
    return {
      headline: 'Recorded timeline',
      description: 'Select an event on the timeline to inspect its recorded assets and status.',
      dateText: '—',
      summaryChip: null,
    };
  }
  const dateText = formatFullUtcEventDate(ev);
  const inEntries = Object.entries(ev.inputAssetsJson ?? {});
  const outEntries = Object.entries(ev.outputAssetsJson ?? {});
  const inEntry = inEntries[0];
  const outEntry = outEntries[0];

  const fmtAsset = ([mint, base]: [string, string]) => {
    const dec = resolveExplorerDecimals(mint, decimalsByMint, ev.decimalsByMintJson);
    return `${formatExplorerQty(base, dec)} ${formatExplorerSymbol(mint)}`;
  };

  if (ev.status === 'FAILED_ONCHAIN' || ev.actionType === 'FAILED_TRANSACTION') {
    return {
      headline: 'Transaction failed onchain',
      description: `Recorded on ${dateText}. This transaction failed onchain and moved no tokens.`,
      dateText,
      summaryChip: 'Failed onchain',
    };
  }

  if (ev.actionType.includes('SWAP') && inEntry && outEntry) {
    const inStr = fmtAsset(inEntry);
    const outStr = fmtAsset(outEntry);
    return {
      headline: `Swapped ${inStr} for ${outStr}`,
      description: `Recorded swap on ${dateText}: spent ${inStr} and received ${outStr}.`,
      dateText,
      summaryChip: `${inStr} → ${outStr}`,
    };
  }

  if (ev.actionType === 'EXTERNAL_INFLOW' || ev.actionType === 'EXTERNAL_INFLOW_SOL') {
    const outStr = outEntry ? fmtAsset(outEntry) : 'funds';
    return {
      headline: `Received ${outStr}`,
      description: `Recorded deposit on ${dateText}: received ${outStr} into this wallet.`,
      dateText,
      summaryChip: `+${outStr}`,
    };
  }

  if (isTransferAction(ev.actionType)) {
    const transferStr = inEntry ? fmtAsset(inEntry) : outEntry ? fmtAsset(outEntry) : 'tokens';
    return {
      headline: `Transferred ${transferStr}`,
      description: `Recorded transfer on ${dateText}: moved ${transferStr}.`,
      dateText,
      summaryChip: transferStr,
    };
  }

  const human = humanizeExplorerTitle(ev.actionType, ev.protocolSlug);
  const chip =
    inEntry && outEntry
      ? `${fmtAsset(inEntry)} → ${fmtAsset(outEntry)}`
      : inEntry
        ? fmtAsset(inEntry)
        : outEntry
          ? fmtAsset(outEntry)
          : null;
  return {
    headline: chip ? `${human.title} (${chip})` : human.title,
    description: `Recorded on ${dateText}. ${human.subtitle}.`,
    dateText,
    summaryChip: chip,
  };
}

function humanizeExplorerTitle(actionType: string, protocolSlug?: string | null): {
  title: string;
  subtitle: string;
} {
  switch (actionType) {
    case 'JUPITER_SWAP':
      return { title: 'Swapped tokens via Jupiter', subtitle: 'Routed DEX swap' };
    case 'RAYDIUM_SWAP':
      return { title: 'Swapped tokens on Raydium', subtitle: 'AMM liquidity pool' };
    case 'ORCA_SWAP':
      return { title: 'Swapped tokens on Orca', subtitle: 'Concentrated liquidity' };
    case 'METEORA_SWAP':
      return { title: 'Swapped tokens on Meteora', subtitle: 'Dynamic liquidity pool' };
    case 'EXTERNAL_INFLOW':
    case 'EXTERNAL_INFLOW_SOL':
      return { title: 'Received funds into wallet', subtitle: 'Opening deposit' };
    case 'EXTERNAL_OUTFLOW':
      return { title: 'Transferred funds out of wallet', subtitle: 'External transfer' };
    case 'FAILED_TRANSACTION':
      return { title: 'Transaction failed onchain', subtitle: 'Network fee paid, no tokens moved' };
    default:
      return {
        title:
          protocolSlug && protocolSlug !== 'unknown-program'
            ? `Interacted with ${protocolSlug}`
            : 'Solana transaction',
        subtitle: 'Recorded onchain activity',
      };
  }
}

/**
 * Canonical 4-branch guided demo scenario matching packages/database/prisma/seed.ts:
 * 1. Original example (ORIGINAL)
 * 2. 50% BONK Size — Strict Replay (BUY_LESS_STRICT)
 * 3. 50% BONK Size — Hold After Fork (BUY_LESS_HOLD)
 * 4. Skip the BONK purchase — Strict Replay (SKIP_STRICT)
 */
export const GUIDED_DEMO_FALLBACK_BRANCHES: ExplorerBranchRecord[] = [
  {
    id: 'guided-reality-01',
    name: 'Original example',
    parentBranchId: null,
    isBaseline: true,
    continuationPolicy: 'STRICT_REPLAY',
    evidenceLevel: 'ILLUSTRATIVE_DEMO',
    initialBalancesJson: { [SOL_MINT]: '0' },
    events: [
      {
        id: 'guided-01-ev-0',
        eventIdentity: '5xDemoDepositSig11111111111111111111111111111111:0:0',
        sequenceIndex: 0,
        slot: '251100420',
        blockTime: '2024-03-01T10:15:00Z',
        originalSignature: '5xDemoDepositSig11111111111111111111111111111111',
        actionType: 'EXTERNAL_INFLOW_SOL',
        protocolSlug: 'system-program',
        status: 'EXECUTED',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: {},
        outputAssetsJson: { [SOL_MINT]: '15000000000' },
        decimalsByMintJson: { [SOL_MINT]: 9 },
        feeLamports: '5000',
        notes: 'Opening 15 SOL deposit.',
        isModified: false,
      },
      {
        id: 'guided-01-ev-1',
        eventIdentity: '4kDemoSwapSolToBonk222222222222222222222222222:0:0',
        sequenceIndex: 1,
        slot: '251245100',
        blockTime: '2024-03-02T14:22:00Z',
        originalSignature: '4kDemoSwapSolToBonk222222222222222222222222222',
        actionType: 'JUPITER_SWAP',
        protocolSlug: 'jupiter',
        status: 'EXECUTED',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: { [SOL_MINT]: '10000000000' },
        outputAssetsJson: { [BONK_MINT]: '5200000000000' },
        decimalsByMintJson: { [SOL_MINT]: 9, [BONK_MINT]: 5 },
        feeLamports: '25000',
        notes: 'Bought 52M BONK with 10 SOL on Jupiter.',
        isModified: false,
      },
      {
        id: 'guided-01-ev-2',
        eventIdentity: '3mDemoSwapBonkToUsdc33333333333333333333333333:0:0',
        sequenceIndex: 2,
        slot: '252100900',
        blockTime: '2024-03-06T19:05:00Z',
        originalSignature: '3mDemoSwapBonkToUsdc33333333333333333333333333',
        actionType: 'RAYDIUM_SWAP',
        protocolSlug: 'raydium',
        status: 'EXECUTED',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: { [BONK_MINT]: '5200000000000' },
        outputAssetsJson: { [USDC_MINT]: '1612000000' },
        decimalsByMintJson: { [BONK_MINT]: 5, [USDC_MINT]: 6 },
        feeLamports: '15000',
        notes: 'Sold 52M BONK for 1,612 USDC on Raydium.',
        isModified: false,
      },
    ],
  },
  {
    id: 'guided-reality-02',
    name: '50% BONK Size (Strict Replay)',
    parentBranchId: 'guided-reality-01',
    forkSlot: '251245100',
    forkSignature: '4kDemoSwapSolToBonk222222222222222222222222222',
    isBaseline: false,
    continuationPolicy: 'STRICT_REPLAY',
    evidenceLevel: 'ILLUSTRATIVE_DEMO',
    initialBalancesJson: { [SOL_MINT]: '0' },
    events: [
      {
        id: 'guided-02-ev-0',
        eventIdentity: '5xDemoDepositSig11111111111111111111111111111111:0:0',
        sequenceIndex: 0,
        slot: '251100420',
        blockTime: '2024-03-01T10:15:00Z',
        originalSignature: '5xDemoDepositSig11111111111111111111111111111111',
        actionType: 'EXTERNAL_INFLOW_SOL',
        protocolSlug: 'system-program',
        status: 'EXECUTED',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: {},
        outputAssetsJson: { [SOL_MINT]: '15000000000' },
        decimalsByMintJson: { [SOL_MINT]: 9 },
        feeLamports: '5000',
        notes: 'Opening 15 SOL deposit.',
        isModified: false,
      },
      {
        id: 'guided-02-ev-1',
        eventIdentity: '4kDemoSwapSolToBonk222222222222222222222222222:0:0',
        sequenceIndex: 1,
        slot: '251245100',
        blockTime: '2024-03-02T14:22:00Z',
        originalSignature: '4kDemoSwapSolToBonk222222222222222222222222222',
        actionType: 'JUPITER_SWAP',
        protocolSlug: 'jupiter',
        status: 'SCALED',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: { [SOL_MINT]: '5000000000' },
        outputAssetsJson: { [BONK_MINT]: '2600000000000' },
        decimalsByMintJson: { [SOL_MINT]: 9, [BONK_MINT]: 5 },
        feeLamports: '25000',
        notes: 'Bought 26M BONK with 5 SOL (50% size).',
        isModified: true,
      },
      {
        id: 'guided-02-ev-2',
        eventIdentity: '3mDemoSwapBonkToUsdc33333333333333333333333333:0:0',
        sequenceIndex: 2,
        slot: '252100900',
        blockTime: '2024-03-06T19:05:00Z',
        originalSignature: '3mDemoSwapBonkToUsdc33333333333333333333333333',
        actionType: 'RAYDIUM_SWAP',
        protocolSlug: 'raydium',
        status: 'FAILED_DEPENDENCY',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: { [BONK_MINT]: '5200000000000' },
        outputAssetsJson: {},
        decimalsByMintJson: { [BONK_MINT]: 5, [USDC_MINT]: 6 },
        feeLamports: '0',
        notes: 'Strict Replay attempted the 52M BONK sale while branch held 26M BONK.',
        isModified: true,
      },
    ],
    dependencies: [
      {
        id: 'guided-dep-2',
        sourceEventId: 'guided-02-ev-1',
        targetEventId: 'guided-02-ev-2',
        dependencyType: 'INSUFFICIENT_BALANCE',
        mintAddress: BONK_MINT,
        isSatisfied: false,
        resolution: 'Branch held 26M BONK; Strict Replay needed 52M BONK.',
      },
    ],
  },
  {
    id: 'guided-reality-03',
    name: '50% BONK Size (Hold After Fork)',
    parentBranchId: 'guided-reality-01',
    forkSlot: '251245100',
    forkSignature: '4kDemoSwapSolToBonk222222222222222222222222222',
    isBaseline: false,
    continuationPolicy: 'HOLD_AFTER_FORK',
    evidenceLevel: 'ILLUSTRATIVE_DEMO',
    initialBalancesJson: { [SOL_MINT]: '0' },
    events: [
      {
        id: 'guided-03-ev-0',
        eventIdentity: '5xDemoDepositSig11111111111111111111111111111111:0:0',
        sequenceIndex: 0,
        slot: '251100420',
        blockTime: '2024-03-01T10:15:00Z',
        originalSignature: '5xDemoDepositSig11111111111111111111111111111111',
        actionType: 'EXTERNAL_INFLOW_SOL',
        protocolSlug: 'system-program',
        status: 'EXECUTED',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: {},
        outputAssetsJson: { [SOL_MINT]: '15000000000' },
        decimalsByMintJson: { [SOL_MINT]: 9 },
        feeLamports: '5000',
        notes: 'Opening 15 SOL deposit.',
        isModified: false,
      },
      {
        id: 'guided-03-ev-1',
        eventIdentity: '4kDemoSwapSolToBonk222222222222222222222222222:0:0',
        sequenceIndex: 1,
        slot: '251245100',
        blockTime: '2024-03-02T14:22:00Z',
        originalSignature: '4kDemoSwapSolToBonk222222222222222222222222222',
        actionType: 'JUPITER_SWAP',
        protocolSlug: 'jupiter',
        status: 'SCALED',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: { [SOL_MINT]: '5000000000' },
        outputAssetsJson: { [BONK_MINT]: '2600000000000' },
        decimalsByMintJson: { [SOL_MINT]: 9, [BONK_MINT]: 5 },
        feeLamports: '25000',
        notes: 'Bought 26M BONK with 5 SOL (50% size).',
        isModified: true,
      },
      {
        id: 'guided-03-ev-2',
        eventIdentity: '3mDemoSwapBonkToUsdc33333333333333333333333333:0:0',
        sequenceIndex: 2,
        slot: '252100900',
        blockTime: '2024-03-06T19:05:00Z',
        originalSignature: '3mDemoSwapBonkToUsdc33333333333333333333333333',
        actionType: 'RAYDIUM_SWAP',
        protocolSlug: 'raydium',
        status: 'SKIPPED',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: { [BONK_MINT]: '5200000000000' },
        outputAssetsJson: {},
        decimalsByMintJson: { [BONK_MINT]: 5, [USDC_MINT]: 6 },
        feeLamports: '0',
        notes: 'Hold After Fork kept the 26M BONK and did not attempt the later sale.',
        isModified: true,
      },
    ],
    dependencies: [
      {
        id: 'guided-dep-3',
        sourceEventId: 'guided-03-ev-1',
        targetEventId: 'guided-03-ev-2',
        dependencyType: 'HOLD_AFTER_FORK',
        mintAddress: BONK_MINT,
        isSatisfied: true,
        resolution: 'Hold After Fork kept 26M BONK without attempting the later sale.',
      },
    ],
  },
  {
    id: 'guided-reality-04',
    name: 'Skip the BONK purchase',
    parentBranchId: 'guided-reality-01',
    forkSlot: '251245100',
    forkSignature: '4kDemoSwapSolToBonk222222222222222222222222222',
    isBaseline: false,
    continuationPolicy: 'STRICT_REPLAY',
    evidenceLevel: 'ILLUSTRATIVE_DEMO',
    initialBalancesJson: { [SOL_MINT]: '0' },
    events: [
      {
        id: 'guided-04-ev-0',
        eventIdentity: '5xDemoDepositSig11111111111111111111111111111111:0:0',
        sequenceIndex: 0,
        slot: '251100420',
        blockTime: '2024-03-01T10:15:00Z',
        originalSignature: '5xDemoDepositSig11111111111111111111111111111111',
        actionType: 'EXTERNAL_INFLOW_SOL',
        protocolSlug: 'system-program',
        status: 'EXECUTED',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: {},
        outputAssetsJson: { [SOL_MINT]: '15000000000' },
        decimalsByMintJson: { [SOL_MINT]: 9 },
        feeLamports: '5000',
        notes: 'Opening 15 SOL deposit.',
        isModified: false,
      },
      {
        id: 'guided-04-ev-1',
        eventIdentity: '4kDemoSwapSolToBonk222222222222222222222222222:0:0',
        sequenceIndex: 1,
        slot: '251245100',
        blockTime: '2024-03-02T14:22:00Z',
        originalSignature: '4kDemoSwapSolToBonk222222222222222222222222222',
        actionType: 'JUPITER_SWAP',
        protocolSlug: 'jupiter',
        status: 'SKIPPED',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: {},
        outputAssetsJson: {},
        decimalsByMintJson: { [SOL_MINT]: 9, [BONK_MINT]: 5 },
        feeLamports: '0',
        notes: 'Skipped 10 SOL BONK purchase.',
        isModified: true,
      },
      {
        id: 'guided-04-ev-2',
        eventIdentity: '3mDemoSwapBonkToUsdc33333333333333333333333333:0:0',
        sequenceIndex: 2,
        slot: '252100900',
        blockTime: '2024-03-06T19:05:00Z',
        originalSignature: '3mDemoSwapBonkToUsdc33333333333333333333333333',
        actionType: 'RAYDIUM_SWAP',
        protocolSlug: 'raydium',
        status: 'FAILED_DEPENDENCY',
        evidenceLevel: 'ILLUSTRATIVE_DEMO',
        inputAssetsJson: { [BONK_MINT]: '5200000000000' },
        outputAssetsJson: {},
        decimalsByMintJson: { [BONK_MINT]: 5, [USDC_MINT]: 6 },
        feeLamports: '0',
        notes: 'Later BONK sale could not execute.',
        isModified: true,
      },
    ],
    dependencies: [
      {
        id: 'guided-dep-4',
        sourceEventId: 'guided-04-ev-1',
        targetEventId: 'guided-04-ev-2',
        dependencyType: 'INSUFFICIENT_BALANCE',
        mintAddress: BONK_MINT,
        isSatisfied: false,
        resolution: 'Your branch held 0 BONK. The sale needed 52M BONK.',
      },
    ],
  },
];

export function getBranchDecisionKey(branch: ExplorerBranchRecord): GuidedRealityKey | null {
  if (branch.isBaseline) return 'ORIGINAL';
  const sorted = [...branch.events].sort((a, b) => a.sequenceIndex - b.sequenceIndex);
  const modEv = sorted.find((e) => e.isModified) ?? sorted[1];
  if (!modEv) return null;
  if (modEv.status === 'SKIPPED') return 'SKIP_STRICT';
  if (modEv.status === 'SCALED' || modEv.status === 'MODIFIED') {
    if (branch.continuationPolicy === 'HOLD_AFTER_FORK') return 'BUY_LESS_HOLD';
    if (branch.continuationPolicy === 'PROPORTIONAL_REPLAY') return 'BUY_LESS_PROPORTIONAL';
    return 'BUY_LESS_STRICT';
  }
  return null;
}

export function orderGuidedBranches<T extends ExplorerBranchRecord>(branches: T[]): T[] {
  const rank = (b: T): number => {
    const key = getBranchDecisionKey(b);
    if (key === 'ORIGINAL') return 0;
    if (key === 'BUY_LESS_STRICT') return 1;
    if (key === 'BUY_LESS_HOLD') return 2;
    if (key === 'BUY_LESS_PROPORTIONAL') return 3;
    if (key === 'SKIP_STRICT') return 4;
    return 5;
  };
  return [...branches].sort((a, b) => rank(a) - rank(b));
}

export function resolveBranchByDecisionKey<T extends ExplorerBranchRecord>(
  branches: T[],
  keyOrId: string | null | undefined
): { branch: T | undefined; decisionKey: GuidedRealityKey | null; recoveredFromStaleLink: boolean } {
  if (!branches.length) {
    return { branch: undefined, decisionKey: null, recoveredFromStaleLink: false };
  }
  const ordered = orderGuidedBranches(branches);
  const baseline = ordered.find((b) => b.isBaseline) ?? ordered[0];
  if (!keyOrId) {
    return {
      branch: baseline,
      decisionKey: getBranchDecisionKey(baseline!),
      recoveredFromStaleLink: false,
    };
  }

  const byId = ordered.find((b) => b.id === keyOrId);
  if (byId) {
    return { branch: byId, decisionKey: getBranchDecisionKey(byId), recoveredFromStaleLink: false };
  }

  const normalizedKey: GuidedRealityKey | null =
    keyOrId === 'ORIGINAL' || keyOrId === 'guided-reality-01'
      ? 'ORIGINAL'
      : keyOrId === 'BUY_LESS_STRICT' || keyOrId === 'guided-reality-02'
        ? 'BUY_LESS_STRICT'
        : keyOrId === 'BUY_LESS_HOLD' || keyOrId === 'guided-reality-03'
          ? 'BUY_LESS_HOLD'
          : keyOrId === 'BUY_LESS_PROPORTIONAL'
            ? 'BUY_LESS_PROPORTIONAL'
            : keyOrId === 'SKIP_STRICT' || keyOrId === 'SKIP' || keyOrId === 'guided-reality-04'
              ? 'SKIP_STRICT'
              : null;

  if (normalizedKey) {
    const matched = ordered.find((b) => getBranchDecisionKey(b) === normalizedKey);
    if (matched) {
      return { branch: matched, decisionKey: normalizedKey, recoveredFromStaleLink: false };
    }
  }

  // Documented legacy alias: `BUY_LESS` resolves to Strict Replay first, then Hold, then Proportional
  if (keyOrId === 'BUY_LESS') {
    const fallbackOrder: GuidedRealityKey[] = [
      'BUY_LESS_STRICT',
      'BUY_LESS_HOLD',
      'BUY_LESS_PROPORTIONAL',
    ];
    for (const k of fallbackOrder) {
      const m = ordered.find((b) => getBranchDecisionKey(b) === k);
      if (m) return { branch: m, decisionKey: k, recoveredFromStaleLink: false };
    }
  }

  return {
    branch: baseline,
    decisionKey: getBranchDecisionKey(baseline!),
    recoveredFromStaleLink: true,
  };
}

export function parseGuidedExplorerParams(search: string): ParsedGuidedExplorerParams {
  const sp = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const reality = sp.get('reality') ?? sp.get('decision');
  const rawEv = sp.get('event');
  const eventSeq =
    rawEv !== null && rawEv !== '' && !Number.isNaN(Number(rawEv)) ? Number(rawEv) : null;
  const rawReveal = sp.get('reveal');
  const reveal = rawReveal === '0' ? false : rawReveal === '1' ? true : null;
  const openEditor = sp.get('openEditor') === '1';
  return { reality, eventSeq, reveal, openEditor };
}

export function serializeGuidedExplorerParams(args: {
  reality: string;
  event: number;
  reveal: boolean;
  openEditor?: boolean;
}): string {
  const sp = new URLSearchParams();
  sp.set('reality', args.reality);
  sp.set('event', String(args.event));
  sp.set('reveal', args.reveal ? '1' : '0');
  if (args.openEditor) sp.set('openEditor', '1');
  return sp.toString();
}

export function computeDivergenceIndexForBranch(
  branch: ExplorerBranchRecord,
  parent: ExplorerBranchRecord | undefined
): number {
  if (!parent || branch.isBaseline) return 0;
  const childEvents = [...branch.events].sort((a, b) => a.sequenceIndex - b.sequenceIndex);
  const parentEvents = [...parent.events].sort((a, b) => a.sequenceIndex - b.sequenceIndex);

  // Earliest event that materially differs from immediate parent
  for (const ev of childEvents) {
    const pEv = matchParentEvent(ev, parentEvents);
    if (pEv && eventsMateriallyDiffer(ev, pEv)) {
      return ev.sequenceIndex;
    }
  }
  if (branch.forkSignature) {
    const bySig = childEvents.find((e) => e.originalSignature === branch.forkSignature);
    if (bySig) return bySig.sequenceIndex;
  }
  const firstMod = childEvents.find((e) => e.isModified);
  return firstMod?.sequenceIndex ?? 0;
}

function matchParentEvent(
  childEv: ExplorerEventNode,
  parentEvents: ExplorerEventNode[]
): ExplorerEventNode | undefined {
  if (childEv.eventIdentity) {
    const byIden = parentEvents.find((p) => p.eventIdentity === childEv.eventIdentity);
    if (byIden) return byIden;
  }
  return parentEvents.find((p) => p.sequenceIndex === childEv.sequenceIndex);
}

function canonicalAssetMap(assets: Record<string, string> | null | undefined): string {
  if (!assets) return '';
  return Object.entries(assets)
    .filter(([, v]) => BigInt(v || '0') !== 0n)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v}`)
    .join('|');
}

export function eventsMateriallyDiffer(
  childEv: ExplorerEventNode,
  parentEv: ExplorerEventNode | undefined
): boolean {
  if (!parentEv) return true;
  if (childEv.status !== parentEv.status) return true;
  if (canonicalAssetMap(childEv.inputAssetsJson) !== canonicalAssetMap(parentEv.inputAssetsJson)) {
    return true;
  }
  if (canonicalAssetMap(childEv.outputAssetsJson) !== canonicalAssetMap(parentEv.outputAssetsJson)) {
    return true;
  }
  return false;
}

function getBranchDepth(
  branch: ExplorerBranchRecord,
  byId: Map<string, ExplorerBranchRecord>,
  seen = new Set<string>()
): number {
  if (!branch.parentBranchId || branch.isBaseline) return 0;
  if (seen.has(branch.id)) return 1;
  seen.add(branch.id);
  const parent = byId.get(branch.parentBranchId);
  return parent ? 1 + getBranchDepth(parent, byId, seen) : 1;
}

function getBranchColor(branch: ExplorerBranchRecord, altOrder: number): string {
  if (branch.isBaseline) return '#EDEDE4';
  return altOrder % 2 === 0 ? '#BDFF69' : '#8C80FF';
}

function getNodeShape(status: string): 'CIRCLE' | 'DIAMOND' | 'OCTAGON' {
  if (status === 'FAILED_DEPENDENCY' || status === 'FAILED_ONCHAIN' || status === 'SKIPPED') {
    return 'OCTAGON';
  }
  if (status === 'MODIFIED' || status === 'SCALED') {
    return 'DIAMOND';
  }
  return 'CIRCLE';
}

export function buildRealitySceneLayout(
  branches: ExplorerBranchRecord[],
  viewMode: 'CONSTELLATION' | 'DIVERGENCE' | 'SPECTRUM' = 'CONSTELLATION'
): RealitySceneLayout {
  const byId = new Map(branches.map((b) => [b.id, b]));
  const baseline = branches.find((b) => b.isBaseline) ?? branches[0];
  const nodes: RealityNode3D[] = [];
  const edges: RealityEdge3D[] = [];
  const branchMetas: RealityBranchMeta[] = [];

  const globalMaxSeq = Math.max(
    0,
    ...branches.flatMap((b) => b.events.map((e) => e.sequenceIndex))
  );

  const indexed = branches.map((b, originalIndex) => ({
    branch: b,
    originalIndex,
    depth: getBranchDepth(b, byId),
  }));
  const topoSorted = [...indexed].sort(
    (a, b) => a.depth - b.depth || a.originalIndex - b.originalIndex
  );

  const xStep = viewMode === 'SPECTRUM' ? 3.2 : 2.9;
  const yStep = viewMode === 'DIVERGENCE' ? 2.4 : 1.95;
  const zStep = viewMode === 'SPECTRUM' ? 0.45 : 1.45;

  const nodeCoordsByBranch = new Map<string, Map<number, { x: number; y: number; z: number }>>();
  const branchLaneById = new Map<string, { y: number; z: number }>();
  const childCountByParent = new Map<string, number>();

  let altCounter = 0;

  for (const { branch, depth } of topoSorted) {
    const parent = branch.parentBranchId ? byId.get(branch.parentBranchId) : baseline;
    const divergenceSeq = computeDivergenceIndexForBranch(branch, parent);
    const altIdx = branch.isBaseline ? -1 : altCounter++;
    const color = getBranchColor(branch, Math.max(0, altIdx));
    const linePattern: RealityBranchMeta['linePattern'] = branch.isBaseline
      ? 'SOLID'
      : altIdx % 2 === 0
        ? 'DASHED'
        : 'DOTTED';

    let laneY = 0;
    let laneZ = 0;
    if (!branch.isBaseline) {
      const parentId = parent?.id ?? baseline?.id ?? 'ROOT';
      const parentLane = branchLaneById.get(parentId) ?? { y: 0, z: 0 };
      const siblingIdx = childCountByParent.get(parentId) ?? 0;
      childCountByParent.set(parentId, siblingIdx + 1);
      const sign = siblingIdx % 2 === 0 ? 1 : -1;
      const tier = Math.floor(siblingIdx / 2) + 1;
      laneY = parentLane.y + sign * tier * yStep;
      laneZ = parentLane.z + (siblingIdx + 1) * zStep * (siblingIdx % 2 === 0 ? 1 : -0.8);
    }
    branchLaneById.set(branch.id, { y: laneY, z: laneZ });

    branchMetas.push({
      id: branch.id,
      name: branch.name,
      shortIndex: String(branchMetas.length + 1).padStart(2, '0'),
      isBaseline: branch.isBaseline,
      decisionKey: getBranchDecisionKey(branch),
      color,
      linePattern,
      divergenceSeq,
      parentBranchId: branch.parentBranchId,
      depth,
    });

    const sortedEvents = [...branch.events].sort((a, b) => a.sequenceIndex - b.sequenceIndex);
    const parentCoords = parent ? nodeCoordsByBranch.get(parent.id) : undefined;
    const myCoords = new Map<number, { x: number; y: number; z: number }>();
    nodeCoordsByBranch.set(branch.id, myCoords);

    const eventKeyById = new Map<string, string>();
    let prevKey: string | null = null;

    for (const ev of sortedEvents) {
      const inheritedFromParent =
        !branch.isBaseline && ev.sequenceIndex < divergenceSeq && parentCoords?.get(ev.sequenceIndex);

      const x = inheritedFromParent
        ? inheritedFromParent.x
        : (ev.sequenceIndex - globalMaxSeq / 2) * xStep;
      const y = inheritedFromParent
        ? inheritedFromParent.y
        : branch.isBaseline || ev.sequenceIndex < divergenceSeq
          ? 0
          : laneY;
      const z = inheritedFromParent
        ? inheritedFromParent.z
        : branch.isBaseline || ev.sequenceIndex < divergenceSeq
          ? 0
          : laneZ;

      myCoords.set(ev.sequenceIndex, { x, y, z });

      const isBlockedOrFailed =
        ev.status === 'FAILED_DEPENDENCY' || ev.status === 'FAILED_ONCHAIN' || ev.status === 'SKIPPED';
      const nodeColor = isBlockedOrFailed ? '#FF7657' : color;
      const key = `${branch.id}:${ev.id}`;
      eventKeyById.set(ev.id, key);

      const human = humanizeExplorerTitle(ev.actionType, ev.protocolSlug);
      nodes.push({
        key,
        branchId: branch.id,
        eventId: ev.id,
        sequenceIndex: ev.sequenceIndex,
        x,
        y,
        z,
        color: nodeColor,
        shape: getNodeShape(ev.status),
        status: ev.status,
        title: human.title,
        subtitle: human.subtitle,
        dateLabel: formatDateLabel(ev),
        event: ev,
      });

      if (prevKey) {
        edges.push({
          key: `chron:${prevKey}->${key}`,
          kind: 'CHRONOLOGICAL',
          fromKey: prevKey,
          toKey: key,
          branchId: branch.id,
          color: ev.status === 'FAILED_DEPENDENCY' ? '#FF7657' : color,
          dashed: ev.status === 'FAILED_DEPENDENCY' || ev.status === 'SKIPPED',
        });
      }
      prevKey = key;
    }

    for (const dep of branch.dependencies ?? []) {
      const fromKey = eventKeyById.get(dep.sourceEventId);
      const toKey = eventKeyById.get(dep.targetEventId);
      if (fromKey && toKey) {
        edges.push({
          key: `dep:${dep.id}`,
          kind: 'CAUSAL_DEPENDENCY',
          fromKey,
          toKey,
          branchId: branch.id,
          color: '#FF7657',
          dashed: !dep.isSatisfied,
        });
      }
    }
  }

  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const zs = nodes.map((n) => n.z);

  return {
    nodes,
    edges,
    branches: branchMetas,
    bounds: {
      minX: xs.length ? Math.min(...xs) : -2,
      maxX: xs.length ? Math.max(...xs) : 2,
      minY: ys.length ? Math.min(...ys) : -2,
      maxY: ys.length ? Math.max(...ys) : 2,
      minZ: zs.length ? Math.min(...zs) : -2,
      maxZ: zs.length ? Math.max(...zs) : 2,
    },
  };
}

function reconstructHoldingsBeforeEvent(
  branch: ExplorerBranchRecord,
  targetSeq: number,
  fallbackInitialBalances?: Record<string, string> | null
): { verified: boolean; balances: Record<string, bigint> } {
  const init = branch.initialBalancesJson ?? fallbackInitialBalances;
  if (!init) return { verified: false, balances: {} };
  const balMap: Record<string, bigint> = {};
  for (const [m, v] of Object.entries(init)) {
    balMap[m] = BigInt(v || '0');
  }
  const sorted = [...branch.events].sort((a, b) => a.sequenceIndex - b.sequenceIndex);
  for (const ev of sorted) {
    if (ev.sequenceIndex >= targetSeq) break;
    if (ev.status === 'EXECUTED' || ev.status === 'MODIFIED' || ev.status === 'SCALED') {
      for (const [m, a] of Object.entries(ev.inputAssetsJson ?? {})) {
        balMap[m] = (balMap[m] ?? 0n) - BigInt(a || '0');
      }
      for (const [m, a] of Object.entries(ev.outputAssetsJson ?? {})) {
        balMap[m] = (balMap[m] ?? 0n) + BigInt(a || '0');
      }
    }
    if (ev.feeLamports && ev.status !== 'SKIPPED' && ev.status !== 'FAILED_DEPENDENCY') {
      balMap[SOL_MINT] = (balMap[SOL_MINT] ?? 0n) - BigInt(ev.feeLamports);
    }
  }
  return { verified: true, balances: balMap };
}

/**
 * Compares a branch against its immediate parent to identify the earliest genuinely new
 * downstream consequence after the fork point, using policy-specific and action-appropriate prose.
 */
export function findFirstConsequence(
  branch: ExplorerBranchRecord | undefined,
  parentBranch: ExplorerBranchRecord | undefined,
  decimalsByMint: Record<string, number> = {}
): ConsequenceFinding {
  if (!branch) {
    return {
      found: false,
      sequenceIndex: null,
      event: null,
      headline: 'No branch selected',
      explanation: 'Select a branch to inspect its earliest downstream consequence.',
    };
  }
  if (branch.isBaseline) {
    return {
      found: false,
      sequenceIndex: null,
      event: null,
      headline: 'Recorded timeline',
      explanation:
        'This is the recorded onchain history. Select a fork or change a decision to inspect what changes next.',
    };
  }

  const sortedEvents = [...branch.events].sort((a, b) => a.sequenceIndex - b.sequenceIndex);
  const parentEvents = [...(parentBranch?.events ?? [])].sort(
    (a, b) => a.sequenceIndex - b.sequenceIndex
  );
  const divergenceSeq = computeDivergenceIndexForBranch(branch, parentBranch);
  const divergenceEv = sortedEvents.find((e) => e.sequenceIndex === divergenceSeq);
  const summary = branch.simulationRuns?.[0]?.result?.summaryJson;

  // Sort dependencies by target sequenceIndex ascending, and only consider those that differ vs parent
  const sortedDeps = [...(branch.dependencies ?? [])]
    .map((dep) => ({
      dep,
      targetEv: sortedEvents.find((e) => e.id === dep.targetEventId),
    }))
    .filter((item): item is { dep: ExplorerDependencyRecord; targetEv: ExplorerEventNode } => {
      if (!item.targetEv || item.targetEv.sequenceIndex <= divergenceSeq) return false;
      const pEv = matchParentEvent(item.targetEv, parentEvents);
      const pDep = (parentBranch?.dependencies ?? []).find(
        (d) =>
          pEv &&
          d.targetEventId === pEv.id &&
          d.isSatisfied === item.dep.isSatisfied &&
          d.dependencyType === item.dep.dependencyType
      );
      return eventsMateriallyDiffer(item.targetEv, pEv) || !pDep;
    })
    .sort((a, b) => a.targetEv.sequenceIndex - b.targetEv.sequenceIndex);

  const earliestChangedDownstream = sortedEvents.find((ev) => {
    if (ev.sequenceIndex <= divergenceSeq) return false;
    const pEv = matchParentEvent(ev, parentEvents);
    return eventsMateriallyDiffer(ev, pEv);
  });

  let affectedEv = earliestChangedDownstream;
  if (
    sortedDeps[0] &&
    (!affectedEv || sortedDeps[0].targetEv.sequenceIndex < affectedEv.sequenceIndex)
  ) {
    affectedEv = sortedDeps[0].targetEv;
  }

  if (!affectedEv) {
    const hasLaterEvents = sortedEvents.some((ev) => ev.sequenceIndex > divergenceSeq);
    return {
      found: false,
      sequenceIndex: null,
      event: null,
      headline: hasLaterEvents ? 'No later event changed' : 'History ends at this fork',
      explanation: hasLaterEvents
        ? 'No later transaction changed after this decision.'
        : 'History ends here before we can tell whether later transactions changed.',
      coverageNote: hasLaterEvents
        ? undefined
        : 'Coverage limit: no subsequent transactions exist in this reconstructed window.',
    };
  }

  const parentEv = matchParentEvent(affectedEv, parentEvents);
  const reqEntries = Object.entries(parentEv?.inputAssetsJson ?? affectedEv.inputAssetsJson ?? {});
  const primaryMint = reqEntries[0]?.[0];
  const requiredBase = reqEntries[0]?.[1];
  const executedBase = primaryMint ? affectedEv.inputAssetsJson?.[primaryMint] : undefined;

  const { verified: heldVerified, balances: heldBalances } = reconstructHoldingsBeforeEvent(
    branch,
    affectedEv.sequenceIndex,
    parentBranch?.initialBalancesJson
  );

  const sym = primaryMint ? formatExplorerSymbol(primaryMint) : 'token';
  const verifiedDec = primaryMint
    ? tryResolveExplorerDecimals(primaryMint, decimalsByMint, affectedEv.decimalsByMintJson)
    : null;
  const decimalsVerified = verifiedDec !== null;
  const reqHuman = requiredBase && verifiedDec !== null ? formatExplorerQty(requiredBase, verifiedDec) : null;
  const heldBase = primaryMint && heldVerified ? (heldBalances[primaryMint] ?? 0n) : null;
  const heldHuman =
    heldBase !== null && verifiedDec !== null ? formatExplorerQty(heldBase.toString(), verifiedDec) : null;
  const noun = isTransferAction(affectedEv.actionType) ? 'transfer' : 'sale';

  const shortfallBase =
    heldBase !== null && requiredBase && BigInt(requiredBase) > heldBase
      ? (BigInt(requiredBase) - heldBase).toString()
      : null;
  const hasNonzeroShortfall = Boolean(shortfallBase && BigInt(shortfallBase) > 0n);

  const shortfall: ConsequenceShortfall | undefined =
    primaryMint && requiredBase
      ? {
          mint: primaryMint,
          symbol: sym,
          decimals: verifiedDec,
          decimalsVerified,
          requiredBase,
          availableBase: heldBase !== null ? heldBase.toString() : null,
          shortfallBase,
          requiredFormatted:
            verifiedDec !== null
              ? `${formatExplorerQty(requiredBase, verifiedDec)} ${sym}`
              : 'Quantity unavailable (unknown decimals)',
          availableFormatted:
            heldBase !== null
              ? verifiedDec !== null
                ? `${formatExplorerQty(heldBase.toString(), verifiedDec)} ${sym}`
                : 'Quantity unavailable (unknown decimals)'
              : null,
          shortfallFormatted:
            shortfallBase !== null
              ? verifiedDec !== null
                ? `${formatExactDecimalQty(shortfallBase, verifiedDec)} ${sym}`
                : 'Quantity unavailable (unknown decimals)'
              : null,
          hasNonzeroShortfall,
        }
      : undefined;

  const technicalEvidence: ConsequenceTechnicalEvidence = {
    rawNotes: affectedEv.notes,
    rawReason: summary?.firstAffectedReason ?? sortedDeps[0]?.dep.resolution ?? null,
    signature: affectedEv.originalSignature ?? null,
    slot: affectedEv.slot,
    feeLamports: affectedEv.feeLamports ?? null,
    mints: Array.from(
      new Set([
        ...Object.keys(affectedEv.inputAssetsJson ?? {}),
        ...Object.keys(affectedEv.outputAssetsJson ?? {}),
      ])
    ),
    rawBaseUnits: {
      ...(requiredBase && primaryMint ? { required: `${requiredBase} (${primaryMint})` } : {}),
      ...(executedBase && primaryMint ? { executed: `${executedBase} (${primaryMint})` } : {}),
      ...(heldBase !== null && primaryMint ? { heldBefore: `${heldBase.toString()} (${primaryMint})` } : {}),
    },
  };

  const forkedOutMint =
    Object.keys(
      (divergenceEv ? matchParentEvent(divergenceEv, parentEvents) : undefined)?.outputAssetsJson ?? {}
    )[0] ?? primaryMint;
  const forkedOutSym = forkedOutMint ? formatExplorerSymbol(forkedOutMint) : sym;

  // Case 1: Hold After Fork (branch kept tokens and did not attempt the later recorded event)
  if (
    branch.continuationPolicy === 'HOLD_AFTER_FORK' &&
    (affectedEv.status === 'SKIPPED' || affectedEv.status === 'HELD')
  ) {
    const keptClause =
      heldHuman !== null
        ? `kept ${heldHuman} ${sym}`
        : `kept the ${forkedOutSym} holdings from your fork`;
    return {
      found: true,
      sequenceIndex: affectedEv.sequenceIndex,
      event: affectedEv,
      headline: `Held ${heldHuman ?? sym} instead of attempting Step #${affectedEv.sequenceIndex + 1}`,
      explanation: `Under Hold After Fork, this branch ${keptClause} and did not attempt the later recorded ${noun}${reqHuman ? ` (${reqHuman} ${sym})` : ''}.`,
      shortfall,
      technicalEvidence,
    };
  }

  // Case 2: Strict Replay shortfall / blocked execution
  if (affectedEv.status === 'FAILED_DEPENDENCY') {
    if (!decimalsVerified) {
      return {
        found: true,
        sequenceIndex: affectedEv.sequenceIndex,
        event: affectedEv,
        headline: `Step #${affectedEv.sequenceIndex + 1} could not execute`,
        explanation: `Under Strict Replay, the later ${noun} could not execute, and token decimals are unavailable to format exact quantities.`,
        shortfall,
        technicalEvidence,
      };
    }
    if (reqHuman && divergenceEv?.status === 'SKIPPED') {
      const heldClause =
        heldHuman !== null
          ? `Your branch held ${heldHuman} ${sym}, so the ${noun} could not execute.`
          : `Your branch did not hold enough ${sym}, so the ${noun} could not execute.`;
      return {
        found: true,
        sequenceIndex: affectedEv.sequenceIndex,
        event: affectedEv,
        headline: `Step #${affectedEv.sequenceIndex + 1} could not execute`,
        explanation: `You skipped the ${forkedOutSym} purchase. The later ${noun} needed ${reqHuman} ${sym}. ${heldClause}`,
        shortfall,
        technicalEvidence,
      };
    }

    if (reqHuman) {
      const shortfallHuman =
        shortfallBase !== null && verifiedDec !== null
          ? formatExactDecimalQty(shortfallBase, verifiedDec)
          : null;
      const heldClause =
        heldHuman !== null
          ? shortfallHuman
            ? `Your branch held ${heldHuman} ${sym} (short by ${shortfallHuman} ${sym}), so the ${noun} could not execute.`
            : `Your branch held ${heldHuman} ${sym}, so the ${noun} could not execute.`
          : `Your branch held less than the required ${reqHuman} ${sym}, so the ${noun} could not execute.`;
      return {
        found: true,
        sequenceIndex: affectedEv.sequenceIndex,
        event: affectedEv,
        headline: `Step #${affectedEv.sequenceIndex + 1} could not execute`,
        explanation: `Under Strict Replay, this branch attempted the original ${reqHuman} ${sym} ${noun}. ${heldClause}`,
        shortfall,
        technicalEvidence,
      };
    }
  }

  // Case 3: Proportional Replay / resized quantity
  if (affectedEv.status === 'SCALED' && reqHuman && executedBase && verifiedDec !== null) {
    const execHuman = formatExplorerQty(executedBase, verifiedDec);
    const policyLabel =
      branch.continuationPolicy === 'PROPORTIONAL_REPLAY'
        ? 'Proportional Replay'
        : branch.continuationPolicy.replace(/_/g, ' ');
    return {
      found: true,
      sequenceIndex: affectedEv.sequenceIndex,
      event: affectedEv,
      headline: `Step #${affectedEv.sequenceIndex + 1} resized to ${execHuman} ${sym}`,
      explanation: `The later ${noun} originally used ${reqHuman} ${sym}. ${policyLabel} executed ${execHuman} ${sym} to match your branch holdings.`,
      shortfall,
      technicalEvidence,
    };
  }

  // Case 4: Same status with changed executed quantity vs immediate parent
  if (reqHuman && executedBase && requiredBase && executedBase !== requiredBase && verifiedDec !== null) {
    const execHuman = formatExplorerQty(executedBase, verifiedDec);
    return {
      found: true,
      sequenceIndex: affectedEv.sequenceIndex,
      event: affectedEv,
      headline: `Step #${affectedEv.sequenceIndex + 1} changed to ${execHuman} ${sym}`,
      explanation: `Compared with the parent branch (${reqHuman} ${sym}), this ${noun} executed ${execHuman} ${sym}.`,
      shortfall,
      technicalEvidence,
    };
  }

  return {
    found: true,
    sequenceIndex: affectedEv.sequenceIndex,
    event: affectedEv,
    headline: `First consequence at Step #${affectedEv.sequenceIndex + 1}`,
    explanation: `Later ${noun} #${affectedEv.sequenceIndex + 1} changed status to ${affectedEv.status.replace(/_/g, ' ').toLowerCase()} compared with its parent branch.`,
    shortfall,
    technicalEvidence,
  };
}

export function classifyBranchEventsVsParent(
  branch: ExplorerBranchRecord | undefined,
  parentBranch: ExplorerBranchRecord | undefined
): ClassifiedBranchEvent[] {
  if (!branch) return [];
  const sorted = [...branch.events].sort((a, b) => a.sequenceIndex - b.sequenceIndex);
  if (branch.isBaseline) {
    return sorted.map((event) => ({ event, role: 'UNCHANGED' as const }));
  }
  const parentEvents = [...(parentBranch?.events ?? [])].sort(
    (a, b) => a.sequenceIndex - b.sequenceIndex
  );
  const divergenceSeq = computeDivergenceIndexForBranch(branch, parentBranch);
  const firstConseq = findFirstConsequence(branch, parentBranch);

  return sorted.map((event) => {
    if (event.sequenceIndex === divergenceSeq) {
      return { event, role: 'FORK_POINT' };
    }
    if (firstConseq.found && event.sequenceIndex === firstConseq.sequenceIndex) {
      return { event, role: 'FIRST_CONSEQUENCE' };
    }
    if (event.sequenceIndex > divergenceSeq) {
      const pEv = matchParentEvent(event, parentEvents);
      if (eventsMateriallyDiffer(event, pEv)) {
        return { event, role: 'CHANGED_DOWNSTREAM' };
      }
    }
    return { event, role: 'UNCHANGED' };
  });
}

export function computeBranchHoldingsAtStep(
  branches: ExplorerBranchRecord[],
  targetSeq: number,
  decimalsByMint: Record<string, number> = {}
): BranchSpectrumSnapshot[] {
  const baseline = branches.find((b) => b.isBaseline) ?? branches[0];
  const baseRecon = baseline
    ? reconstructHoldingsBeforeEvent(baseline, targetSeq + 1, baseline.initialBalancesJson)
    : { verified: false, balances: {} as Record<string, bigint> };

  let altCounter = 0;
  return branches.map((branch) => {
    const color = branch.isBaseline
      ? '#EDEDE4'
      : altCounter++ % 2 === 0
        ? '#BDFF69'
        : '#8C80FF';
    const sorted = [...branch.events].sort((a, b) => a.sequenceIndex - b.sequenceIndex);
    const evAtStep = sorted.find((e) => e.sequenceIndex === targetSeq);
    const recon = reconstructHoldingsBeforeEvent(
      branch,
      targetSeq + 1,
      baseline?.initialBalancesJson
    );

    let fees = 0n;
    for (const ev of sorted) {
      if (ev.sequenceIndex > targetSeq) break;
      if (ev.feeLamports && ev.status !== 'SKIPPED' && ev.status !== 'FAILED_DEPENDENCY') {
        fees += BigInt(ev.feeLamports);
      }
    }

    const allMints = new Set<string>([
      ...Object.keys(recon.balances),
      ...Object.keys(baseRecon.balances),
    ]);

    const holdings: BranchHoldingEntry[] = recon.verified
      ? Array.from(allMints)
          .filter((m) => (recon.balances[m] ?? 0n) > 0n || (baseRecon.balances[m] ?? 0n) > 0n)
          .map((mint) => {
            const dec = resolveExplorerDecimals(mint, decimalsByMint, evAtStep?.decimalsByMintJson);
            const cur = recon.balances[mint] ?? 0n;
            const baseVal = baseRecon.balances[mint] ?? 0n;
            const diff = cur - baseVal;
            const deltaFormatted =
              branch.isBaseline || !baseRecon.verified || diff === 0n
                ? null
                : `${diff > 0n ? '+' : '-'}${formatExplorerQty((diff > 0n ? diff : -diff).toString(), dec)} ${formatExplorerSymbol(mint)}`;
            return {
              mint,
              symbol: formatExplorerSymbol(mint),
              amountBase: cur.toString(),
              formatted: `${formatExplorerQty(cur.toString(), dec)} ${formatExplorerSymbol(mint)}`,
              deltaFormatted,
            };
          })
      : [];

    return {
      branchId: branch.id,
      branchName: branch.name,
      isBaseline: branch.isBaseline,
      color,
      statusAtStep: evAtStep?.status ?? 'NOT_IN_WINDOW',
      feesLamports: fees.toString(),
      holdingsVerified: recon.verified,
      coverageMissingReason: recon.verified
        ? null
        : 'Opening balances are unavailable for this branch window.',
      holdings,
    };
  });
}
