import { generateKeyPairSync, sign as ed25519Sign } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../../../packages/database/dist/index.js';
import { app } from '../../../apps/api/dist/index.js';
import {
  aggregateMultiWalletActivity,
  buildMultiWalletOverview,
  buildTwoWalletComparison,
  deduplicateWallets,
  evaluateSnapshotCompatibility,
  type RecordedWalletBalanceSnapshot,
  type WalletTxParticipation,
  type WorkspaceWalletSummary,
} from '../../../apps/api/dist/multi-wallet.js';
import { deriveWalletRoles } from '@forkmorrow/auth';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function toBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let j = 0; j < digits.length; j++) {
      const val = digits[j]! * 256 + carry;
      digits[j] = val % 58;
      carry = Math.floor(val / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = '';
  for (const byte of bytes) {
    if (byte !== 0) break;
    out += BASE58_ALPHABET[0]!;
  }
  for (let i = digits.length - 1; i >= 0; i--) {
    out += BASE58_ALPHABET[digits[i]!]!;
  }
  return out;
}

function makeSolanaKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const rawPub = new Uint8Array(spki.subarray(spki.length - 32));
  return {
    address: toBase58(rawPub),
    signMessage: (msg: string) => toBase58(new Uint8Array(ed25519Sign(null, Buffer.from(msg), privateKey))),
  };
}

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

const createdAddresses: string[] = [];

afterAll(async () => {
  if (createdAddresses.length > 0) {
    await prisma.walletChallenge.deleteMany({ where: { address: { in: createdAddresses } } });
    await prisma.user.deleteMany({ where: { primaryWallet: { in: createdAddresses } } });
    await prisma.wallet.deleteMany({ where: { address: { in: createdAddresses } } });
  }
});

describe('Multi-wallet workspace & aggregation', () => {
  it('deduplicateWallets keeps LINKED over WATCHED for the same (network, address)', () => {
    const addr = 'Wallet1111111111111111111111111111111111111';
    const deduped = deduplicateWallets([
      { address: addr, network: 'mainnet-beta', relationship: 'WATCHED' as const, nickname: 'Watched' },
      { address: addr, network: 'mainnet-beta', relationship: 'LINKED' as const, nickname: 'Main' },
    ]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]?.relationship).toBe('LINKED');
    expect(deduped[0]?.nickname).toBe('Main');
  });

  it('aggregateMultiWalletActivity deduplicates by signature, detects internal transfers, and preserves fee', () => {
    const participations: WalletTxParticipation[] = [
      {
        walletAddress: 'Main111111111111111111111111111111111111111',
        walletLabel: 'Main',
        signature: 'sigInternal111',
        slot: 250000,
        blockTime: '2026-03-14T10:00:00.000Z',
        succeeded: true,
        feeLamports: '5000',
        classification: 'TRANSFER',
        mint: SOL_MINT,
        amountBase: '2000000000',
        decimals: 9,
        direction: 'OUTFLOW',
      },
      {
        walletAddress: 'Vault11111111111111111111111111111111111111',
        walletLabel: 'Vault',
        signature: 'sigInternal111',
        slot: 250000,
        blockTime: '2026-03-14T10:00:00.000Z',
        succeeded: true,
        feeLamports: '5000',
        classification: 'TRANSFER',
        mint: SOL_MINT,
        amountBase: '2000000000',
        decimals: 9,
        direction: 'INFLOW',
      },
    ];

    const activity = aggregateMultiWalletActivity(participations);
    expect(activity).toHaveLength(1);
    expect(activity[0]?.isInternalTransfer).toBe(true);
    expect(activity[0]?.headline).toBe('Main → Vault · 2 SOL · internal transfer');
    expect(activity[0]?.feeLamports).toBe('5000');
    expect(activity[0]?.participatingWallets).toHaveLength(2);
  });

  it('buildMultiWalletOverview sums recorded holdings only and flags partial coverage & missing prices', () => {
    const wallets: WorkspaceWalletSummary[] = [
      {
        walletId: 'w1',
        address: 'Main111111111111111111111111111111111111111',
        network: 'mainnet-beta',
        nickname: 'Main',
        relationship: 'LINKED',
        verifiedAt: null,
        lastSyncedSlot: '100',
        lastActivityAt: null,
        completenessPct: 100,
        savedTimelinesCount: 1,
      },
      {
        walletId: 'w2',
        address: 'Vault11111111111111111111111111111111111111',
        network: 'mainnet-beta',
        nickname: 'Vault',
        relationship: 'WATCHED',
        verifiedAt: null,
        lastSyncedSlot: null,
        lastActivityAt: null,
        completenessPct: 60,
        savedTimelinesCount: 0,
      },
    ];
    const snapshots: RecordedWalletBalanceSnapshot[] = [
      {
        walletAddress: wallets[0]!.address,
        completenessPct: 100,
        snapshotTimestamp: '2026-03-14T10:00:00.000Z',
        balancesByMint: {
          [SOL_MINT]: { amountBase: '5000000000', decimals: 9 },
        },
      },
      {
        walletAddress: wallets[1]!.address,
        completenessPct: 60,
        snapshotTimestamp: '2026-03-14T10:00:00.000Z',
        balancesByMint: {
          [SOL_MINT]: { amountBase: '3000000000', decimals: 9 },
          [BONK_MINT]: { amountBase: '2600000000000', decimals: 5 },
        },
      },
    ];

    const result = buildMultiWalletOverview(wallets, snapshots, {
      pricesUsdByMint: { [SOL_MINT]: { priceUsd: '150', pricedAt: '2026-03-14T10:05:00.000Z' } },
      valuationTimestamp: '2026-03-14T10:05:00.000Z',
    });
    expect(result.hasPartialCoverage).toBe(true);
    expect(result.combinedTotalStatus).toBe('UNAVAILABLE');
    expect(result.missingValuationMints).toEqual([]);
    expect(result.perWalletSnapshots).toHaveLength(2);
    expect(result.note).toContain('Hypothetical counterfactual branches are never added');
  });

  it('never sums mismatched snapshots (Main 10 SOL before transfer + Vault 2 SOL after transfer !== 12 SOL) and combines only at a common cutoff', () => {
    const wallets: WorkspaceWalletSummary[] = [
      {
        walletId: 'w1',
        address: 'Main111111111111111111111111111111111111111',
        network: 'mainnet-beta',
        nickname: 'Main',
        relationship: 'LINKED',
        verifiedAt: null,
        lastSyncedSlot: '300001',
        lastActivityAt: null,
        completenessPct: 100,
        savedTimelinesCount: 0,
      },
      {
        walletId: 'w2',
        address: 'Vault11111111111111111111111111111111111111',
        network: 'mainnet-beta',
        nickname: 'Vault',
        relationship: 'LINKED',
        verifiedAt: null,
        lastSyncedSlot: '300001',
        lastActivityAt: null,
        completenessPct: 100,
        savedTimelinesCount: 0,
      },
    ];

    // Mismatched cutoffs: Main before transfer (slot 300000, 10 SOL), Vault after transfer (slot 300001, 2 SOL)
    const mismatched = buildMultiWalletOverview(wallets, [
      {
        walletAddress: wallets[0]!.address,
        network: 'mainnet-beta',
        completenessPct: 100,
        snapshotSlot: 300000,
        snapshotTimestamp: '2026-03-14T10:00:00.000Z',
        snapshotSource: 'LEDGER_CHECKPOINT',
        isCompleteWalletSnapshot: true,
        balancesByMint: { [SOL_MINT]: { amountBase: '10000000000', decimals: 9, decimalsVerified: true } },
      },
      {
        walletAddress: wallets[1]!.address,
        network: 'mainnet-beta',
        completenessPct: 100,
        snapshotSlot: 300001,
        snapshotTimestamp: '2026-03-14T10:01:00.000Z',
        snapshotSource: 'LEDGER_CHECKPOINT',
        isCompleteWalletSnapshot: true,
        balancesByMint: { [SOL_MINT]: { amountBase: '2000000000', decimals: 9, decimalsVerified: true } },
      },
    ]);
    expect(mismatched.combinedTotalStatus).toBe('UNAVAILABLE');
    expect(mismatched.combinedRecordedBalances).toHaveLength(0);
    expect(mismatched.combinedTotalReason).toContain('different historical slots');
    expect(mismatched.perWalletSnapshots[0]?.balances[0]?.formatted).toBe('10 SOL');
    expect(mismatched.perWalletSnapshots[1]?.balances[0]?.formatted).toBe('2 SOL');

    // Reconciled at common cutoff slot 300001 accounting for 5000 lamport fee
    const reconciled = buildMultiWalletOverview(
      wallets,
      [
        {
          walletAddress: wallets[0]!.address,
          network: 'mainnet-beta',
          completenessPct: 100,
          snapshotSlot: 300001,
          snapshotTimestamp: '2026-03-14T10:01:00.000Z',
          snapshotSource: 'LEDGER_CHECKPOINT',
          isCompleteWalletSnapshot: true,
          balancesByMint: { [SOL_MINT]: { amountBase: '7999995000', decimals: 9, decimalsVerified: true } },
        },
        {
          walletAddress: wallets[1]!.address,
          network: 'mainnet-beta',
          completenessPct: 100,
          snapshotSlot: 300001,
          snapshotTimestamp: '2026-03-14T10:01:00.000Z',
          snapshotSource: 'LEDGER_CHECKPOINT',
          isCompleteWalletSnapshot: true,
          balancesByMint: { [SOL_MINT]: { amountBase: '2000000000', decimals: 9, decimalsVerified: true } },
        },
      ],
      {
        pricesUsdByMint: { [SOL_MINT]: { priceUsd: '150', pricedAt: '2026-03-14T10:05:00.000Z' } },
        valuationTimestamp: '2026-03-14T10:05:00.000Z',
      },
    );
    expect(reconciled.combinedTotalStatus).toBe('AVAILABLE');
    expect(reconciled.commonCutoffSlot).toBe(300001);
    expect(reconciled.combinedRecordedBalances[0]?.amountBase).toBe('9999995000');
    expect(reconciled.combinedRecordedBalances[0]?.priceTimestamp).toBe('2026-03-14T10:05:00.000Z');

    // Transaction-scoped post-balances alone are NOT complete wallet snapshots
    const txScoped = buildMultiWalletOverview(wallets, [
      {
        walletAddress: wallets[0]!.address,
        network: 'mainnet-beta',
        completenessPct: 100,
        snapshotSlot: 300001,
        snapshotTimestamp: '2026-03-14T10:01:00.000Z',
        snapshotSource: 'TX_POST_BALANCE_SCOPED',
        isCompleteWalletSnapshot: false,
        balancesByMint: { [SOL_MINT]: { amountBase: '7999995000', decimals: 9, decimalsVerified: true } },
      },
      {
        walletAddress: wallets[1]!.address,
        network: 'mainnet-beta',
        completenessPct: 100,
        snapshotSlot: 300001,
        snapshotTimestamp: '2026-03-14T10:01:00.000Z',
        snapshotSource: 'LEDGER_CHECKPOINT',
        isCompleteWalletSnapshot: true,
        balancesByMint: { [SOL_MINT]: { amountBase: '2000000000', decimals: 9, decimalsVerified: true } },
      },
    ]);
    expect(txScoped.combinedTotalStatus).toBe('UNAVAILABLE');
    expect(txScoped.hasPartialCoverage).toBe(true);
  });

  it('handles multi-leg signatures, swaps with equal amounts (not internal transfers), unknown decimals, and two-wallet comparison', () => {
    const unknownMint = 'Unkn0wnMint111111111111111111111111111111111';
    const items = aggregateMultiWalletActivity([
      {
        network: 'mainnet-beta',
        walletAddress: 'Main111',
        walletLabel: 'Main',
        signature: 'sigSwapEqual',
        slot: 100,
        blockTime: '2026-03-14T10:00:00.000Z',
        succeeded: true,
        feeLamports: '5000',
        classification: 'JUPITER_SWAP',
        mint: SOL_MINT,
        amountBase: '1000000000',
        decimals: 9,
        direction: 'OUTFLOW',
      },
      {
        network: 'mainnet-beta',
        walletAddress: 'Vault111',
        walletLabel: 'Vault',
        signature: 'sigSwapEqual',
        slot: 100,
        blockTime: '2026-03-14T10:00:00.000Z',
        succeeded: true,
        feeLamports: '5000',
        classification: 'JUPITER_SWAP',
        mint: SOL_MINT,
        amountBase: '1000000000',
        decimals: 9,
        direction: 'INFLOW',
      },
      {
        network: 'mainnet-beta',
        walletAddress: 'Main111',
        walletLabel: 'Main',
        signature: 'sigMultiLeg',
        slot: 99,
        blockTime: '2026-03-14T09:59:00.000Z',
        succeeded: true,
        feeLamports: '10000',
        classification: 'MULTI_TRANSFER',
        mint: unknownMint,
        amountBase: '5000',
        decimals: null,
        decimalsVerified: false,
        direction: 'OUTFLOW',
        legs: [
          {
            actionType: 'SPL_TRANSFER',
            mint: unknownMint,
            amountBase: '5000',
            decimals: null,
            decimalsVerified: false,
            direction: 'OUTFLOW',
          },
          {
            actionType: 'SOL_TRANSFER',
            mint: SOL_MINT,
            amountBase: '1000000000',
            decimals: 9,
            decimalsVerified: true,
            direction: 'OUTFLOW',
          },
        ],
      },
    ]);

    const swapItem = items.find((i) => i.signature === 'sigSwapEqual');
    expect(swapItem?.isInternalTransfer).toBe(false);

    const multiItem = items.find((i) => i.signature === 'sigMultiLeg');
    expect(multiItem?.transfers).toHaveLength(2);
    expect(multiItem?.transfers[0]?.formatted).toContain('Quantity unavailable');
    expect(multiItem?.feeLamports).toBe('10000');

    const wallets: WorkspaceWalletSummary[] = [
      {
        walletId: 'w1',
        address: 'Main111',
        network: 'mainnet-beta',
        nickname: 'Main',
        relationship: 'LINKED',
        verifiedAt: null,
        lastSyncedSlot: '100',
        lastActivityAt: null,
        completenessPct: 100,
        savedTimelinesCount: 0,
      },
      {
        walletId: 'w2',
        address: 'Vault111',
        network: 'mainnet-beta',
        nickname: 'Vault',
        relationship: 'WATCHED',
        verifiedAt: null,
        lastSyncedSlot: '100',
        lastActivityAt: null,
        completenessPct: 100,
        savedTimelinesCount: 0,
      },
    ];
    const cmp = buildTwoWalletComparison(
      wallets[0]!,
      wallets[1]!,
      {
        walletAddress: 'Main111',
        network: 'mainnet-beta',
        completenessPct: 100,
        snapshotSlot: 100,
        snapshotTimestamp: '2026-03-14T10:00:00.000Z',
        snapshotSource: 'LEDGER_CHECKPOINT',
        isCompleteWalletSnapshot: true,
        balancesByMint: {},
      },
      {
        walletAddress: 'Vault111',
        network: 'mainnet-beta',
        completenessPct: 100,
        snapshotSlot: 101,
        snapshotTimestamp: '2026-03-14T10:01:00.000Z',
        snapshotSource: 'LEDGER_CHECKPOINT',
        isCompleteWalletSnapshot: true,
        balancesByMint: {},
      },
      items,
      { truncatedHistory: true, valuationTimestamp: '2026-03-14T10:05:00.000Z' },
    );
    expect(cmp.cutoffStatus).toBe('MISMATCHED');
    expect(cmp.truncatedHistory).toBe(true);
    expect(cmp.dateRangeStart).toBe('2026-03-14T09:59:00.000Z');
    expect(cmp.dateRangeEnd).toBe('2026-03-14T10:00:00.000Z');
  });

  it('deriveWalletRoles separates signed-in account (Main), active signer (Vault), and watched address, and preserves account session on Vault disconnect', () => {
    const main = 'Main111111111111111111111111111111111111111';
    const vault = 'Vault11111111111111111111111111111111111111';
    const watched = 'Watch11111111111111111111111111111111111111';

    const rolesWithVaultSigner = deriveWalletRoles({
      authenticated: true,
      accountPrimaryAddress: main,
      linkedAddresses: [main],
      connected: true,
      connectedSignerAddress: vault,
      explicitViewedAddress: watched,
      workspaceAddresses: [main, watched],
    });

    expect(rolesWithVaultSigner.accountPrimaryAddress).toBe(main);
    expect(rolesWithVaultSigner.activeSignerAddress).toBe(vault);
    expect(rolesWithVaultSigner.viewedAddress).toBe(watched);
    expect(rolesWithVaultSigner.signerState).toBe('CONNECTED');
    expect(rolesWithVaultSigner.viewedState).toBe('WATCHING');
    expect(rolesWithVaultSigner.isSecondarySignerConnected).toBe(true);
    expect(rolesWithVaultSigner.linkingTargetAddress).toBe(vault);

    // Disconnecting Vault clears activeSignerAddress while preserving Main account session
    const afterDisconnect = deriveWalletRoles({
      authenticated: true,
      accountPrimaryAddress: main,
      linkedAddresses: [main],
      connected: false,
      connectedSignerAddress: null,
      explicitViewedAddress: watched,
      workspaceAddresses: [main, watched],
    });
    expect(afterDisconnect.accountPrimaryAddress).toBe(main);
    expect(afterDisconnect.activeSignerAddress).toBeNull();
    expect(afterDisconnect.signerState).toBe('DISCONNECTED');
    expect(afterDisconnect.viewedAddress).toBe(watched);
  });

  it('enforces linking vs sign-in separation, 409 conflict on owned wallet, watch-only isolation, and safe unlinking', async () => {
    const userAKp = makeSolanaKeypair();
    const userBKp = makeSolanaKeypair();
    const secondWalletKp = makeSolanaKeypair();
    const watchKp = makeSolanaKeypair();
    createdAddresses.push(userAKp.address, userBKp.address, secondWalletKp.address, watchKp.address);

    // Sign in User A
    const chA = await app.fetch(
      new Request('http://localhost/api/v1/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: userAKp.address }),
      }),
    );
    expect(chA.status).toBe(200);
    const chAData = (await chA.json()) as { nonce: string; message: string };

    const verA = await app.fetch(
      new Request('http://localhost/api/v1/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address: userAKp.address,
          nonce: chAData.nonce,
          signature: userAKp.signMessage(chAData.message),
        }),
      }),
    );
    expect(verA.status).toBe(200);
    const cookieA = verA.headers.get('set-cookie')?.split(';')[0] ?? '';
    expect(cookieA).toContain('forkmorrow_session=');

    // Create a linking challenge for secondWalletKp bound to User A
    const linkCh = await app.fetch(
      new Request('http://localhost/api/v1/wallets/link/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ address: secondWalletKp.address }),
      }),
    );
    expect(linkCh.status).toBe(200);
    const linkChData = (await linkCh.json()) as { nonce: string; message: string };

    // A LINK_WALLET challenge MUST be rejected if submitted to /api/v1/auth/verify
    const misusedVerify = await app.fetch(
      new Request('http://localhost/api/v1/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address: secondWalletKp.address,
          nonce: linkChData.nonce,
          signature: secondWalletKp.signMessage(linkChData.message),
        }),
      }),
    );
    expect(misusedVerify.status).toBe(401);

    // Now verify the link legitimately as User A
    const linkVer = await app.fetch(
      new Request('http://localhost/api/v1/wallets/link/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({
          address: secondWalletKp.address,
          nonce: linkChData.nonce,
          signature: secondWalletKp.signMessage(linkChData.message),
          nickname: 'Trading',
        }),
      }),
    );
    expect(linkVer.status).toBe(201);

    // Session stays User A's primaryWallet and lists Trading as linked
    const sessA = await app.fetch(
      new Request('http://localhost/api/v1/auth/session', {
        headers: { Cookie: cookieA },
      }),
    );
    const sessAData = (await sessA.json()) as {
      user: { primaryWallet: string; role: string };
      linkedWallets: Array<{ address: string; nickname: string | null }>;
    };
    expect(sessAData.user.primaryWallet).toBe(userAKp.address);
    expect(sessAData.linkedWallets.some((w) => w.address === secondWalletKp.address && w.nickname === 'Trading')).toBe(
      true,
    );

    // Sign in User B and verify User B gets 409 when trying to link secondWalletKp (no merge, no role change)
    const chB = await app.fetch(
      new Request('http://localhost/api/v1/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: userBKp.address }),
      }),
    );
    const chBData = (await chB.json()) as { nonce: string; message: string };
    const verB = await app.fetch(
      new Request('http://localhost/api/v1/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address: userBKp.address,
          nonce: chBData.nonce,
          signature: userBKp.signMessage(chBData.message),
        }),
      }),
    );
    const cookieB = verB.headers.get('set-cookie')?.split(';')[0] ?? '';

    const conflictLink = await app.fetch(
      new Request('http://localhost/api/v1/wallets/link/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieB },
        body: JSON.stringify({ address: secondWalletKp.address }),
      }),
    );
    expect(conflictLink.status).toBe(409);

    // User A can watch a public address (read-only) and unlink secondary wallet cleanly
    const watchRes = await app.fetch(
      new Request('http://localhost/api/v1/wallets/watch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ address: watchKp.address, nickname: 'VaultWatch' }),
      }),
    );
    expect(watchRes.status).toBe(201);

    const wsRes = await app.fetch(
      new Request('http://localhost/api/v1/wallets/workspace', { headers: { Cookie: cookieA } }),
    );
    const wsData = (await wsRes.json()) as {
      primaryWalletAddress: string | null;
      activeSignerAddress: string | null;
      wallets: Array<{ address: string; relationship: string; nickname: string }>;
    };
    expect(wsData.primaryWalletAddress).toBe(userAKp.address);
    expect(wsData.activeSignerAddress).toBeNull();
    expect(wsData.wallets.some((w) => w.address === watchKp.address && w.relationship === 'WATCHED')).toBe(true);

    const unlinkRes = await app.fetch(
      new Request(`http://localhost/api/v1/wallets/link/${secondWalletKp.address}`, {
        method: 'DELETE',
        headers: { Cookie: cookieA },
      }),
    );
    expect(unlinkRes.status).toBe(200);
  }, 30_000);

  it('evaluateSnapshotCompatibility keeps overview and two-wallet comparison in agreement for mixed slot/timestamp, equal slots, unequal slots, partial coverage, and incompatible decimals', () => {
    const wallets: WorkspaceWalletSummary[] = [
      {
        walletId: 'w1',
        address: 'Main111',
        network: 'mainnet-beta',
        nickname: 'Main',
        relationship: 'LINKED',
        verifiedAt: null,
        lastSyncedSlot: '300000',
        lastActivityAt: null,
        completenessPct: 100,
        savedTimelinesCount: 0,
      },
      {
        walletId: 'w2',
        address: 'Vault111',
        network: 'mainnet-beta',
        nickname: 'Vault',
        relationship: 'LINKED',
        verifiedAt: null,
        lastSyncedSlot: '300000',
        lastActivityAt: null,
        completenessPct: 100,
        savedTimelinesCount: 0,
      },
    ];

    // 1. Mixed slot + timestamp-only evidence even with matching timestamp -> MISMATCHED in BOTH overview & comparison
    const mixedSnapshots: RecordedWalletBalanceSnapshot[] = [
      {
        walletAddress: 'Main111',
        network: 'mainnet-beta',
        completenessPct: 100,
        snapshotSlot: 300000,
        snapshotTimestamp: '2026-03-14T10:00:00.000Z',
        snapshotSource: 'LEDGER_CHECKPOINT',
        isCompleteWalletSnapshot: true,
        balancesByMint: { [SOL_MINT]: { amountBase: '5000000000', decimals: 9, decimalsVerified: true } },
      },
      {
        walletAddress: 'Vault111',
        network: 'mainnet-beta',
        completenessPct: 100,
        snapshotSlot: null,
        snapshotTimestamp: '2026-03-14T10:00:00.000Z',
        snapshotSource: 'LEDGER_CHECKPOINT',
        isCompleteWalletSnapshot: true,
        balancesByMint: { [SOL_MINT]: { amountBase: '2000000000', decimals: 9, decimalsVerified: true } },
      },
    ];
    const mixedOverview = buildMultiWalletOverview(wallets, mixedSnapshots);
    const mixedComp = buildTwoWalletComparison(wallets[0]!, wallets[1]!, mixedSnapshots[0], mixedSnapshots[1], []);
    expect(mixedOverview.combinedTotalStatus).toBe('UNAVAILABLE');
    expect(mixedComp.cutoffStatus).toBe('MISMATCHED');
    expect(mixedOverview.combinedTotalReason).toBe(mixedComp.cutoffReason);
    expect(mixedOverview.combinedTotalReason).toContain('Mixed snapshot evidence');

    // 2. Equal slots + incompatible decimals on BONK -> COMPATIBLE for SOL, BONK excluded via incompatibleDecimalMints
    const incompatDecSnapshots: RecordedWalletBalanceSnapshot[] = [
      {
        walletAddress: 'Main111',
        network: 'mainnet-beta',
        completenessPct: 100,
        snapshotSlot: 300000,
        snapshotTimestamp: '2026-03-14T10:00:00.000Z',
        snapshotSource: 'LEDGER_CHECKPOINT',
        isCompleteWalletSnapshot: true,
        balancesByMint: {
          [SOL_MINT]: { amountBase: '5000000000', decimals: 9, decimalsVerified: true },
          [BONK_MINT]: { amountBase: '100000', decimals: 5, decimalsVerified: true },
        },
      },
      {
        walletAddress: 'Vault111',
        network: 'mainnet-beta',
        completenessPct: 100,
        snapshotSlot: 300000,
        snapshotTimestamp: '2026-03-14T10:00:00.000Z',
        snapshotSource: 'LEDGER_CHECKPOINT',
        isCompleteWalletSnapshot: true,
        balancesByMint: {
          [SOL_MINT]: { amountBase: '2000000000', decimals: 9, decimalsVerified: true },
          [BONK_MINT]: { amountBase: '100000', decimals: 6, decimalsVerified: true },
        },
      },
    ];
    const decOverview = buildMultiWalletOverview(wallets, incompatDecSnapshots);
    const decComp = buildTwoWalletComparison(wallets[0]!, wallets[1]!, incompatDecSnapshots[0], incompatDecSnapshots[1], []);
    expect(decOverview.combinedTotalStatus).toBe('AVAILABLE');
    expect(decComp.cutoffStatus).toBe('SHARED');
    expect(decOverview.combinedRecordedBalances.map((b) => b.mint)).toEqual([SOL_MINT]);
    const directCheck = evaluateSnapshotCompatibility(decOverview.perWalletSnapshots);
    expect(directCheck.incompatibleDecimalMints).toContain(BONK_MINT);
  });
});
