import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { prisma, JobStatus } from '@forkmorrow/database';
import { createSolanaProviders } from '@forkmorrow/solana';
import { ProtocolAdapterRegistry } from '@forkmorrow/protocol-adapters';
import { WalletReconstructionService } from '@forkmorrow/reconstruction';

for (const candidate of [
  resolve(process.cwd(), '../../.env.local'),
  resolve(process.cwd(), '../../.env'),
]) {
  if (existsSync(candidate)) dotenv.config({ path: candidate, override: false });
}

const solanaProviders = createSolanaProviders({
  heliusApiKey: process.env.HELIUS_API_KEY,
  solanaRpcUrl: process.env.SOLANA_RPC_URL,
  solanaArchivalRpcUrl: process.env.SOLANA_ARCHIVAL_RPC_URL,
  network: 'mainnet-beta',
});

const reconstructionService = new WalletReconstructionService(
  solanaProviders.archival,
  solanaProviders.fallbackArchival,
  new ProtocolAdapterRegistry()
);

function toJsonSafe<T>(data: T): object {
  return JSON.parse(
    JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))
  ) as object;
}

async function processNextJob(): Promise<boolean> {
  const job = await prisma.reconstructionJob.findFirst({
    where: { status: JobStatus.PENDING },
    orderBy: { createdAt: 'asc' },
    include: { wallet: true },
  });

  if (!job) return false;

  await prisma.reconstructionJob.update({
    where: { id: job.id },
    data: { status: JobStatus.RUNNING, startedAt: new Date(), stage: 'INGESTING_HISTORY', progressPct: 15 },
  });

  try {
    const output = await reconstructionService.reconstructWallet(job.wallet.address, {
      maxTransactions: 50,
    });

    await prisma.reconstructionJob.update({
      where: { id: job.id },
      data: { stage: 'PERSISTING_LEDGER', progressPct: 75, txProcessed: output.transactions.length },
    });

    for (const rec of output.transactions) {
      await prisma.historicalTransaction.upsert({
        where: { walletId_signature: { walletId: job.walletId, signature: rec.raw.signature } },
        update: {},
        create: {
          walletId: job.walletId,
          signature: rec.raw.signature,
          network: output.network,
          slot: BigInt(rec.raw.slot),
          txIndex: rec.raw.txIndex,
          blockTime: rec.raw.blockTime ? new Date(rec.raw.blockTime * 1000) : null,
          succeeded: rec.raw.succeeded,
          feeLamports: BigInt(rec.raw.feeLamports),
          version: String(rec.raw.version),
          classification: rec.decodedEvents[0]?.actionType ?? 'UNKNOWN',
          protocolSlug: rec.decodedEvents[0]?.protocolSlug ?? 'unknown-program',
          summary: rec.decodedEvents[0]?.summary ?? 'Transaction',
          rawJson: toJsonSafe(rec.raw),
          sourceProvider: rec.raw.sourceProvider,
        },
      });
    }

    await prisma.reconciliationResult.create({
      data: {
        walletId: job.walletId,
        slot: BigInt(output.reconciliation.slot),
        status: output.reconciliation.status,
        matchedMints: output.reconciliation.matchedMints,
        discrepancyCount: output.reconciliation.discrepancies.length,
        discrepanciesJson: toJsonSafe(output.reconciliation.discrepancies),
      },
    });

    await prisma.reconstructionJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.COMPLETED,
        stage: 'COMPLETED',
        progressPct: 100,
        completedAt: new Date(),
      },
    });
  } catch (err) {
    await prisma.reconstructionJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.FAILED,
        stage: 'FAILED',
        errorMessage: err instanceof Error ? err.message : String(err),
        completedAt: new Date(),
      },
    });
  }

  return true;
}

async function main() {
  console.log('[forkmorrow-worker] Durable reconstruction worker started.');
  const once = process.argv.includes('--once');
  if (once) {
    await processNextJob();
    await prisma.$disconnect();
    return;
  }

  // Poll loop
  setInterval(() => {
    processNextJob().catch((err) => console.error('[forkmorrow-worker] Job error:', err));
  }, 4000);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
