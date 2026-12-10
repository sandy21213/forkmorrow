import type { RawSolanaTransaction } from '@forkmorrow/solana';
import type {
  DecodedAssetDelta,
  DecodedInstructionEvent,
  ProtocolAdapter,
  ProtocolCompatibility,
} from './types.js';

export const SOL_MINT = 'So11111111111111111111111111111111111111112';

/**
 * Computes net wallet-owned SOL and SPL/Token-2022 balance deltas from pre/post arrays.
 * Never fabricates deltas; uses exact BigInt subtraction on authoritative pre/post balances.
 */
export function extractWalletBalanceDeltas(
  tx: RawSolanaTransaction,
  walletAddress: string
): DecodedAssetDelta[] {
  if (!tx.succeeded) {
    return [];
  }
  const deltas: DecodedAssetDelta[] = [];

  // 1. Native SOL delta for walletAddress (excluding tx fee ONLY if wallet is the actual fee payer accountKeys[0])
  const walletKeyIndex = tx.accountKeys.findIndex((k) => k.pubkey === walletAddress);
  if (walletKeyIndex >= 0) {
    const pre = BigInt(tx.preBalances[walletKeyIndex] ?? '0');
    const post = BigInt(tx.postBalances[walletKeyIndex] ?? '0');
    const fee = walletKeyIndex === 0 ? BigInt(tx.feeLamports ?? '0') : 0n;
    const netLamports = post - pre + fee; // add back fee since fee is accounted separately for fee payer
    if (netLamports !== 0n) {
      deltas.push({
        mint: SOL_MINT,
        deltaBase: netLamports.toString(),
        decimals: 9,
        direction: netLamports > 0n ? 'INFLOW' : 'OUTFLOW',
        isExternalFlow: false,
      });
    }
  }

  // 2. SPL / Token-2022 deltas owned by walletAddress
  const preMap = new Map<string, { amount: bigint; decimals: number }>();
  const postMap = new Map<string, { amount: bigint; decimals: number }>();

  for (const b of tx.preTokenBalances) {
    if (b.owner !== walletAddress) continue;
    const prev = preMap.get(b.mint) ?? { amount: 0n, decimals: b.uiTokenAmount.decimals };
    preMap.set(b.mint, {
      amount: prev.amount + BigInt(b.uiTokenAmount.amount),
      decimals: b.uiTokenAmount.decimals,
    });
  }

  for (const b of tx.postTokenBalances) {
    if (b.owner !== walletAddress) continue;
    const prev = postMap.get(b.mint) ?? { amount: 0n, decimals: b.uiTokenAmount.decimals };
    postMap.set(b.mint, {
      amount: prev.amount + BigInt(b.uiTokenAmount.amount),
      decimals: b.uiTokenAmount.decimals,
    });
  }

  const allMints = new Set([...preMap.keys(), ...postMap.keys()]);
  for (const mint of allMints) {
    const pre = preMap.get(mint);
    const post = postMap.get(mint);
    const diff = (post?.amount ?? 0n) - (pre?.amount ?? 0n);
    if (diff !== 0n) {
      deltas.push({
        mint,
        deltaBase: diff.toString(),
        decimals: post?.decimals ?? pre?.decimals ?? 0,
        direction: diff > 0n ? 'INFLOW' : 'OUTFLOW',
        isExternalFlow: false,
      });
    }
  }

  return deltas;
}

function classifySwapOrTransfer(
  slug: string,
  actionPrefix: string,
  deltas: DecodedAssetDelta[],
  tx: RawSolanaTransaction,
  programId: string,
  isSupportedForCounterfactual: boolean,
  ixIndex = 0,
  innerIxIndex = -1
): DecodedInstructionEvent {
  const eventIdentity = `${tx.signature}:${ixIndex}:${innerIxIndex}`;
  if (!tx.succeeded) {
    return {
      eventIdentity,
      succeeded: false,
      protocolSlug: slug,
      adapterVersion: '1.0.0',
      actionType: 'FAILED_TRANSACTION',
      summary: `Failed ${slug} transaction (fee deducted once to fee payer, no token movement)`,
      programId,
      ixIndex,
      innerIxIndex,
      deltas: [],
      isSupportedForCounterfactual: false,
    };
  }

  const inflows = deltas.filter((d) => d.direction === 'INFLOW');
  const outflows = deltas.filter((d) => d.direction === 'OUTFLOW');

  if (inflows.length > 0 && outflows.length > 0) {
    return {
      eventIdentity,
      succeeded: true,
      protocolSlug: slug,
      adapterVersion: '1.0.0',
      actionType: `${actionPrefix}_SWAP`,
      summary: `Swapped ${outflows.length} asset(s) for ${inflows.length} asset(s) via ${slug}`,
      programId,
      ixIndex,
      innerIxIndex,
      deltas,
      isSupportedForCounterfactual,
    };
  }

  if (inflows.length > 0) {
    return {
      eventIdentity,
      succeeded: true,
      protocolSlug: slug,
      adapterVersion: '1.0.0',
      actionType: 'EXTERNAL_INFLOW',
      summary: `Received ${inflows.length} asset(s) (${slug})`,
      programId,
      ixIndex,
      innerIxIndex,
      deltas: deltas.map((d) => ({ ...d, isExternalFlow: true })),
      isSupportedForCounterfactual,
    };
  }

  if (outflows.length > 0) {
    return {
      eventIdentity,
      succeeded: true,
      protocolSlug: slug,
      adapterVersion: '1.0.0',
      actionType: 'EXTERNAL_OUTFLOW',
      summary: `Sent ${outflows.length} asset(s) (${slug})`,
      programId,
      ixIndex,
      innerIxIndex,
      deltas: deltas.map((d) => ({ ...d, isExternalFlow: true })),
      isSupportedForCounterfactual,
    };
  }

  return {
    eventIdentity,
    succeeded: true,
    protocolSlug: slug,
    adapterVersion: '1.0.0',
    actionType: `${actionPrefix}_INTERACTION`,
    summary: `Zero-net-balance interaction with ${slug}`,
    programId,
    ixIndex,
    innerIxIndex,
    deltas: [],
    isSupportedForCounterfactual: false,
  };
}

function makeAdapter(compatibility: ProtocolCompatibility, actionPrefix: string): ProtocolAdapter {
  return {
    compatibility,
    canDecode(programIds: string[]): boolean {
      return programIds.some((id) => compatibility.programIds.includes(id));
    },
    decodeTransaction(tx: RawSolanaTransaction, walletAddress: string): DecodedInstructionEvent[] {
      const deltas = extractWalletBalanceDeltas(tx, walletAddress);
      const matchedProgram =
        tx.accountKeys.find((k) => compatibility.programIds.includes(k.pubkey))?.pubkey ??
        compatibility.programIds[0] ??
        'unknown';
      return [
        classifySwapOrTransfer(
          compatibility.slug,
          actionPrefix,
          deltas,
          tx,
          matchedProgram,
          compatibility.counterfactualSupport === 'FULL' ||
            compatibility.counterfactualSupport === 'PARTIAL'
        ),
      ];
    },
  };
}

export const BUILTIN_ADAPTERS: ProtocolAdapter[] = [
  makeAdapter(
    {
      slug: 'jupiter-v6',
      name: 'Jupiter Aggregator v6',
      category: 'DEX_AGGREGATOR',
      programIds: ['JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'],
      adapterVersion: '1.0.0',
      decodeSupport: 'FULL',
      counterfactualSupport: 'FULL',
      historicalStateSupport: 'PARTIAL',
      notes: 'Routed swaps decoded from net wallet balance deltas.',
    },
    'JUPITER'
  ),
  makeAdapter(
    {
      slug: 'raydium-amm',
      name: 'Raydium AMM / CPMM / CLMM',
      category: 'DEX',
      programIds: [
        '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8',
        'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',
        'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK',
      ],
      adapterVersion: '1.0.0',
      decodeSupport: 'FULL',
      counterfactualSupport: 'FULL',
      historicalStateSupport: 'PARTIAL',
      notes: 'Supports AMM v4 constant-product & CLMM swaps/LP.',
    },
    'RAYDIUM'
  ),
  makeAdapter(
    {
      slug: 'orca-whirlpool',
      name: 'Orca Whirlpools',
      category: 'DEX',
      programIds: ['whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'],
      adapterVersion: '1.0.0',
      decodeSupport: 'FULL',
      counterfactualSupport: 'FULL',
      historicalStateSupport: 'PARTIAL',
      notes: 'Concentrated liquidity swaps & LP positions.',
    },
    'ORCA'
  ),
  makeAdapter(
    {
      slug: 'meteora-dlmm',
      name: 'Meteora DLMM & Dynamic Pools',
      category: 'DEX',
      programIds: [
        'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo',
        'Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB',
      ],
      adapterVersion: '1.0.0',
      decodeSupport: 'FULL',
      counterfactualSupport: 'FULL',
      historicalStateSupport: 'PARTIAL',
      notes: 'Dynamic liquidity market maker & pool swaps.',
    },
    'METEORA'
  ),
  makeAdapter(
    {
      slug: 'pump-fun',
      name: 'Pump.fun Bonding Curve',
      category: 'LAUNCHPAD_CURVE',
      programIds: ['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'],
      adapterVersion: '1.0.0',
      decodeSupport: 'FULL',
      counterfactualSupport: 'PARTIAL',
      historicalStateSupport: 'PARTIAL',
      notes: 'Bonding-curve buys/sells.',
    },
    'PUMPFUN'
  ),
  makeAdapter(
    {
      slug: 'kamino-lending',
      name: 'Kamino Lending (kLend)',
      category: 'LENDING',
      programIds: ['KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD'],
      adapterVersion: '1.0.0',
      decodeSupport: 'PARTIAL',
      counterfactualSupport: 'PARTIAL',
      historicalStateSupport: 'PARTIAL',
      notes: 'Lending deposits, borrows, and repayments.',
    },
    'KAMINO'
  ),
  makeAdapter(
    {
      slug: 'stake-program',
      name: 'Solana Native Stake Program',
      category: 'STAKING',
      programIds: ['Stake11111111111111111111111111111111111111'],
      adapterVersion: '1.0.0',
      decodeSupport: 'FULL',
      counterfactualSupport: 'PARTIAL',
      historicalStateSupport: 'PARTIAL',
      notes: 'Native SOL delegation, deactivation, and withdrawal.',
    },
    'STAKE'
  ),
  makeAdapter(
    {
      slug: 'token-2022',
      name: 'SPL Token-2022',
      category: 'CORE',
      programIds: ['TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'],
      adapterVersion: '1.0.0',
      decodeSupport: 'FULL',
      counterfactualSupport: 'FULL',
      historicalStateSupport: 'FULL',
      notes: 'Token-2022 transfers including transfer-fee extensions.',
    },
    'TOKEN2022'
  ),
  makeAdapter(
    {
      slug: 'spl-token',
      name: 'SPL Token & Associated Token',
      category: 'CORE',
      programIds: [
        'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
      ],
      adapterVersion: '1.0.0',
      decodeSupport: 'FULL',
      counterfactualSupport: 'FULL',
      historicalStateSupport: 'FULL',
      notes: 'Standard SPL transfers, ATA creation/closure, Wrapped SOL.',
    },
    'SPL'
  ),
  makeAdapter(
    {
      slug: 'system-program',
      name: 'Solana System Program',
      category: 'CORE',
      programIds: ['11111111111111111111111111111111'],
      adapterVersion: '1.0.0',
      decodeSupport: 'FULL',
      counterfactualSupport: 'FULL',
      historicalStateSupport: 'FULL',
      notes: 'Native SOL transfers and account creation.',
    },
    'SYSTEM'
  ),
];

export const UNKNOWN_PROTOCOL_ADAPTER: ProtocolAdapter = {
  compatibility: {
    slug: 'unknown-program',
    name: 'Unclassified Program (Observable Evidence Only)',
    category: 'UNKNOWN',
    programIds: [],
    adapterVersion: '1.0.0',
    decodeSupport: 'OBSERVABLE_ONLY',
    counterfactualSupport: 'UNSUPPORTED',
    historicalStateSupport: 'UNSUPPORTED',
    notes: 'Preserves raw wallet balance deltas without inventing protocol semantics.',
  },
  canDecode: () => true,
  decodeTransaction(tx: RawSolanaTransaction, walletAddress: string): DecodedInstructionEvent[] {
    const deltas = extractWalletBalanceDeltas(tx, walletAddress);
    return [
      classifySwapOrTransfer(
        'unknown-program',
        'UNKNOWN',
        deltas,
        tx,
        tx.accountKeys[0]?.pubkey ?? 'unknown',
        false
      ),
    ];
  },
};
