export * from './types.js';
export * from './adapters.js';

import type { RawSolanaTransaction } from '@forkmorrow/solana';
import { BUILTIN_ADAPTERS, extractWalletBalanceDeltas, SOL_MINT, UNKNOWN_PROTOCOL_ADAPTER } from './adapters.js';
import type {
  DecodedAssetDelta,
  DecodedInstructionEvent,
  ProtocolAdapter,
  ProtocolCompatibility,
} from './types.js';

function parseInstructionDeltas(
  parsed: Record<string, unknown> | undefined
): DecodedAssetDelta[] | null {
  if (!parsed) return null;
  const info = (parsed.info as Record<string, unknown> | undefined) ?? parsed;
  const inMint = typeof info.inMint === 'string' ? info.inMint : null;
  const outMint = typeof info.outMint === 'string' ? info.outMint : null;
  const inAmount = typeof info.inAmountBase === 'string' || typeof info.inAmountBase === 'number'
    ? String(info.inAmountBase)
    : null;
  const outAmount = typeof info.outAmountBase === 'string' || typeof info.outAmountBase === 'number'
    ? String(info.outAmountBase)
    : null;
  if (!inMint || !outMint || !inAmount || !outAmount) return null;

  return [
    {
      mint: inMint,
      deltaBase: `-${inAmount.replace('-', '')}`,
      decimals: Number(info.inDecimals ?? (inMint === SOL_MINT ? 9 : 6)),
      direction: 'OUTFLOW',
      isExternalFlow: false,
    },
    {
      mint: outMint,
      deltaBase: outAmount.replace('-', ''),
      decimals: Number(info.outDecimals ?? (outMint === SOL_MINT ? 9 : 6)),
      direction: 'INFLOW',
      isExternalFlow: false,
    },
  ];
}

function extractInnerInstructionDeltas(
  tx: RawSolanaTransaction,
  ixIndex: number,
  walletAddress: string
): DecodedAssetDelta[] | null {
  const innerGroup = tx.innerInstructions?.find((g) => g.index === ixIndex);
  if (!innerGroup || innerGroup.instructions.length === 0) return null;

  const netByMint = new Map<string, { delta: bigint; decimals: number }>();
  for (const inner of innerGroup.instructions) {
    const parsed = (inner as { parsed?: Record<string, unknown> }).parsed;
    if (!parsed) continue;
    const info = (parsed.info as Record<string, unknown> | undefined) ?? parsed;
    const amountRaw = info.amount ?? (info.tokenAmount as Record<string, unknown> | undefined)?.amount;
    const mint = typeof info.mint === 'string' ? info.mint : null;
    if (!amountRaw || !mint) continue;
    const amt = BigInt(String(amountRaw));
    const decimals = Number((info.tokenAmount as Record<string, unknown> | undefined)?.decimals ?? 6);
    const authority = typeof info.authority === 'string' ? info.authority : null;
    const dest = typeof info.destinationOwner === 'string' ? info.destinationOwner : null;
    if (authority === walletAddress) {
      const prev = netByMint.get(mint) ?? { delta: 0n, decimals };
      netByMint.set(mint, { delta: prev.delta - amt, decimals });
    } else if (dest === walletAddress) {
      const prev = netByMint.get(mint) ?? { delta: 0n, decimals };
      netByMint.set(mint, { delta: prev.delta + amt, decimals });
    }
  }

  const deltas: DecodedAssetDelta[] = [];
  for (const [mint, v] of netByMint.entries()) {
    if (v.delta === 0n) continue;
    deltas.push({
      mint,
      deltaBase: v.delta.toString(),
      decimals: v.decimals,
      direction: v.delta > 0n ? 'INFLOW' : 'OUTFLOW',
      isExternalFlow: false,
    });
  }
  const hasIn = deltas.some((d) => d.direction === 'INFLOW');
  const hasOut = deltas.some((d) => d.direction === 'OUTFLOW');
  return hasIn && hasOut ? deltas : null;
}

export class ProtocolAdapterRegistry {
  private adapters: ProtocolAdapter[];
  private disabledSlugs = new Set<string>();

  constructor(adapters: ProtocolAdapter[] = BUILTIN_ADAPTERS) {
    this.adapters = adapters;
  }

  disableAdapter(slug: string): void {
    this.disabledSlugs.add(slug);
  }

  enableAdapter(slug: string): void {
    this.disabledSlugs.delete(slug);
  }

  getCompatibilityMatrix(): ProtocolCompatibility[] {
    return [...this.adapters, UNKNOWN_PROTOCOL_ADAPTER].map((a) => a.compatibility);
  }

  decodeTransaction(
    tx: RawSolanaTransaction,
    walletAddress: string
  ): DecodedInstructionEvent[] {
    // Support transactions containing multiple distinct swap instructions without double-counting
    if (tx.succeeded && tx.instructions.length > 1) {
      const dexIndices: Array<{ ixIndex: number; progId: string; adapter: ProtocolAdapter }> = [];

      for (let ixIndex = 0; ixIndex < tx.instructions.length; ixIndex++) {
        const ix = tx.instructions[ixIndex]!;
        const progId = tx.accountKeys[ix.programIdIndex]?.pubkey;
        if (!progId) continue;

        const adapter = this.adapters.find(
          (a) => !this.disabledSlugs.has(a.compatibility.slug) && a.canDecode([progId])
        );
        if (!adapter) continue;
        if (
          adapter.compatibility.category !== 'DEX' &&
          adapter.compatibility.category !== 'DEX_AGGREGATOR' &&
          adapter.compatibility.category !== 'LAUNCHPAD_CURVE'
        ) {
          continue;
        }
        dexIndices.push({ ixIndex, progId, adapter });
      }

      if (dexIndices.length > 1) {
        const txNetDeltas = extractWalletBalanceDeltas(tx, walletAddress);
        const rawMatched = dexIndices.map(({ ixIndex, progId, adapter }) => {
          const ix = tx.instructions[ixIndex]!;
          const ixDeltas =
            parseInstructionDeltas((ix as { parsed?: Record<string, unknown> }).parsed) ??
            extractInnerInstructionDeltas(tx, ixIndex, walletAddress);
          return { ixIndex, progId, adapter, ixDeltas };
        });

        // Never assign whole-transaction net balance changes to multiple individual swaps
        const allHaveSpecificLegs = rawMatched.every((m) => m.ixDeltas !== null);
        if (!allHaveSpecificLegs) {
          const reason =
            'The transaction contains two swaps, but the available records do not identify the amounts for each swap.';
          return rawMatched.map(({ ixIndex, progId, adapter }) => ({
            eventIdentity: `${tx.signature}:${ixIndex}:-1`,
            succeeded: true,
            attributionStatus: 'UNATTRIBUTABLE_MULTI_SWAP',
            unsupportedReason: reason,
            protocolSlug: adapter.compatibility.slug,
            adapterVersion: adapter.compatibility.adapterVersion,
            actionType: `${adapter.compatibility.slug.split('-')[0]!.toUpperCase()}_SWAP`,
            summary: `Unattributable swap leg on ${adapter.compatibility.slug}`,
            programId: progId,
            ixIndex,
            innerIxIndex: -1,
            deltas: [],
            isSupportedForCounterfactual: false,
            metadata: { overallDeltas: txNetDeltas },
          }));
        }

        return rawMatched.map(({ ixIndex, progId, adapter, ixDeltas }) => ({
          eventIdentity: `${tx.signature}:${ixIndex}:-1`,
          succeeded: true,
          attributionStatus: 'ATTRIBUTED',
          protocolSlug: adapter.compatibility.slug,
          adapterVersion: adapter.compatibility.adapterVersion,
          actionType: `${adapter.compatibility.slug.split('-')[0]!.toUpperCase()}_SWAP`,
          summary: `Swapped via ${adapter.compatibility.slug} (Instruction #${ixIndex + 1})`,
          programId: progId,
          ixIndex,
          innerIxIndex: -1,
          deltas: ixDeltas!,
          isSupportedForCounterfactual:
            ixDeltas!.some((d) => d.direction === 'OUTFLOW') &&
            ixDeltas!.some((d) => d.direction === 'INFLOW'),
        }));
      }
    }

    const programIds = tx.instructions
      .map((ix) => tx.accountKeys[ix.programIdIndex]?.pubkey)
      .filter((p): p is string => Boolean(p));

    for (const adapter of this.adapters) {
      if (this.disabledSlugs.has(adapter.compatibility.slug)) continue;
      if (adapter.canDecode(programIds)) {
        return adapter.decodeTransaction(tx, walletAddress);
      }
    }

    return UNKNOWN_PROTOCOL_ADAPTER.decodeTransaction(tx, walletAddress);
  }
}
