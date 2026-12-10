export type WalletRelationship = 'LINKED' | 'WATCHED';

export interface WorkspaceWalletSummary {
  walletId: string;
  address: string;
  network: string;
  nickname: string;
  relationship: WalletRelationship;
  verifiedAt: string | null;
  lastSyncedSlot: string | null;
  lastActivityAt: string | null;
  completenessPct: number;
  savedTimelinesCount: number;
}

export interface TransferLegInput {
  mint: string | null;
  amountBase: string | null;
  decimals: number | null;
  decimalsVerified?: boolean;
  direction: 'OUTFLOW' | 'INFLOW' | 'NEUTRAL';
  actionType: string;
  sourceOwner?: string | null;
  destinationOwner?: string | null;
}

export interface WalletTxParticipation {
  network?: string;
  walletAddress: string;
  walletLabel: string;
  signature: string;
  slot: number;
  blockTime: string | null;
  succeeded: boolean;
  feeLamports: string;
  classification: string;
  mint: string | null;
  amountBase: string | null;
  decimals: number | null;
  decimalsVerified?: boolean;
  direction: 'OUTFLOW' | 'INFLOW' | 'NEUTRAL';
  sourceOwner?: string | null;
  destinationOwner?: string | null;
  legs?: TransferLegInput[];
}

export interface CombinedActivityTransferLeg {
  actionType: string;
  mint: string | null;
  symbol: string | null;
  formatted: string;
  direction: 'OUTFLOW' | 'INFLOW' | 'NEUTRAL';
  walletAddress: string;
  walletLabel: string;
  isInternalTransfer: boolean;
}

export interface CombinedActivityItem {
  network: string;
  signature: string;
  slot: number;
  blockTime: string | null;
  succeeded: boolean;
  feeLamports: string;
  isInternalTransfer: boolean;
  headline: string;
  transfers: CombinedActivityTransferLeg[];
  participatingWallets: Array<{ address: string; label: string; direction: string }>;
}

export interface RecordedMintBalance {
  amountBase: string;
  decimals: number | null;
  decimalsVerified?: boolean;
}

export interface RecordedWalletBalanceSnapshot {
  walletAddress: string;
  network?: string;
  completenessPct: number;
  snapshotSlot?: number | null;
  snapshotTimestamp: string | null;
  snapshotSource?: 'LEDGER_CHECKPOINT' | 'TX_POST_BALANCE_SCOPED' | 'MISSING';
  isCompleteWalletSnapshot?: boolean;
  balancesByMint: Record<string, RecordedMintBalance>;
}

export interface PerWalletSnapshotSummary {
  walletAddress: string;
  walletLabel: string;
  network: string;
  snapshotSlot: number | null;
  snapshotTimestamp: string | null;
  snapshotSource: 'LEDGER_CHECKPOINT' | 'TX_POST_BALANCE_SCOPED' | 'MISSING';
  isCompleteWalletSnapshot: boolean;
  completenessPct: number;
  balances: Array<{
    mint: string;
    symbol: string;
    amountBase: string;
    decimals: number | null;
    decimalsVerified: boolean;
    formatted: string;
  }>;
}

export type PriceQuoteInput =
  | string
  | null
  | undefined
  | { priceUsd: string | null | undefined; pricedAt?: string | null };

export interface MultiWalletOverviewOptions {
  pricesUsdByMint?: Record<string, PriceQuoteInput>;
  valuationTimestamp?: string | null;
}

export interface MultiWalletOverviewResult {
  wallets: WorkspaceWalletSummary[];
  combinedTotalStatus: 'AVAILABLE' | 'UNAVAILABLE';
  combinedTotalReason: string | null;
  commonCutoffSlot: number | null;
  commonCutoffTimestamp: string | null;
  valuationTimestamp: string | null;
  perWalletSnapshots: PerWalletSnapshotSummary[];
  combinedRecordedBalances: Array<{
    mint: string;
    symbol: string;
    amountBase: string;
    formatted: string;
    decimals: number;
    partialCoverage: boolean;
    contributingWalletCount: number;
    estimatedUsd: string | null;
    priceTimestamp: string | null;
  }>;
  hasPartialCoverage: boolean;
  missingValuationMints: string[];
  note: string;
}

export interface TwoWalletComparisonResult {
  walletA: WorkspaceWalletSummary;
  walletB: WorkspaceWalletSummary;
  cutoffStatus: 'SHARED' | 'MISMATCHED' | 'PARTIAL';
  cutoffReason: string | null;
  commonCutoffSlot: number | null;
  commonCutoffTimestamp: string | null;
  dateRangeStart: string | null;
  dateRangeEnd: string | null;
  units: string;
  coverageA: 'COMPLETE' | 'PARTIAL' | 'MISSING';
  coverageB: 'COMPLETE' | 'PARTIAL' | 'MISSING';
  truncatedHistory: boolean;
  valuationTimestamp: string | null;
  sharedInternalTransferCount: number;
  sharedInternalTransfers: CombinedActivityItem[];
  walletASnapshot: PerWalletSnapshotSummary | null;
  walletBSnapshot: PerWalletSnapshotSummary | null;
}

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const KNOWN_SYMS: Record<string, string> = {
  [SOL_MINT]: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'BONK',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'JUP',
};

function fmtSym(mint: string): string {
  return KNOWN_SYMS[mint] ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

function fmtQty(base: string, decimals: number | null, decimalsVerified = true): string {
  if (decimals === null || decimals === undefined || !decimalsVerified) {
    return 'Quantity unavailable (unknown decimals)';
  }
  const num = Number(base || '0') / Math.pow(10, decimals);
  if (!Number.isFinite(num)) return 'Quantity unavailable';
  if (Math.abs(num) >= 1_000_000) return `${Number((num / 1_000_000).toFixed(2))}M`;
  if (Math.abs(num) >= 1_000) return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return num.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

function isSwapAction(actionType: string): boolean {
  return actionType.toUpperCase().includes('SWAP');
}

function isTransferAction(actionType: string): boolean {
  const up = actionType.toUpperCase();
  if (up.includes('SWAP')) return false;
  return up.includes('TRANSFER') || up.includes('SEND') || up.includes('RECEIVE');
}

export function deduplicateWallets<
  T extends { address: string; network: string; relationship?: WalletRelationship }
>(wallets: T[]): T[] {
  const byKey = new Map<string, T>();
  for (const w of wallets) {
    const k = `${w.network}:${w.address}`;
    const existing = byKey.get(k);
    if (!existing) {
      byKey.set(k, w);
    } else if (existing.relationship !== 'LINKED' && w.relationship === 'LINKED') {
      byKey.set(k, w);
    }
  }
  return Array.from(byKey.values());
}

/**
 * Groups activity once by (network, signature), reads all transfer legs,
 * detects internal transfers ONLY from evidenced source/destination ownership
 * on non-swap transfers, and never invents 9 decimals when decimals are unknown.
 */
export function aggregateMultiWalletActivity(
  participations: WalletTxParticipation[]
): CombinedActivityItem[] {
  const byTxKey = new Map<string, WalletTxParticipation[]>();
  for (const p of participations) {
    const net = p.network ?? 'mainnet-beta';
    const key = `${net}:${p.signature}`;
    const arr = byTxKey.get(key) ?? [];
    if (!arr.some((x) => x.walletAddress === p.walletAddress)) {
      arr.push({ ...p, network: net });
    }
    byTxKey.set(key, arr);
  }

  const items: CombinedActivityItem[] = [];
  for (const group of byTxKey.values()) {
    const first = group[0]!;
    const network = first.network ?? 'mainnet-beta';
    const walletLabelByAddr = new Map(group.map((g) => [g.walletAddress, g.walletLabel]));
    const participatingAddrSet = new Set(group.map((g) => g.walletAddress));

    const expandedLegs: Array<TransferLegInput & { walletAddress: string; walletLabel: string }> = [];
    for (const p of group) {
      const sourceLegs: TransferLegInput[] =
        p.legs && p.legs.length > 0
          ? p.legs
          : [
              {
                mint: p.mint,
                amountBase: p.amountBase,
                decimals: p.decimals,
                decimalsVerified: p.decimalsVerified ?? (p.decimals !== null && p.decimals !== undefined),
                direction: p.direction,
                actionType: p.classification,
                sourceOwner: p.sourceOwner ?? null,
                destinationOwner: p.destinationOwner ?? null,
              },
            ];
      for (const leg of sourceLegs) {
        expandedLegs.push({
          ...leg,
          decimalsVerified: leg.decimalsVerified ?? (leg.decimals !== null && leg.decimals !== undefined),
          walletAddress: p.walletAddress,
          walletLabel: p.walletLabel,
        });
      }
    }

    const transferLegsOut: CombinedActivityTransferLeg[] = [];
    let anyInternalTransfer = false;
    let internalHeadline: string | null = null;

    // Detect internal transfers from evidenced sourceOwner/destinationOwner on non-swap transfer legs
    for (const leg of expandedLegs) {
      const legIsTransfer = isTransferAction(leg.actionType);
      const legIsSwap = isSwapAction(leg.actionType);

      let legInternal = false;
      let outLabel = leg.walletLabel;
      let inLabel = leg.walletLabel;

      if (legIsTransfer && !legIsSwap) {
        if (
          leg.sourceOwner &&
          leg.destinationOwner &&
          leg.sourceOwner !== leg.destinationOwner &&
          participatingAddrSet.has(leg.sourceOwner) &&
          participatingAddrSet.has(leg.destinationOwner)
        ) {
          legInternal = true;
          outLabel = walletLabelByAddr.get(leg.sourceOwner) ?? leg.sourceOwner.slice(0, 4);
          inLabel = walletLabelByAddr.get(leg.destinationOwner) ?? leg.destinationOwner.slice(0, 4);
        } else if (leg.direction === 'OUTFLOW' && leg.mint && leg.amountBase) {
          // Check if a different participating wallet has a matching non-swap INFLOW leg where owner evidence is consistent
          const matchingIn = expandedLegs.find(
            (other) =>
              other.walletAddress !== leg.walletAddress &&
              isTransferAction(other.actionType) &&
              !isSwapAction(other.actionType) &&
              other.direction === 'INFLOW' &&
              other.mint === leg.mint &&
              other.amountBase === leg.amountBase &&
              (!leg.destinationOwner || leg.destinationOwner === other.walletAddress) &&
              (!other.sourceOwner || other.sourceOwner === leg.walletAddress)
          );
          if (matchingIn) {
            legInternal = true;
            outLabel = leg.walletLabel;
            inLabel = matchingIn.walletLabel;
          }
        }
      }

      const verifiedDec = Boolean(leg.decimalsVerified && leg.decimals !== null && leg.decimals !== undefined);
      const qtyStr =
        leg.amountBase && leg.mint
          ? verifiedDec
            ? fmtQty(leg.amountBase, leg.decimals, true)
            : 'Quantity unavailable (unknown decimals)'
          : 'Amount unavailable';
      const sym = leg.mint ? fmtSym(leg.mint) : null;

      if (legInternal && !internalHeadline) {
        anyInternalTransfer = true;
        internalHeadline =
          verifiedDec && sym
            ? `${outLabel} → ${inLabel} · ${qtyStr} ${sym} · internal transfer`
            : `${outLabel} → ${inLabel} · ${sym ?? 'token'} · internal transfer (${qtyStr})`;
      } else if (legInternal) {
        anyInternalTransfer = true;
      }

      transferLegsOut.push({
        actionType: leg.actionType,
        mint: leg.mint,
        symbol: sym,
        formatted: sym && verifiedDec ? `${qtyStr} ${sym}` : qtyStr,
        direction: leg.direction,
        walletAddress: leg.walletAddress,
        walletLabel: leg.walletLabel,
        isInternalTransfer: legInternal,
      });
    }

    let headline = first.classification.replace(/_/g, ' ').toLowerCase();
    if (internalHeadline) {
      headline = internalHeadline;
    } else if (transferLegsOut.length > 1) {
      const summaryParts = transferLegsOut
        .slice(0, 2)
        .map((t) => `${t.walletLabel}: ${t.formatted}`);
      headline = `${first.classification.replace(/_/g, ' ').toLowerCase()} · ${summaryParts.join(' · ')}${
        transferLegsOut.length > 2 ? ` (+${transferLegsOut.length - 2} more)` : ''
      }`;
    } else if (transferLegsOut[0]) {
      const t = transferLegsOut[0];
      headline = `${t.walletLabel} · ${t.formatted} · ${t.actionType.toLowerCase().replace(/_/g, ' ')}`;
    }

    items.push({
      network,
      signature: first.signature,
      slot: first.slot,
      blockTime: first.blockTime,
      succeeded: first.succeeded,
      feeLamports: first.feeLamports,
      isInternalTransfer: anyInternalTransfer,
      headline,
      transfers: transferLegsOut,
      participatingWallets: group.map((g) => ({
        address: g.walletAddress,
        label: g.walletLabel,
        direction: g.direction,
      })),
    });
  }

  return items.sort((a, b) => b.slot - a.slot);
}

function resolveSnapshotCompleteness(snap: RecordedWalletBalanceSnapshot): {
  source: 'LEDGER_CHECKPOINT' | 'TX_POST_BALANCE_SCOPED' | 'MISSING';
  isComplete: boolean;
} {
  const source =
    snap.snapshotSource ??
    (Object.keys(snap.balancesByMint).length === 0 ? 'MISSING' : 'LEDGER_CHECKPOINT');
  if (source === 'TX_POST_BALANCE_SCOPED' || source === 'MISSING') {
    return { source, isComplete: false };
  }
  const isComplete =
    snap.isCompleteWalletSnapshot !== undefined
      ? snap.isCompleteWalletSnapshot && snap.completenessPct >= 100
      : snap.completenessPct >= 100;
  return { source, isComplete };
}

function buildPerWalletSummary(
  wallet: WorkspaceWalletSummary,
  snap: RecordedWalletBalanceSnapshot | undefined
): PerWalletSnapshotSummary {
  const resolved = snap
    ? resolveSnapshotCompleteness(snap)
    : { source: 'MISSING' as const, isComplete: false };

  const balances = Object.entries(snap?.balancesByMint ?? {}).map(([mint, info]) => {
    const decimalsVerified =
      info.decimalsVerified ?? (info.decimals !== null && info.decimals !== undefined);
    const decimals = decimalsVerified ? info.decimals : null;
    return {
      mint,
      symbol: fmtSym(mint),
      amountBase: info.amountBase ?? '0',
      decimals,
      decimalsVerified,
      formatted:
        decimalsVerified && decimals !== null
          ? `${fmtQty(info.amountBase ?? '0', decimals, true)} ${fmtSym(mint)}`
          : `${fmtSym(mint)}: Quantity unavailable (unknown decimals)`,
    };
  });

  return {
    walletAddress: wallet.address,
    walletLabel: wallet.nickname,
    network: snap?.network ?? wallet.network,
    snapshotSlot: snap?.snapshotSlot ?? null,
    snapshotTimestamp: snap?.snapshotTimestamp ?? null,
    snapshotSource: resolved.source,
    isCompleteWalletSnapshot: resolved.isComplete,
    completenessPct: snap?.completenessPct ?? wallet.completenessPct,
    balances,
  };
}

export interface SnapshotCompatibilityDecision {
  status: 'COMPATIBLE' | 'PARTIAL' | 'MISMATCHED';
  reason: string | null;
  commonCutoffSlot: number | null;
  commonCutoffTimestamp: string | null;
  incompatibleDecimalMints: string[];
}

export function evaluateSnapshotCompatibility(
  perWalletSnapshots: PerWalletSnapshotSummary[]
): SnapshotCompatibilityDecision {
  const mintMeta = new Map<string, { decimals: number | null; valid: boolean }>();
  for (const ps of perWalletSnapshots) {
    for (const b of ps.balances) {
      const existing = mintMeta.get(b.mint);
      const entryValid = Boolean(b.decimalsVerified && b.decimals !== null);
      if (!existing) {
        mintMeta.set(b.mint, { decimals: b.decimals, valid: entryValid });
      } else {
        if (!entryValid || !existing.valid || existing.decimals !== b.decimals) {
          existing.valid = false;
        }
      }
    }
  }
  const incompatibleDecimalMints = Array.from(mintMeta.entries())
    .filter(([, meta]) => !meta.valid)
    .map(([mint]) => mint);

  if (perWalletSnapshots.length === 0) {
    return {
      status: 'PARTIAL',
      reason: 'Add or connect at least one wallet to view recorded balances.',
      commonCutoffSlot: null,
      commonCutoffTimestamp: null,
      incompatibleDecimalMints,
    };
  }

  const networks = new Set(perWalletSnapshots.map((s) => s.network));
  if (networks.size > 1) {
    return {
      status: 'MISMATCHED',
      reason: 'Cannot combine balances across different Solana networks.',
      commonCutoffSlot: null,
      commonCutoffTimestamp: null,
      incompatibleDecimalMints,
    };
  }

  if (perWalletSnapshots.some((s) => !s.isCompleteWalletSnapshot || s.completenessPct < 100)) {
    return {
      status: 'PARTIAL',
      reason:
        'Combined total unavailable: one or more wallets only have partial coverage or transaction-scoped post-balances rather than a complete wallet snapshot.',
      commonCutoffSlot: null,
      commonCutoffTimestamp: null,
      incompatibleDecimalMints,
    };
  }

  const slots = perWalletSnapshots.map((s) => s.snapshotSlot);
  const timestamps = perWalletSnapshots.map((s) => s.snapshotTimestamp);
  const hasAnySlot = slots.some((sl) => sl !== null && sl !== undefined);
  const allHaveSlots = slots.every((sl) => sl !== null && sl !== undefined);

  if (hasAnySlot && !allHaveSlots) {
    return {
      status: 'MISMATCHED',
      reason:
        'Mixed snapshot evidence: some wallets have a verified slot while others only have a timestamp, so a common historical cutoff cannot be established.',
      commonCutoffSlot: null,
      commonCutoffTimestamp: null,
      incompatibleDecimalMints,
    };
  }

  if (allHaveSlots) {
    const distinctSlots = new Set(slots);
    if (distinctSlots.size > 1) {
      return {
        status: 'MISMATCHED',
        reason:
          'Combined total unavailable: wallet snapshots were captured at different historical slots. View each wallet’s own timestamp below.',
        commonCutoffSlot: null,
        commonCutoffTimestamp: null,
        incompatibleDecimalMints,
      };
    }
    return {
      status: 'COMPATIBLE',
      reason:
        incompatibleDecimalMints.length > 0
          ? 'Some tokens have unverified or mismatched decimals and were excluded from the combined total.'
          : null,
      commonCutoffSlot: slots[0] ?? null,
      commonCutoffTimestamp: timestamps[0] ?? null,
      incompatibleDecimalMints,
    };
  }

  const allHaveTimestamps = timestamps.every((t) => Boolean(t));
  const distinctTimestamps = new Set(timestamps);
  if (!allHaveTimestamps || distinctTimestamps.size > 1) {
    return {
      status: 'MISMATCHED',
      reason:
        'Combined total unavailable: wallet snapshots represent different timestamps or missing cutoffs. View each wallet’s timestamped balance below.',
      commonCutoffSlot: null,
      commonCutoffTimestamp: null,
      incompatibleDecimalMints,
    };
  }

  return {
    status: 'COMPATIBLE',
    reason:
      incompatibleDecimalMints.length > 0
        ? 'Some tokens have unverified or mismatched decimals and were excluded from the combined total.'
        : null,
    commonCutoffSlot: null,
    commonCutoffTimestamp: timestamps[0] ?? null,
    incompatibleDecimalMints,
  };
}

/**
 * Combines recorded onchain balances ONLY when wallets share the same network,
 * complete wallet snapshots (never scoped tx post-balances alone), a common cutoff
 * slot or timestamp, and verified decimals.
 */
export function buildMultiWalletOverview(
  wallets: WorkspaceWalletSummary[],
  snapshots: RecordedWalletBalanceSnapshot[],
  optionsOrPrices: MultiWalletOverviewOptions | Record<string, string | null | undefined> = {}
): MultiWalletOverviewResult {
  const dedupedWallets = deduplicateWallets(wallets);
  const opts: MultiWalletOverviewOptions =
    'pricesUsdByMint' in optionsOrPrices || 'valuationTimestamp' in optionsOrPrices
      ? (optionsOrPrices as MultiWalletOverviewOptions)
      : { pricesUsdByMint: optionsOrPrices as Record<string, string | null | undefined> };
  const pricesUsdByMint = opts.pricesUsdByMint ?? {};
  const valuationTimestamp = opts.valuationTimestamp ?? null;

  const snapByAddr = new Map<string, RecordedWalletBalanceSnapshot>();
  for (const s of snapshots) {
    snapByAddr.set(`${s.network ?? 'mainnet-beta'}:${s.walletAddress}`, s);
    if (!snapByAddr.has(s.walletAddress)) snapByAddr.set(s.walletAddress, s);
  }

  const perWalletSnapshots = dedupedWallets.map((w) =>
    buildPerWalletSummary(w, snapByAddr.get(`${w.network}:${w.address}`) ?? snapByAddr.get(w.address))
  );

  const compatibility = evaluateSnapshotCompatibility(perWalletSnapshots);
  const hasPartialCoverage =
    compatibility.status === 'PARTIAL' ||
    perWalletSnapshots.some((s) => !s.isCompleteWalletSnapshot || s.completenessPct < 100);

  const combinedTotalStatus: 'AVAILABLE' | 'UNAVAILABLE' =
    compatibility.status === 'COMPATIBLE' ? 'AVAILABLE' : 'UNAVAILABLE';
  const combinedTotalReason = compatibility.reason;
  const commonCutoffSlot = compatibility.commonCutoffSlot;
  const commonCutoffTimestamp = compatibility.commonCutoffTimestamp;
  const incompatibleMintSet = new Set(compatibility.incompatibleDecimalMints);

  const missingValuationMints: string[] = [];
  const combinedRecordedBalances: MultiWalletOverviewResult['combinedRecordedBalances'] = [];

  if (combinedTotalStatus === 'AVAILABLE') {
    const mintTotals = new Map<
      string,
      {
        amountBase: bigint;
        decimals: number | null;
        decimalsValid: boolean;
        walletSet: Set<string>;
      }
    >();

    for (const ps of perWalletSnapshots) {
      for (const b of ps.balances) {
        const cur = mintTotals.get(b.mint) ?? {
          amountBase: 0n,
          decimals: b.decimals,
          decimalsValid: b.decimalsVerified && b.decimals !== null,
          walletSet: new Set<string>(),
        };
        if (!b.decimalsVerified || b.decimals === null || cur.decimals !== b.decimals) {
          cur.decimalsValid = false;
        }
        cur.amountBase += BigInt(b.amountBase || '0');
        cur.walletSet.add(ps.walletAddress);
        mintTotals.set(b.mint, cur);
      }
    }

    for (const [mint, agg] of mintTotals.entries()) {
      if (!agg.decimalsValid || agg.decimals === null || incompatibleMintSet.has(mint)) {
        continue;
      }
      const quote = pricesUsdByMint[mint];
      const priceStr =
        typeof quote === 'object' && quote !== null ? quote.priceUsd : quote;
      const priceTs =
        typeof quote === 'object' && quote !== null
          ? quote.pricedAt ?? valuationTimestamp
          : valuationTimestamp;

      let estimatedUsd: string | null = null;
      if (priceStr) {
        const qtyNum = Number(agg.amountBase.toString()) / Math.pow(10, agg.decimals);
        const priceNum = Number(priceStr);
        estimatedUsd =
          Number.isFinite(qtyNum) && Number.isFinite(priceNum)
            ? (qtyNum * priceNum).toFixed(2)
            : null;
      } else {
        missingValuationMints.push(mint);
      }

      combinedRecordedBalances.push({
        mint,
        symbol: fmtSym(mint),
        amountBase: agg.amountBase.toString(),
        formatted: `${fmtQty(agg.amountBase.toString(), agg.decimals, true)} ${fmtSym(mint)}`,
        decimals: agg.decimals,
        partialCoverage: false,
        contributingWalletCount: agg.walletSet.size,
        estimatedUsd,
        priceTimestamp: estimatedUsd ? priceTs ?? null : null,
      });
    }
  }

  return {
    wallets: dedupedWallets,
    combinedTotalStatus,
    combinedTotalReason,
    commonCutoffSlot,
    commonCutoffTimestamp,
    valuationTimestamp,
    perWalletSnapshots,
    combinedRecordedBalances,
    hasPartialCoverage,
    missingValuationMints,
    note:
      'Recorded onchain balances only. Hypothetical counterfactual branches are never added into wallet totals.',
  };
}

export function buildTwoWalletComparison(
  walletA: WorkspaceWalletSummary,
  walletB: WorkspaceWalletSummary,
  snapshotA: RecordedWalletBalanceSnapshot | undefined,
  snapshotB: RecordedWalletBalanceSnapshot | undefined,
  activity: CombinedActivityItem[],
  options: { truncatedHistory?: boolean; valuationTimestamp?: string | null } = {}
): TwoWalletComparisonResult {
  const sumA = buildPerWalletSummary(walletA, snapshotA);
  const sumB = buildPerWalletSummary(walletB, snapshotB);

  const covA: 'COMPLETE' | 'PARTIAL' | 'MISSING' =
    sumA.snapshotSource === 'MISSING'
      ? 'MISSING'
      : sumA.isCompleteWalletSnapshot
        ? 'COMPLETE'
        : 'PARTIAL';
  const covB: 'COMPLETE' | 'PARTIAL' | 'MISSING' =
    sumB.snapshotSource === 'MISSING'
      ? 'MISSING'
      : sumB.isCompleteWalletSnapshot
        ? 'COMPLETE'
        : 'PARTIAL';

  const compatibility = evaluateSnapshotCompatibility([sumA, sumB]);
  const cutoffStatus: 'SHARED' | 'MISMATCHED' | 'PARTIAL' =
    compatibility.status === 'COMPATIBLE'
      ? 'SHARED'
      : compatibility.status === 'PARTIAL'
        ? 'PARTIAL'
        : 'MISMATCHED';
  const cutoffReason = compatibility.reason;
  const commonCutoffSlot = compatibility.commonCutoffSlot;
  const commonCutoffTimestamp = compatibility.commonCutoffTimestamp;

  const sharedInternal = activity.filter(
    (item) =>
      item.isInternalTransfer &&
      item.participatingWallets.some((iw) => iw.address === walletA.address) &&
      item.participatingWallets.some((iw) => iw.address === walletB.address)
  );

  const relevantTimes = activity
    .filter(
      (item) =>
        item.blockTime &&
        (item.participatingWallets.some((iw) => iw.address === walletA.address) ||
          item.participatingWallets.some((iw) => iw.address === walletB.address))
    )
    .map((item) => item.blockTime!)
    .sort();

  return {
    walletA,
    walletB,
    cutoffStatus,
    cutoffReason,
    commonCutoffSlot,
    commonCutoffTimestamp,
    dateRangeStart: relevantTimes[0] ?? null,
    dateRangeEnd: relevantTimes[relevantTimes.length - 1] ?? null,
    units: 'Verified token decimals (per-mint)',
    coverageA: covA,
    coverageB: covB,
    truncatedHistory: Boolean(options.truncatedHistory),
    valuationTimestamp: options.valuationTimestamp ?? null,
    sharedInternalTransferCount: sharedInternal.length,
    sharedInternalTransfers: sharedInternal.slice(0, 10),
    walletASnapshot: sumA,
    walletBSnapshot: sumB,
  };
}

export interface UniverseDiagramSummary {
  hasAlternativeBranch: boolean;
  branchCount: number;
  totalEvents: number;
  forkPositionRatio: number | null;
  outcome: 'BLOCKED' | 'HELD' | 'RESIZED' | 'UNCHANGED' | 'UNKNOWN';
  outcomeLabel: string;
}

export function buildUniverseDiagramSummary(
  branches: Array<{
    isBaseline?: boolean;
    continuationPolicy?: string;
    events?: Array<{ sequenceIndex: number; status: string; isModified: boolean }>;
    _count?: { events?: number };
  }>
): UniverseDiagramSummary {
  const branchCount = branches.length;
  const baseline = branches.find((b) => b.isBaseline) ?? branches[0];
  const alt = branches.find((b) => !b.isBaseline);
  const baseEvents = baseline?.events ?? [];
  const altEvents = alt?.events ?? [];
  const totalEvents = Math.max(
    baseEvents.length,
    altEvents.length,
    baseline?._count?.events ?? 0,
    alt?._count?.events ?? 0
  );

  if (!alt || altEvents.length === 0) {
    return {
      hasAlternativeBranch: Boolean(alt),
      branchCount,
      totalEvents,
      forkPositionRatio: null,
      outcome: 'UNKNOWN',
      outcomeLabel: alt ? 'Outcome unknown' : 'Recorded timeline',
    };
  }

  const sortedAlt = [...altEvents].sort((a, b) => a.sequenceIndex - b.sequenceIndex);
  const forkEv = sortedAlt.find((e) => e.isModified) ?? sortedAlt[0];
  const forkSeq = forkEv ? forkEv.sequenceIndex : 0;
  const forkPositionRatio =
    totalEvents > 1 ? Math.min(0.85, Math.max(0.15, forkSeq / (totalEvents - 1))) : 0.35;

  const downstream = sortedAlt.filter((e) => e.sequenceIndex > forkSeq);
  const hasBlocked = sortedAlt.some(
    (e) => e.status === 'FAILED_DEPENDENCY' || e.status === 'FAILED_ONCHAIN'
  );
  if (hasBlocked) {
    return {
      hasAlternativeBranch: true,
      branchCount,
      totalEvents,
      forkPositionRatio,
      outcome: 'BLOCKED',
      outcomeLabel: 'Later sale blocked',
    };
  }

  if (alt.continuationPolicy === 'HOLD_AFTER_FORK') {
    return {
      hasAlternativeBranch: true,
      branchCount,
      totalEvents,
      forkPositionRatio,
      outcome: 'HELD',
      outcomeLabel: 'Tokens held',
    };
  }

  const hasResized = downstream.some((e) => e.status === 'SCALED' || e.status === 'MODIFIED');
  if (hasResized) {
    return {
      hasAlternativeBranch: true,
      branchCount,
      totalEvents,
      forkPositionRatio,
      outcome: 'RESIZED',
      outcomeLabel: 'Later trade resized',
    };
  }

  if (downstream.length > 0 && downstream.every((e) => e.status === 'EXECUTED')) {
    return {
      hasAlternativeBranch: true,
      branchCount,
      totalEvents,
      forkPositionRatio,
      outcome: 'UNCHANGED',
      outcomeLabel: 'No downstream change',
    };
  }

  return {
    hasAlternativeBranch: true,
    branchCount,
    totalEvents,
    forkPositionRatio,
    outcome: 'UNKNOWN',
    outcomeLabel: 'Outcome unknown',
  };
}
