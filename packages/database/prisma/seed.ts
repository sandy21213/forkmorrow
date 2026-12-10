import { PrismaClient, EvidenceLevel, ContinuationPolicy } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // 1. Seed Subscription Plans
  await prisma.plan.upsert({
    where: { code: 'explorer_free' },
    update: {},
    create: {
      code: 'explorer_free',
      name: 'Explorer (Free)',
      priceMonthlyUsd: '0.00',
      priceAnnualUsd: '0.00',
      maxVerifiedWallets: 1,
      maxDailySimulations: 10,
      maxGhostWallets: 1,
      maxCapsules: 3,
      priorityQueue: false,
      exportEnabled: false,
    },
  });

  await prisma.plan.upsert({
    where: { code: 'multiverse_pro_monthly' },
    update: {},
    create: {
      code: 'multiverse_pro_monthly',
      name: 'Multiverse Pro (Monthly)',
      priceMonthlyUsd: '9.99',
      priceAnnualUsd: '79.00',
      maxVerifiedWallets: 10,
      maxDailySimulations: 250,
      maxGhostWallets: 10,
      maxCapsules: 50,
      priorityQueue: true,
      exportEnabled: true,
    },
  });

  await prisma.plan.upsert({
    where: { code: 'multiverse_pro_annual' },
    update: {},
    create: {
      code: 'multiverse_pro_annual',
      name: 'Multiverse Pro (Annual)',
      priceMonthlyUsd: '6.58',
      priceAnnualUsd: '79.00',
      maxVerifiedWallets: 10,
      maxDailySimulations: 500,
      maxGhostWallets: 20,
      maxCapsules: 100,
      priorityQueue: true,
      exportEnabled: true,
    },
  });

  // 2. Seed Protocol Registry & Adapter Status
  const protocols = [
    {
      slug: 'system-program',
      name: 'Solana System Program',
      category: 'CORE',
      programIds: ['11111111111111111111111111111111'],
      decodeSupport: 'FULL',
      simulationSupport: 'EXACT_AND_MODEL',
      historicalStateSupport: 'PROVIDER_DEPENDENT',
    },
    {
      slug: 'spl-token',
      name: 'SPL Token & Associated Token',
      category: 'CORE',
      programIds: [
        'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
      ],
      decodeSupport: 'FULL',
      simulationSupport: 'EXACT_AND_MODEL',
      historicalStateSupport: 'PROVIDER_DEPENDENT',
    },
    {
      slug: 'token-2022',
      name: 'SPL Token-2022 (Token Extensions)',
      category: 'CORE',
      programIds: ['TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'],
      decodeSupport: 'FULL',
      simulationSupport: 'MODEL_WITH_TRANSFER_FEES',
      historicalStateSupport: 'PROVIDER_DEPENDENT',
    },
    {
      slug: 'stake-program',
      name: 'Solana Native Stake Program',
      category: 'STAKING',
      programIds: ['Stake11111111111111111111111111111111111111'],
      decodeSupport: 'FULL',
      simulationSupport: 'EPOCH_MODEL',
      historicalStateSupport: 'PROVIDER_DEPENDENT',
    },
    {
      slug: 'jupiter-v6',
      name: 'Jupiter Aggregator v6',
      category: 'DEX_AGGREGATOR',
      programIds: ['JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'],
      decodeSupport: 'ROUTED_SWAP',
      simulationSupport: 'MARKET_AND_POOL_MODEL',
      historicalStateSupport: 'PARTIAL',
    },
    {
      slug: 'raydium-amm',
      name: 'Raydium AMM / CPMM / CLMM',
      category: 'DEX',
      programIds: [
        '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8',
        'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',
        'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK',
      ],
      decodeSupport: 'SWAP_AND_LP',
      simulationSupport: 'CONSTANT_PRODUCT_AND_CLMM_MODEL',
      historicalStateSupport: 'PROVIDER_DEPENDENT',
    },
    {
      slug: 'orca-whirlpool',
      name: 'Orca Whirlpools',
      category: 'DEX',
      programIds: ['whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'],
      decodeSupport: 'SWAP_AND_LP',
      simulationSupport: 'CLMM_MODEL',
      historicalStateSupport: 'PROVIDER_DEPENDENT',
    },
    {
      slug: 'meteora-dlmm',
      name: 'Meteora DLMM & Dynamic Pools',
      category: 'DEX',
      programIds: [
        'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo',
        'Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB',
      ],
      decodeSupport: 'SWAP_AND_LP',
      simulationSupport: 'BIN_MODEL',
      historicalStateSupport: 'PROVIDER_DEPENDENT',
    },
    {
      slug: 'pump-fun',
      name: 'Pump.fun Bonding Curve',
      category: 'LAUNCHPAD_CURVE',
      programIds: ['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'],
      decodeSupport: 'CURVE_SWAP',
      simulationSupport: 'BONDING_CURVE_MODEL',
      historicalStateSupport: 'PARTIAL',
    },
    {
      slug: 'kamino-lending',
      name: 'Kamino Lending (kLend)',
      category: 'LENDING',
      programIds: ['KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD'],
      decodeSupport: 'DEPOSIT_BORROW_REPAY',
      simulationSupport: 'INTEREST_RATE_MODEL',
      historicalStateSupport: 'PARTIAL',
    },
  ];

  for (const p of protocols) {
    const protocol = await prisma.protocol.upsert({
      where: { slug: p.slug },
      update: { name: p.name, category: p.category, programIds: p.programIds },
      create: {
        slug: p.slug,
        name: p.name,
        category: p.category,
        programIds: p.programIds,
      },
    });
    await prisma.protocolAdapterStatus.upsert({
      where: { protocolId: protocol.id },
      update: {
        decodeSupport: p.decodeSupport,
        simulationSupport: p.simulationSupport,
        historicalStateSupport: p.historicalStateSupport,
      },
      create: {
        protocolId: protocol.id,
        adapterVersion: '1.0.0',
        enabled: true,
        decodeSupport: p.decodeSupport,
        simulationSupport: p.simulationSupport,
        historicalStateSupport: p.historicalStateSupport,
      },
    });
  }

  // 3. Seed Curated Blind Replay Scenarios (No look-ahead bias)
  const scenarios = [
    {
      slug: 'daily-bonk-liquidity-2024',
      title: 'Long-Tail Rotation: BONK Liquidity & Fee Reality',
      category: 'DAILY_REPLAY',
      difficulty: 'INTERMEDIATE',
      isDaily: true,
      decisionTime: new Date('2024-03-04T14:00:00Z'),
      revealTime: new Date('2024-03-11T14:00:00Z'),
      cutoffContextJson: {
        network: 'solana',
        walletBalanceSol: '18.40',
        walletBalanceUsdc: '1250.00',
        targetMint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
        targetSymbol: 'BONK',
        spotPriceUsdAtCutoff: '0.0000312',
        poolLiquidityUsdAtCutoff: '14200000',
        estimatedSlippageBps: 18,
        priorityFeeSol: '0.00025',
        recent7dVolatilityPct: 42.5,
      },
      hiddenOutcomeJson: {
        price7dLaterUsd: '0.0000294',
        maxDrawdown7dPct: -19.8,
        maxUpside7dPct: 14.2,
        benchmarkHoldSolUsd: '148.20',
        keyLesson:
          'High 7-day volatility meant a 100% concentration swap faced a ~20% mid-week drawdown before stabilizing; partial sizing preserved optionality.',
      },
      availableActions: [
        { id: 'SWAP_100', label: 'Swap 100% USDC into BONK', riskNote: 'Full concentration' },
        { id: 'SWAP_25', label: 'Swap 25% USDC into BONK, keep 75% USDC', riskNote: 'Staged exposure' },
        { id: 'HOLD_USDC', label: 'Hold USDC & observe liquidity depth', riskNote: 'Zero price risk' },
      ],
      explanationMd:
        'At the decision cutoff (2024-03-04), BONK had already experienced 42.5% 7-day realized volatility. Sizing 25% reduced peak drawdown impact while retaining upside participation.',
    },
    {
      slug: 'jup-airdrop-claim-hold-vs-lp',
      title: 'JUP Launch Week: Hold, Swap to SOL, or Provide Concentrated Liquidity',
      category: 'HISTORICAL_MYSTERY',
      difficulty: 'ADVANCED',
      isDaily: false,
      decisionTime: new Date('2024-02-01T16:00:00Z'),
      revealTime: new Date('2024-02-15T16:00:00Z'),
      cutoffContextJson: {
        network: 'solana',
        walletBalanceSol: '5.20',
        walletBalanceJup: '1500.00',
        targetMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
        targetSymbol: 'JUP',
        spotPriceUsdAtCutoff: '0.62',
        solPriceUsdAtCutoff: '98.50',
        poolFeeTierBps: 20,
        estimatedImpermanentLossRisk: 'HIGH',
      },
      hiddenOutcomeJson: {
        price14dLaterUsd: '0.51',
        solPrice14dLaterUsd: '112.40',
        lpFeesEarnedUsd: '28.40',
        impermanentLossPct: -4.1,
        keyLesson:
          'Concentrated LP fees did not fully offset divergence loss when JUP declined against a rising SOL.',
      },
      availableActions: [
        { id: 'HOLD_JUP', label: 'Hold 1,500 JUP', riskNote: 'Single-asset exposure' },
        { id: 'SWAP_50_SOL', label: 'Swap 50% JUP to SOL', riskNote: 'Cross-asset diversification' },
        { id: 'PROVIDE_CLMM_LP', label: 'Provide JUP/SOL CLMM Liquidity', riskNote: 'Fee yield vs IL' },
      ],
      explanationMd:
        'When two assets diverge sharply right after a token launch, narrow CLMM ranges amplify impermanent loss relative to holding or splitting into the base asset (SOL).',
    },
  ];

  for (const s of scenarios) {
    await prisma.replayScenario.upsert({
      where: { slug: s.slug },
      update: {
        title: s.title,
        cutoffContextJson: s.cutoffContextJson,
        hiddenOutcomeJson: s.hiddenOutcomeJson,
        availableActions: s.availableActions,
        explanationMd: s.explanationMd,
      },
      create: s,
    });
  }

  // 4. Seed Curated Demo Wallet (Solana Mainnet public example with causal dependency chain)
  const demoAddress = 'DemoForK11111111111111111111111111111111111';
  const demoWallet = await prisma.wallet.upsert({
    where: {
      address_network: {
        address: demoAddress,
        network: 'mainnet-beta',
      },
    },
    update: { isDemo: true, label: 'Forkmorrow Curated Mainnet Reference' },
    create: {
      address: demoAddress,
      network: 'mainnet-beta',
      label: 'Forkmorrow Curated Mainnet Reference',
      isDemo: true,
      firstSeenSlot: BigInt(251000000),
      lastSyncedSlot: BigInt(254500000),
      completenessPct: '100.00',
    },
  });

  const existingUniverse = await prisma.universe.findFirst({
    where: { walletId: demoWallet.id, shareSlug: 'demo-sol-bonk-fork' },
  });

  if (!existingUniverse) {
    const universe = await prisma.universe.create({
      data: {
        walletId: demoWallet.id,
        name: 'SOL → BONK → USDC Causal Dependency Demo',
        description:
          'Demonstrates how skipping or resizing an initial BONK swap propagates through a later BONK → USDC exit.',
        isPublic: true,
        shareSlug: 'demo-sol-bonk-fork',
      },
    });

    const baselineBranch = await prisma.universeBranch.create({
      data: {
        universeId: universe.id,
        name: 'Reality (Verified Baseline)',
        continuationPolicy: ContinuationPolicy.STRICT_REPLAY,
        evidenceLevel: EvidenceLevel.VERIFIED_HISTORICAL_STATE,
        isBaseline: true,
      },
    });

    await prisma.timelineEvent.createMany({
      data: [
        {
          branchId: baselineBranch.id,
          sequenceIndex: 0,
          slot: BigInt(251100420),
          blockTime: new Date('2024-03-01T10:15:00Z'),
          originalSignature: '5xDemoDepositSig11111111111111111111111111111111',
          actionType: 'EXTERNAL_INFLOW_SOL',
          status: 'EXECUTED',
          evidenceLevel: EvidenceLevel.VERIFIED_HISTORICAL_STATE,
          inputAssetsJson: {},
          outputAssetsJson: { So11111111111111111111111111111111111111112: '15000000000' },
          feeLamports: BigInt(5000),
          valuationUsd: '1950.00',
          notes: 'External deposit of 15 SOL (excluded from investment PnL)',
        },
        {
          branchId: baselineBranch.id,
          sequenceIndex: 1,
          slot: BigInt(251245100),
          blockTime: new Date('2024-03-02T14:22:00Z'),
          originalSignature: '4kDemoSwapSolToBonk222222222222222222222222222',
          actionType: 'JUPITER_SWAP',
          status: 'EXECUTED',
          evidenceLevel: EvidenceLevel.VERIFIED_HISTORICAL_STATE,
          inputAssetsJson: { So11111111111111111111111111111111111111112: '10000000000' },
          outputAssetsJson: { DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: '5200000000000' },
          feeLamports: BigInt(25000),
          valuationUsd: '1320.00',
          notes: 'Swapped 10 SOL for 52,000,000 BONK via Jupiter v6',
        },
        {
          branchId: baselineBranch.id,
          sequenceIndex: 2,
          slot: BigInt(252100900),
          blockTime: new Date('2024-03-06T19:05:00Z'),
          originalSignature: '3mDemoSwapBonkToUsdc33333333333333333333333333',
          actionType: 'RAYDIUM_SWAP',
          status: 'EXECUTED',
          evidenceLevel: EvidenceLevel.VERIFIED_HISTORICAL_STATE,
          inputAssetsJson: { DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: '5200000000000' },
          outputAssetsJson: { EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: '1612000000' },
          feeLamports: BigInt(15000),
          valuationUsd: '1612.00',
          notes: 'Sold 52,000,000 BONK for 1,612 USDC on Raydium',
        },
      ],
    });
  }

  console.log('Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
