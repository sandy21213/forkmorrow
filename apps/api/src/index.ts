import { createHash, randomBytes } from 'node:crypto';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import { prisma, ContinuationPolicy, EvidenceLevel, JobStatus } from '@forkmorrow/database';
import {
  createWalletChallenge,
  generateSessionToken,
  hashSessionToken,
  isAdminWallet,
  signCookieValue,
  verifySignedCookieValue,
  verifySolanaSignature,
} from '@forkmorrow/auth';
import { CoinGeckoClient } from '@forkmorrow/coingecko';
import { ValuationEngine } from '@forkmorrow/valuation';
import { createSolanaProviders } from '@forkmorrow/solana';
import { ProtocolAdapterRegistry, SOL_MINT } from '@forkmorrow/protocol-adapters';
import {
  resolveBalancesBeforeInstruction,
  resolveForkStartingState,
  WalletReconstructionService,
} from '@forkmorrow/reconstruction';
import {
  formatBaseUnitsExact,
  parseDecimalToBaseUnits,
  previewForkDecision,
  runCounterfactualSimulation,
  VERIFIED_MAINNET_DECIMALS,
  type ForkModification,
  type PausedConflictInfo,
  type PriceReferenceRecord,
  type SimulationInput,
  type TimelineActionEvent,
} from '@forkmorrow/simulation';
import { computeFunnelMetrics, sanitizeAnalyticsPayload } from './analytics.js';
import {
  aggregateMultiWalletActivity,
  buildMultiWalletOverview,
  buildTwoWalletComparison,
  buildUniverseDiagramSummary,
  deduplicateWallets,
  type RecordedMintBalance,
  type RecordedWalletBalanceSnapshot,
  type TransferLegInput,
  type WalletTxParticipation,
  type WorkspaceWalletSummary,
} from './multi-wallet.js';
import { computeDecisionDna } from '@forkmorrow/analytics';
import { loadEnv } from './env.js';
import { buildOpenApiSpec } from './openapi.js';
import {
  canReadUniverse,
  DEFAULT_PRIVACY,
  ensureGuestSessionId,
  evaluateReplayAttempt,
  maskUniversePayload,
  normalizeUniverseLabels,
  ownsPrivateResource,
  readGuestPrivacy,
  resolveEffectivePrivacy,
  serializeUniverseResponse,
  SESSION_COOKIE,
  writeGuestPrivacy,
  type CallerIdentity,
  type EffectivePrivacyPolicy,
  type PrivacyPreferences,
} from './helpers.js';

const env = loadEnv();

function toJsonSafe<T>(data: T): unknown {
  return JSON.parse(
    JSON.stringify(data, (_key, val) => (typeof val === 'bigint' ? val.toString() : val))
  );
}

const solanaProviders = createSolanaProviders({
  heliusApiKey: env.HELIUS_API_KEY,
  solanaRpcUrl: env.SOLANA_RPC_URL,
  solanaArchivalRpcUrl: env.SOLANA_ARCHIVAL_RPC_URL,
  historicalStateProviderUrl: env.HISTORICAL_STATE_PROVIDER_URL,
  historicalStateProviderKey: env.HISTORICAL_STATE_PROVIDER_KEY,
  network: 'mainnet-beta',
});

const protocolRegistry = new ProtocolAdapterRegistry();
const reconstructionService = new WalletReconstructionService(
  solanaProviders.archival,
  solanaProviders.fallbackArchival,
  protocolRegistry
);

const coingecko = new CoinGeckoClient({
  apiKey: env.COINGECKO_API_KEY,
  baseUrl: env.COINGECKO_BASE_URL,
  rateLimitRpm: env.COINGECKO_RATE_LIMIT_RPM,
  monthlyCreditBudget: env.COINGECKO_MONTHLY_CREDIT_BUDGET,
  onRequestTelemetry: (log) => {
    prisma.apiRequestLog
      .create({
        data: {
          provider: 'coingecko',
          endpoint: log.endpoint,
          statusCode: log.statusCode,
          latencyMs: log.latencyMs,
          cacheHit: log.cacheHit,
          errorMessage: log.errorMessage,
        },
      })
      .catch(() => {});
  },
});

const valuationEngine = new ValuationEngine(coingecko);
const app = new Hono();

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
});

app.use(
  '/api/*',
  cors({
    origin: [env.APP_URL, 'http://localhost:3000'],
    credentials: true,
  })
);

async function getSessionUser(c: Parameters<typeof getCookie>[0]) {
  const signed = getCookie(c, SESSION_COOKIE);
  if (!signed) return null;
  const rawToken = verifySignedCookieValue(signed, env.AUTH_SECRET);
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  return session.user;
}

async function getCallerIdentity(c: Parameters<typeof getCookie>[0]): Promise<CallerIdentity> {
  const user = await getSessionUser(c);
  const guestSessionId = ensureGuestSessionId(c, env.AUTH_SECRET, env.NODE_ENV === 'production');
  if (user) {
    return {
      userId: user.id,
      guestSessionId,
      role: user.role,
      primaryWallet: user.primaryWallet,
    };
  }
  return {
    userId: null,
    guestSessionId,
    role: 'GUEST',
    primaryWallet: null,
  };
}

// Health & Readiness
app.get('/health', async (c) => {
  const [archivalCaps, histCaps] = await Promise.all([
    solanaProviders.archival.getCapabilities().catch(() => null),
    solanaProviders.historicalState.getCapabilities().catch(() => null),
  ]);
  return c.json({
    status: 'ok',
    service: 'forkmorrow-api',
    timestamp: new Date().toISOString(),
    providers: {
      archival: archivalCaps,
      historicalState: histCaps,
      coingecko: coingecko.getQuotaSnapshot(),
    },
  });
});

app.get('/ready', async (c) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return c.json({ status: 'ready', database: 'connected' });
  } catch (err) {
    return c.json(
      { status: 'not_ready', error: err instanceof Error ? err.message : String(err) },
      503
    );
  }
});

app.get('/api/v1/openapi.json', (c) => c.json(buildOpenApiSpec()));

function resolveChallengeOrigin(c: { req: { header: (name: string) => string | undefined } }): {
  domain: string;
  uri: string;
} {
  const originHeader = c.req.header('origin');
  if (originHeader) {
    try {
      const parsed = new URL(originHeader);
      return { domain: parsed.host, uri: parsed.origin };
    } catch {
      // fall through
    }
  }
  const forwardedHost = c.req.header('x-forwarded-host') || c.req.header('host');
  if (forwardedHost && !forwardedHost.startsWith('localhost:')) {
    const proto = c.req.header('x-forwarded-proto') || 'https';
    return { domain: forwardedHost, uri: `${proto}://${forwardedHost}` };
  }
  const fallback = new URL(env.APP_URL);
  return { domain: fallback.host, uri: fallback.origin };
}

// ---------------- AUTH & PRIVACY SETTINGS ----------------
app.post('/api/v1/auth/challenge', async (c) => {
  const body = await c.req.json();
  const parsed = z.object({ address: z.string().min(32).max(64) }).safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid wallet address' }, 400);

  const { domain, uri } = resolveChallengeOrigin(c);
  const challenge = createWalletChallenge(parsed.data.address, domain, 5 * 60_000, uri);
  await prisma.walletChallenge.create({
    data: {
      address: challenge.address,
      nonce: challenge.nonce,
      domain: challenge.domain,
      message: challenge.message,
      expiresAt: challenge.expiresAt,
    },
  });

  return c.json({
    nonce: challenge.nonce,
    message: challenge.message,
    expiresAt: challenge.expiresAt.toISOString(),
  });
});

app.post('/api/v1/auth/verify', async (c) => {
  const body = await c.req.json();
  const parsed = z
    .object({
      address: z.string().min(32).max(64),
      nonce: z.string().min(8),
      signature: z.string().min(32),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid verification payload' }, 400);

  const challenge = await prisma.walletChallenge.findUnique({
    where: { nonce: parsed.data.nonce },
  });
  if (
    !challenge ||
    challenge.address !== parsed.data.address ||
    challenge.usedAt !== null ||
    challenge.expiresAt < new Date()
  ) {
    return c.json({ error: 'Challenge expired, invalid, or already used' }, 401);
  }

  const purposeRows = await prisma.$queryRaw<Array<{ purpose: string }>>`
    SELECT "purpose" FROM "WalletChallenge" WHERE "id" = ${challenge.id} LIMIT 1
  `;
  if (purposeRows[0]?.purpose && purposeRows[0].purpose !== 'SIGN_IN') {
    return c.json({ error: 'This challenge cannot be used to sign in' }, 401);
  }

  const valid = verifySolanaSignature({
    address: parsed.data.address,
    message: challenge.message,
    signatureBase58: parsed.data.signature,
  });
  if (!valid) return c.json({ error: 'Invalid Ed25519 signature' }, 401);

  await prisma.walletChallenge.update({
    where: { id: challenge.id },
    data: { usedAt: new Date() },
  });

  const isAdmin = isAdminWallet(parsed.data.address, env.ADMIN_WALLET_ADDRESSES);
  const user = await prisma.user.upsert({
    where: { primaryWallet: parsed.data.address },
    update: { role: isAdmin ? 'ADMIN' : undefined },
    create: {
      primaryWallet: parsed.data.address,
      displayName: `${parsed.data.address.slice(0, 4)}...${parsed.data.address.slice(-4)}`,
      role: isAdmin ? 'ADMIN' : 'USER',
      preferences: DEFAULT_PRIVACY as unknown as object,
    },
  });

  const wallet = await prisma.wallet.upsert({
    where: { address_network: { address: parsed.data.address, network: 'mainnet-beta' } },
    update: {},
    create: { address: parsed.data.address, network: 'mainnet-beta' },
  });

  await prisma.walletOwnership.upsert({
    where: { userId_walletId: { userId: user.id, walletId: wallet.id } },
    update: { unlinkedAt: null },
    create: { userId: user.id, walletId: wallet.id },
  });

  const { rawToken, tokenHash } = generateSessionToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash,
      userAgent: c.req.header('user-agent') ?? null,
      expiresAt,
    },
  });

  setCookie(c, SESSION_COOKIE, signCookieValue(rawToken, env.AUTH_SECRET), {
    httpOnly: true,
    sameSite: 'Lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  });

  return c.json({
    user: {
      id: user.id,
      primaryWallet: user.primaryWallet,
      displayName: user.displayName,
      role: user.role,
    },
  });
});

app.post('/api/v1/auth/claim-guest', async (c) => {
  const caller = await getCallerIdentity(c);
  if (!caller.userId) return c.json({ error: 'Sign in with your wallet to claim guest work' }, 401);
  if (!caller.guestSessionId) return c.json({ claimed: 0 });

  const [uRes, gRes, cRes, aRes] = await prisma.$transaction([
    prisma.universe.updateMany({
      where: { guestSessionId: caller.guestSessionId, userId: null },
      data: { userId: caller.userId, guestSessionId: null },
    }),
    prisma.ghostWallet.updateMany({
      where: { guestSessionId: caller.guestSessionId, userId: null },
      data: { userId: caller.userId, guestSessionId: null },
    }),
    prisma.futureCapsule.updateMany({
      where: { guestSessionId: caller.guestSessionId, userId: null },
      data: { userId: caller.userId, guestSessionId: null },
    }),
    prisma.analyticsEvent.updateMany({
      where: { sessionId: caller.guestSessionId, userId: null },
      data: { userId: caller.userId },
    }),
  ]);

  return c.json({
    claimed: {
      universes: uRes.count,
      ghostWallets: gRes.count,
      capsules: cRes.count,
      analyticsEvents: aRes.count,
    },
  });
});

app.get('/api/v1/auth/session', async (c) => {
  const caller = await getCallerIdentity(c);
  if (!caller.userId) {
    return c.json({
      authenticated: false,
      guestActive: Boolean(caller.guestSessionId),
      user: null,
    });
  }
  const user = await getSessionUser(c);
  const linkedRows = await prisma.$queryRaw<
    Array<{ address: string; network: string; nickname: string | null; verifiedAt: Date }>
  >`
    SELECT w."address", w."network", wo."nickname", wo."verifiedAt"
    FROM "WalletOwnership" wo
    JOIN "Wallet" w ON w."id" = wo."walletId"
    WHERE wo."userId" = ${caller.userId} AND wo."unlinkedAt" IS NULL
    ORDER BY wo."verifiedAt" ASC
  `;
  return c.json({
    authenticated: true,
    user: user
      ? {
          id: user.id,
          primaryWallet: user.primaryWallet,
          displayName: user.displayName,
          role: user.role,
        }
      : null,
    linkedWallets: linkedRows.map((row) => ({
      address: row.address,
      network: row.network,
      nickname: row.nickname,
      verifiedAt: row.verifiedAt.toISOString(),
    })),
  });
});

app.post('/api/v1/auth/logout', async (c) => {
  const signed = getCookie(c, SESSION_COOKIE);
  if (signed) {
    const raw = verifySignedCookieValue(signed, env.AUTH_SECRET);
    if (raw) {
      await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(raw) } });
    }
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

app.get('/api/v1/settings/privacy', async (c) => {
  const caller = await getCallerIdentity(c);
  if (caller.userId) {
    const user = await prisma.user.findUnique({ where: { id: caller.userId } });
    const prefs = (user?.preferences as Partial<PrivacyPreferences> | null) ?? {};
    return c.json({
      preferences: {
        defaultPrivate: prefs.defaultPrivate ?? true,
        hideBalancesOnShare: prefs.hideBalancesOnShare ?? true,
        hideAddressesOnShare: prefs.hideAddressesOnShare ?? true,
      },
    });
  }
  return c.json({ preferences: readGuestPrivacy(c, env.AUTH_SECRET) });
});

app.patch('/api/v1/settings/privacy', async (c) => {
  const caller = await getCallerIdentity(c);
  const body = await c.req.json();
  const parsed = z
    .object({
      defaultPrivate: z.boolean().optional(),
      hideBalancesOnShare: z.boolean().optional(),
      hideAddressesOnShare: z.boolean().optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid privacy preferences' }, 400);

  if (caller.userId) {
    const user = await prisma.user.findUnique({ where: { id: caller.userId } });
    const prev = (user?.preferences as Partial<PrivacyPreferences> | null) ?? DEFAULT_PRIVACY;
    const next: PrivacyPreferences = {
      defaultPrivate: parsed.data.defaultPrivate ?? prev.defaultPrivate ?? true,
      hideBalancesOnShare: parsed.data.hideBalancesOnShare ?? prev.hideBalancesOnShare ?? true,
      hideAddressesOnShare: parsed.data.hideAddressesOnShare ?? prev.hideAddressesOnShare ?? true,
    };
    await prisma.user.update({
      where: { id: caller.userId },
      data: { preferences: next as unknown as object },
    });
    return c.json({ preferences: next });
  }

  const prev = readGuestPrivacy(c, env.AUTH_SECRET);
  const next: PrivacyPreferences = {
    defaultPrivate: parsed.data.defaultPrivate ?? prev.defaultPrivate,
    hideBalancesOnShare: parsed.data.hideBalancesOnShare ?? prev.hideBalancesOnShare,
    hideAddressesOnShare: parsed.data.hideAddressesOnShare ?? prev.hideAddressesOnShare,
  };
  writeGuestPrivacy(c, next, env.AUTH_SECRET, env.NODE_ENV === 'production');
  return c.json({ preferences: next });
});

// ---------------- WALLETS & RECONSTRUCTION ----------------
app.post('/api/v1/wallets/discover', async (c) => {
  const body = await c.req.json();
  const parsed = z.object({ address: z.string().min(32).max(64) }).safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid Solana address' }, 400);

  try {
    const discovered = await solanaProviders.archival.discoverWalletAccounts(parsed.data.address);
    return c.json(discovered);
  } catch (err) {
    return c.json(
      { error: 'Wallet discovery failed', message: err instanceof Error ? err.message : String(err) },
      502
    );
  }
});

app.post('/api/v1/wallets/reconstruct', async (c) => {
  const body = await c.req.json();
  const parsed = z
    .object({
      address: z.string().min(32).max(64),
      limit: z.number().int().min(1).max(100).optional(),
      maxTransactions: z.number().int().min(1).max(100).optional(),
      cursorToken: z.string().optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid Solana wallet address format' }, 400);

  // Validate base58 32-byte Solana public key before hitting RPC or DB
  const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  if (!BASE58_RE.test(parsed.data.address)) {
    return c.json({ error: 'Invalid Solana wallet address (must be base58)' }, 400);
  }

  try {
    const wallet = await prisma.wallet.upsert({
      where: { address_network: { address: parsed.data.address, network: 'mainnet-beta' } },
      update: {},
      create: { address: parsed.data.address, network: 'mainnet-beta' },
    });

    const output = await reconstructionService.reconstructWallet(parsed.data.address, {
      maxTransactions: parsed.data.limit ?? parsed.data.maxTransactions ?? 25,
      cursorToken: parsed.data.cursorToken,
    });

    if (output.transactions.length > 0) {
      await prisma.historicalTransaction.createMany({
        data: output.transactions.map((rec) => ({
          walletId: wallet.id,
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
          rawJson: toJsonSafe(rec.raw) as object,
          sourceProvider: rec.raw.sourceProvider,
        })),
        skipDuplicates: true,
      });
    }

    if (output.discoveredAccounts.tokenAccounts.length > 0) {
      await prisma.token.createMany({
        data: output.discoveredAccounts.tokenAccounts.map((ta) => ({
          network: 'solana',
          mintAddress: ta.mint,
          decimals: ta.decimals,
        })),
        skipDuplicates: true,
      });
    }

    const checkpoint = await prisma.ledgerCheckpoint.create({
      data: {
        walletId: wallet.id,
        network: output.network,
        slot: BigInt(output.historyWindow.earliestSlot ?? output.finalState.slot),
        txIndex: 0,
        balancesJson: output.startingState.startingBalancesBeforeWindow,
        positionsJson: {},
        liabilitiesJson: {},
        evidenceSummaryJson: toJsonSafe({
          historyWindow: output.historyWindow,
          startingState: output.startingState,
          signatures: output.transactions.map((t) => t.raw.signature),
        }) as object,
        reconstructionVersion: '1.1.0',
        stateHash: output.finalState.stateHash,
        completenessStatus: output.startingState.startingStateComplete ? 'COMPLETE' : 'SCOPED_WINDOW',
      },
    });

    const decimalsByMint: Record<string, number> = {
      [SOL_MINT]: 9,
      DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 5,
      EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 6,
      Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 6,
      JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 6,
    };
    for (const ta of output.discoveredAccounts.tokenAccounts) {
      decimalsByMint[ta.mint] = ta.decimals;
    }

    await Promise.all([
      prisma.reconciliationResult.create({
        data: {
          walletId: wallet.id,
          slot: BigInt(output.reconciliation.slot),
          status: output.reconciliation.status,
          matchedMints: output.reconciliation.matchedMints,
          discrepancyCount: output.reconciliation.discrepancies.length,
          discrepanciesJson: toJsonSafe(output.reconciliation.discrepancies) as object,
        },
      }),
      prisma.wallet.update({
        where: { id: wallet.id },
        data: {
          lastSyncedSlot: BigInt(output.finalState.slot),
          completenessPct: String(output.matchedAssetRatioPct),
        },
      }),
    ]);

    return c.json(
      toJsonSafe({
        ...output,
        reconstructionCheckpointId: checkpoint.id,
        decimalsByMint,
      })
    );
  } catch (err) {
    return c.json(
      {
        error: 'Reconstruction failed',
        message: err instanceof Error ? err.message : String(err),
      },
      502
    );
  }
});

app.get('/api/v1/wallets/:address/history', async (c) => {
  const address = c.req.param('address');
  const wallet = await prisma.wallet.findUnique({
    where: { address_network: { address, network: 'mainnet-beta' } },
    include: {
      transactions: { orderBy: [{ slot: 'asc' }, { txIndex: 'asc' }], take: 200 },
      reconciliationResults: { orderBy: { checkedAt: 'desc' }, take: 1 },
      checkpoints: { orderBy: { slot: 'desc' }, take: 5 },
    },
  });
  if (!wallet) return c.json({ error: 'Wallet not yet reconstructed' }, 404);
  return c.json(toJsonSafe(wallet));
});

app.get('/api/v1/protocols', (c) => {
  return c.json({ protocols: protocolRegistry.getCompatibilityMatrix() });
});

// ---------------- COINGECKO ----------------
const TICKER_TOKENS = [
  { symbol: 'SOL', mint: 'So11111111111111111111111111111111111111112', coingeckoId: 'solana', color: '#63FF9D', fallbackPrice: 178.42, fallbackChange24h: 4.18 },
  { symbol: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', coingeckoId: 'jupiter-exchange-solana', color: '#AC8AFF', fallbackPrice: 1.08, fallbackChange24h: 6.42 },
  { symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', coingeckoId: 'bonk', color: '#FFAA55', fallbackPrice: 0.000031, fallbackChange24h: -2.14 },
  { symbol: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', coingeckoId: 'dogwifcoin', color: '#FF579E', fallbackPrice: 2.34, fallbackChange24h: 3.75 },
  { symbol: 'PYTH', mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', coingeckoId: 'pyth-network', color: '#75D7FF', fallbackPrice: 0.44, fallbackChange24h: 1.95 },
  { symbol: 'RAY', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', coingeckoId: 'raydium', color: '#C8FF57', fallbackPrice: 4.82, fallbackChange24h: 5.11 },
  { symbol: 'USDC', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', coingeckoId: 'usd-coin', color: '#75D7FF', fallbackPrice: 1.0, fallbackChange24h: 0.01 },
];

let tickerCache: { expiresAt: number; payload: unknown } | null = null;

app.get('/api/v1/market/solana-ticker', async (c) => {
  if (tickerCache && Date.now() < tickerCache.expiresAt) {
    return c.json(tickerCache.payload);
  }

  let source: 'live' | 'reference' = 'reference';
  let liveMap: Record<string, { usd?: number; usd_24h_change?: number }> = {};

  try {
    const ids = TICKER_TOKENS.map((t) => t.coingeckoId).join(',');
    const res = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (res.ok) {
      liveMap = (await res.json()) as Record<string, { usd?: number; usd_24h_change?: number }>;
      if (Object.keys(liveMap).length > 0) source = 'live';
    }
  } catch {
    // Fallback cleanly to reference prices if offline or rate-limited
  }

  const tokens = TICKER_TOKENS.map((t) => {
    const live = liveMap[t.coingeckoId];
    const priceUsd = typeof live?.usd === 'number' ? live.usd : t.fallbackPrice;
    const change24h =
      typeof live?.usd_24h_change === 'number' ? live.usd_24h_change : t.fallbackChange24h;
    return {
      symbol: t.symbol,
      mint: t.mint,
      color: t.color,
      priceUsd,
      change24h,
    };
  });

  const payload = {
    source,
    updatedAt: new Date().toISOString(),
    tokens,
  };
  tickerCache = { expiresAt: Date.now() + 60_000, payload };
  return c.json(payload);
});

app.get('/api/v1/coingecko/status', async (c) => {
  const keyInfo = await coingecko.getKeyInfo().catch(() => null);
  return c.json({ quota: coingecko.getQuotaSnapshot(), keyInfo });
});

app.get('/api/v1/coingecko/token/:mint', async (c) => {
  const mint = c.req.param('mint');
  try {
    const [token, pools] = await Promise.all([
      coingecko.getSolanaToken(mint),
      coingecko.getSolanaTokenPools(mint).catch(() => []),
    ]);
    return c.json({ token, pools: pools.slice(0, 5) });
  } catch (err) {
    return c.json(
      { error: 'CoinGecko token lookup failed', message: err instanceof Error ? err.message : String(err) },
      502
    );
  }
});

app.get('/api/v1/coingecko/token/:mint/ohlcv', async (c) => {
  const mint = c.req.param('mint');
  const timeframe = (c.req.query('timeframe') as 'day' | 'hour' | 'minute') || 'hour';
  const beforeTimestamp = c.req.query('beforeTimestamp')
    ? Number(c.req.query('beforeTimestamp'))
    : undefined;
  try {
    const result = await coingecko.getSolanaTokenOhlcv(mint, { timeframe, beforeTimestamp });
    return c.json(result);
  } catch (err) {
    return c.json(
      { error: 'OHLCV fetch failed', message: err instanceof Error ? err.message : String(err) },
      502
    );
  }
});

// ---------------- UNIVERSES & PERSONAL FORK JOURNEY ----------------
const KNOWN_MINT_DECIMALS: Record<string, number> = {
  [SOL_MINT]: 9,
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 5, // BONK
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 6, // USDC
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 6, // USDT
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 6, // JUP
};

async function resolveDecimalsForBranches(
  branches: Array<{ events: Array<{ inputAssetsJson: unknown; outputAssetsJson: unknown; decimalsByMintJson?: unknown }> }>
): Promise<Record<string, number>> {
  const mints = new Set<string>([SOL_MINT]);
  const out: Record<string, number> = { ...KNOWN_MINT_DECIMALS };

  for (const b of branches) {
    for (const e of b.events) {
      Object.keys((e.inputAssetsJson as Record<string, string>) ?? {}).forEach((m) => mints.add(m));
      Object.keys((e.outputAssetsJson as Record<string, string>) ?? {}).forEach((m) => mints.add(m));
      const evDec = (e.decimalsByMintJson as Record<string, number> | null) ?? {};
      for (const [m, d] of Object.entries(evDec)) out[m] = d;
    }
  }

  const dbTokens = await prisma.token.findMany({
    where: { mintAddress: { in: Array.from(mints) } },
  });
  for (const t of dbTokens) {
    out[t.mintAddress] = t.decimals;
  }
  return out;
}

async function getEffectivePrivacyForUniverse(
  universe: {
    id: string;
    name?: string;
    userId: string | null;
    guestSessionId: string | null;
    isPublic: boolean;
    isIllustrative: boolean;
    sourceUniverseId?: string | null;
    privacyRedactionJson?: unknown;
  },
  caller: CallerIdentity,
  c?: Parameters<typeof getCookie>[0]
): Promise<EffectivePrivacyPolicy> {
  let ownerPrefs: Partial<PrivacyPreferences> | null = null;
  if (universe.userId) {
    const owner = await prisma.user.findUnique({ where: { id: universe.userId } });
    ownerPrefs = (owner?.preferences as Partial<PrivacyPreferences> | null) ?? DEFAULT_PRIVACY;
  } else if (c && universe.guestSessionId === caller.guestSessionId) {
    ownerPrefs = readGuestPrivacy(c, env.AUTH_SECRET);
  }
  return resolveEffectivePrivacy(universe, ownerPrefs, caller);
}

async function applySharePrivacyMask<
  T extends {
    id: string;
    name?: string;
    userId: string | null;
    guestSessionId: string | null;
    isPublic: boolean;
    isIllustrative: boolean;
    sourceUniverseId?: string | null;
    privacyRedactionJson?: unknown;
    wallet: { id?: string; address: string; network?: string };
    branches?: Array<any>;
  },
>(
  universe: T,
  caller: CallerIdentity,
  c?: Parameters<typeof getCookie>[0],
  previewAsRecipient = false
) {
  const normalized = normalizeUniverseLabels(universe);
  const effectiveCaller: CallerIdentity =
    previewAsRecipient && ownsPrivateResource(normalized, caller) && !normalized.isIllustrative
      ? { userId: null, guestSessionId: null, role: 'GUEST', primaryWallet: null }
      : caller;
  const policy = await getEffectivePrivacyForUniverse(
    normalized,
    effectiveCaller,
    previewAsRecipient ? undefined : c
  );
  // If previewing as recipient, resolve policy using the original owner's preferences
  if (previewAsRecipient && ownsPrivateResource(normalized, caller) && !normalized.isIllustrative) {
    let ownerPrefs: Partial<PrivacyPreferences> | null = DEFAULT_PRIVACY;
    if (normalized.userId) {
      const owner = await prisma.user.findUnique({ where: { id: normalized.userId } });
      ownerPrefs = (owner?.preferences as Partial<PrivacyPreferences> | null) ?? DEFAULT_PRIVACY;
    } else if (c && normalized.guestSessionId === caller.guestSessionId) {
      ownerPrefs = readGuestPrivacy(c, env.AUTH_SECRET);
    }
    const previewPolicy = resolveEffectivePrivacy(normalized, ownerPrefs, effectiveCaller);
    return {
      ...serializeUniverseResponse(normalized, previewPolicy),
      isRecipientPreview: true,
    };
  }
  return serializeUniverseResponse(normalized, policy);
}

app.get('/api/v1/universes', async (c) => {
  const caller = await getCallerIdentity(c);
  const orFilters: Array<Record<string, unknown>> = [{ isPublic: true }];
  if (caller.userId) orFilters.push({ userId: caller.userId });
  if (caller.guestSessionId) orFilters.push({ guestSessionId: caller.guestSessionId });

  const rawUniverses = await prisma.universe.findMany({
    where: { OR: orFilters },
    include: {
      wallet: true,
      branches: {
        orderBy: { createdAt: 'asc' },
        include: {
          events: {
            select: { sequenceIndex: true, status: true, isModified: true },
            orderBy: { sequenceIndex: 'asc' },
          },
          _count: { select: { events: true } },
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
    take: 50,
  });

  const universes = await Promise.all(
    rawUniverses.map(async (u) => {
      const diagramSummary = buildUniverseDiagramSummary(u.branches);
      // Strip raw events from list payload while keeping full event history on /api/v1/universes/:id
      const stripped = {
        ...u,
        branches: u.branches.map(({ events: _events, ...rest }) => rest),
      };
      const masked = await applySharePrivacyMask(stripped, caller, c);
      return { ...masked, diagramSummary };
    })
  );
  return c.json(toJsonSafe({ universes }));
});

app.get('/api/v1/universes/:id', async (c) => {
  const id = c.req.param('id');
  const caller = await getCallerIdentity(c);
  const universe = await prisma.universe.findUnique({
    where: { id },
    include: {
      wallet: true,
      branches: {
        orderBy: { createdAt: 'asc' },
        include: {
          events: { orderBy: { sequenceIndex: 'asc' } },
          dependencies: true,
          simulationRuns: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { manifest: true, result: true, warnings: true },
          },
        },
      },
    },
  });
  if (!universe) return c.json({ error: 'Universe not found' }, 404);
  if (!canReadUniverse(universe, caller)) {
    return c.json({ error: 'This private universe belongs to another account.' }, 403);
  }
  const previewAsRecipient = c.req.query('previewAs') === 'recipient';
  const decimalsByMint = await resolveDecimalsForBranches(universe.branches);
  const masked = await applySharePrivacyMask(universe, caller, c, previewAsRecipient);
  return c.json(toJsonSafe({ ...masked, decimalsByMint }));
});

app.patch('/api/v1/universes/:id/share', async (c) => {
  const id = c.req.param('id');
  const caller = await getCallerIdentity(c);
  const universe = await prisma.universe.findUnique({ where: { id } });
  if (!universe) return c.json({ error: 'Universe not found' }, 404);
  if (!ownsPrivateResource(universe, caller)) {
    return c.json({ error: 'Only the universe owner can change sharing settings.' }, 403);
  }

  const body = await c.req.json();
  const parsed = z.object({ isPublic: z.boolean() }).safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid share payload' }, 400);

  const shareSlug =
    parsed.data.isPublic && !universe.shareSlug
      ? `u-${randomBytes(5).toString('hex')}`
      : universe.shareSlug;

  const updated = await prisma.universe.update({
    where: { id },
    data: { isPublic: parsed.data.isPublic, shareSlug },
  });
  return c.json(toJsonSafe({ universe: updated }));
});

/**
 * Creates a private personal Universe + server-verified baseline branch from persisted
 * HistoricalTransaction & LedgerCheckpoint records (never trusts client-supplied balances as verified).
 */
app.post('/api/v1/universes/from-wallet', async (c) => {
  const caller = await getCallerIdentity(c);
  const body = await c.req.json();
  const parsed = z
    .object({
      walletAddress: z.string().min(32).max(64),
      reconstructionCheckpointId: z.string().optional(),
      selectedSignature: z.string().optional(),
      selectedEventIdentity: z.string().optional(),
      windowSignatures: z.array(z.string()).max(200).optional(),
      name: z.string().min(1).max(120).optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid wallet universe payload', details: parsed.error.flatten() }, 400);
  }

  const wallet = await prisma.wallet.findUnique({
    where: { address_network: { address: parsed.data.walletAddress, network: 'mainnet-beta' } },
  });
  if (!wallet) {
    return c.json(
      { error: 'Wallet has not been reconstructed on the server yet. Load wallet history first.' },
      404
    );
  }

  const checkpoint = parsed.data.reconstructionCheckpointId
    ? await prisma.ledgerCheckpoint.findUnique({
        where: { id: parsed.data.reconstructionCheckpointId },
      })
    : await prisma.ledgerCheckpoint.findFirst({
        where: { walletId: wallet.id },
        orderBy: { createdAt: 'desc' },
      });

  if (!checkpoint || checkpoint.walletId !== wallet.id) {
    return c.json(
      { error: 'No server-verified reconstruction checkpoint found for this wallet.' },
      422
    );
  }

  const evidenceSummary = (checkpoint.evidenceSummaryJson as {
    signatures?: string[];
    startingState?: {
      startingStateComplete?: boolean;
      missingPreWindowMints?: string[];
      reason?: string;
    };
  }) ?? {};

  const sigOrder = Array.from(
    new Set([
      ...(evidenceSummary.signatures ?? []),
      ...(parsed.data.windowSignatures ?? []),
      ...(parsed.data.selectedSignature ? [parsed.data.selectedSignature] : []),
    ])
  );
  const rawTxs = await prisma.historicalTransaction.findMany({
    where: {
      walletId: wallet.id,
      ...(sigOrder.length > 0 ? { signature: { in: sigOrder } } : {}),
    },
    orderBy: [{ slot: 'asc' }, { txIndex: 'asc' }],
  });

  if (rawTxs.length === 0) {
    return c.json({ error: 'No reconstructed transactions found for this wallet.' }, 422);
  }

  const openingBalances = (checkpoint.balancesJson as Record<string, string>) ?? {};
  const decimalsMap: Record<string, number> = { ...KNOWN_MINT_DECIMALS };
  const dbTokens = await prisma.token.findMany();
  for (const t of dbTokens) decimalsMap[t.mintAddress] = t.decimals;

  // Re-decode every transaction from stored rawJson on the server, preserving ALL decoded events
  const serverEvents: Array<{
    slot: bigint;
    blockTime: Date | null;
    signature: string;
    eventIdentity: string;
    succeeded: boolean;
    actionType: string;
    protocolSlug: string;
    inputs: Record<string, string>;
    outputs: Record<string, string>;
    decimalsByMint: Record<string, number>;
    feeLamports: bigint;
    notes: string;
  }> = [];

  for (const txRow of rawTxs) {
    const raw = txRow.rawJson as unknown as Parameters<typeof protocolRegistry.decodeTransaction>[0];
    const decodedList = protocolRegistry.decodeTransaction(raw, parsed.data.walletAddress);
    const evsToUse = decodedList.length > 0 ? decodedList : [null];
    const isFeePayer = raw.accountKeys?.[0]?.pubkey === parsed.data.walletAddress;

    for (let idx = 0; idx < evsToUse.length; idx++) {
      const ev = evsToUse[idx];
      const inputs: Record<string, bigint> = {};
      const outputs: Record<string, bigint> = {};
      const evDecimals: Record<string, number> = { [SOL_MINT]: 9 };

      if (txRow.succeeded) {
        for (const d of ev?.deltas ?? []) {
          evDecimals[d.mint] = d.decimals;
          decimalsMap[d.mint] = d.decimals;
          const amt = BigInt(d.deltaBase);
          const absAmt = amt < 0n ? -amt : amt;
          // Preserve repeated movements of the same mint by accumulating rather than overwriting
          if (d.direction === 'OUTFLOW') {
            inputs[d.mint] = (inputs[d.mint] ?? 0n) + absAmt;
          } else {
            outputs[d.mint] = (outputs[d.mint] ?? 0n) + absAmt;
          }
        }
      }

      const evIdentity =
        ev?.eventIdentity ?? `${txRow.signature}:${ev?.ixIndex ?? idx}:${ev?.innerIxIndex ?? -1}`;

      serverEvents.push({
        slot: txRow.slot,
        blockTime: txRow.blockTime,
        signature: txRow.signature,
        eventIdentity: evIdentity,
        succeeded: txRow.succeeded,
        actionType: txRow.succeeded ? (ev?.actionType ?? txRow.classification) : 'FAILED_TRANSACTION',
        protocolSlug: ev?.protocolSlug ?? txRow.protocolSlug ?? 'unknown-program',
        inputs: Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.toString()])),
        outputs: Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, v.toString()])),
        decimalsByMint: evDecimals,
        feeLamports: isFeePayer && idx === 0 ? txRow.feeLamports : 0n,
        notes:
          ev?.summary ??
          (txRow.succeeded
            ? (txRow.summary ?? txRow.classification)
            : 'Failed onchain transaction (fee deducted once to fee payer, no token movement)'),
      });
    }
  }

  let resolvedSelectedEventIdentity: string | undefined = parsed.data.selectedEventIdentity;
  if (parsed.data.selectedEventIdentity) {
    let matched = serverEvents.filter((ev) => ev.eventIdentity === parsed.data.selectedEventIdentity);
    if (matched.length === 0 && parsed.data.selectedSignature) {
      const bySig = serverEvents.filter((ev) => ev.signature === parsed.data.selectedSignature);
      if (bySig.length === 1) {
        matched = bySig;
        resolvedSelectedEventIdentity = bySig[0]!.eventIdentity;
      }
    }
    if (matched.length === 0) {
      return c.json(
        {
          error: `Selected event (${parsed.data.selectedEventIdentity}) does not belong to this wallet window or transaction.`,
          code: 'INVALID_EVENT_IDENTITY',
        },
        422
      );
    }
    if (matched.length > 1) {
      return c.json(
        { error: 'Selected event identity is ambiguous.', code: 'AMBIGUOUS_EVENT_IDENTITY' },
        422
      );
    }
    if (!matched[0]!.succeeded) {
      return c.json(
        { error: 'Failed onchain transactions did not move tokens and cannot be forked.', code: 'FAILED_ONCHAIN_EVENT' },
        422
      );
    }
  }

  // Use authoritative transaction pre-balances + bounded automatic backfill
  const rawTxList = rawTxs.map(
    (r) => r.rawJson as unknown as Parameters<typeof resolveForkStartingState>[0]['initialTransactions'][number]
  );
  const resolvedState = await resolveForkStartingState({
    walletAddress: parsed.data.walletAddress,
    initialTransactions: rawTxList,
    targetSignature: parsed.data.selectedSignature,
    targetEventIdentity: resolvedSelectedEventIdentity ?? parsed.data.selectedEventIdentity,
    knownCheckpointBalances: Object.keys(openingBalances).length > 0 ? openingBalances : null,
    knownCheckpointSlot: Number(checkpoint.slot),
    archivalProvider: solanaProviders.archival,
    fallbackProvider: solanaProviders.fallbackArchival,
    registry: protocolRegistry,
  });

  if (!resolvedState.ok) {
    return c.json(
      {
        error: resolvedState.errorMessage ?? 'Could not establish verified starting state for this fork.',
        code: resolvedState.errorCode ?? 'INSUFFICIENT_HISTORY',
        missingMints: resolvedState.missingMints ?? [],
      },
      422
    );
  }

  const finalOpeningBalances = resolvedState.startingBalances;
  const resolvedEvents = resolvedState.events.map((ev) => ({
    ...ev,
    slot: BigInt(ev.slot),
    blockTime: ev.blockTime ? new Date(ev.blockTime * 1000) : null,
  }));

  const created = await prisma.$transaction(async (tx) => {
    const universe = await tx.universe.create({
      data: {
        userId: caller.userId,
        guestSessionId: caller.userId ? null : caller.guestSessionId,
        walletId: wallet.id,
        name:
          parsed.data.name ??
          `Wallet ${parsed.data.walletAddress.slice(0, 4)}…${parsed.data.walletAddress.slice(-4)} Timeline`,
        description: `Server-verified timeline (${resolvedState.startingStateSource}, ${resolvedState.coveredWindow.txCount} txs).`,
        isPublic: false,
        isIllustrative: false,
      },
    });

    const baselineBranch = await tx.universeBranch.create({
      data: {
        universeId: universe.id,
        name: 'What actually happened',
        initialBalancesJson: finalOpeningBalances,
        continuationPolicy: ContinuationPolicy.STRICT_REPLAY,
        evidenceLevel: EvidenceLevel.VERIFIED_HISTORICAL_STATE,
        isBaseline: true,
      },
    });

    const createdEvents = await tx.timelineEvent.createManyAndReturn({
      data: resolvedEvents.map((ev, i) => ({
        branchId: baselineBranch.id,
        sequenceIndex: i,
        slot: ev.slot,
        blockTime: ev.blockTime,
        originalSignature: ev.signature,
        eventIdentity: ev.eventIdentity,
        actionType: ev.actionType,
        protocolSlug: ev.protocolSlug,
        status: ev.succeeded ? 'EXECUTED' : 'FAILED_ONCHAIN',
        evidenceLevel: EvidenceLevel.VERIFIED_HISTORICAL_STATE,
        inputAssetsJson: ev.inputs,
        outputAssetsJson: ev.outputs,
        decimalsByMintJson: ev.decimalsByMint,
        feeLamports: ev.feeLamports,
        notes: ev.notes,
      })),
    });

    const selectedRow = resolvedSelectedEventIdentity
      ? createdEvents.find((r) => r.eventIdentity === resolvedSelectedEventIdentity)
      : parsed.data.selectedSignature
        ? createdEvents.find((r) => r.originalSignature === parsed.data.selectedSignature)
        : undefined;

    return {
      universe,
      baselineBranch,
      events: createdEvents,
      selectedEventId: selectedRow?.id ?? null,
      startingStateSource: resolvedState.startingStateSource,
      coveredWindow: resolvedState.coveredWindow,
    };
  }, { maxWait: 10_000, timeout: 30_000 });

  return c.json(toJsonSafe(created), 201);
});

function resolveModificationTargetEvent(
  mod: ForkModification,
  baselineEvents: TimelineActionEvent[],
  parentBranchMeta?: {
    forkEventIdentity?: string | null;
    forkSignature?: string | null;
    events?: Array<{ sequenceIndex: number; isModified: boolean }>;
  }
): { ev: TimelineActionEvent | null; ambiguous: boolean } {
  if (mod.targetEventIdentity) {
    const byIden = baselineEvents.find((e) => e.eventIdentity === mod.targetEventIdentity);
    if (byIden) return { ev: byIden, ambiguous: false };
  }
  if (mod.targetSequenceIndex !== undefined && Number.isInteger(mod.targetSequenceIndex)) {
    const bySeqNum = baselineEvents.find((e) => e.sequenceIndex === mod.targetSequenceIndex);
    if (bySeqNum) return { ev: bySeqNum, ambiguous: false };
  }
  if (mod.targetSignature) {
    const sigMatches = baselineEvents.filter((e) => e.signature === mod.targetSignature);
    if (sigMatches.length === 1) return { ev: sigMatches[0]!, ambiguous: false };
    if (sigMatches.length > 1) return { ev: null, ambiguous: true };
  }
  if (mod.targetEventId.startsWith('base-ev-')) {
    const seq = Number(mod.targetEventId.replace('base-ev-', ''));
    const byPrefix = baselineEvents.find((e) => e.sequenceIndex === seq);
    if (byPrefix) return { ev: byPrefix, ambiguous: false };
  }
  const byId = baselineEvents.find((e) => e.id === mod.targetEventId);
  if (byId) return { ev: byId, ambiguous: false };

  // Legacy fallback for older cloned/saved branches lacking stable identity on manifest modifications
  if (parentBranchMeta?.forkEventIdentity) {
    const byForkIden = baselineEvents.find(
      (e) => e.eventIdentity === parentBranchMeta.forkEventIdentity
    );
    if (byForkIden) return { ev: byForkIden, ambiguous: false };
  }
  if (parentBranchMeta?.forkSignature) {
    const sigMatches = baselineEvents.filter(
      (e) => e.signature === parentBranchMeta.forkSignature
    );
    if (sigMatches.length === 1) return { ev: sigMatches[0]!, ambiguous: false };
    if (sigMatches.length > 1) return { ev: null, ambiguous: true };
  }
  const modifiedOnParent = (parentBranchMeta?.events ?? []).filter((e) => e.isModified);
  if (modifiedOnParent.length === 1) {
    const bySeq = baselineEvents.find((e) => e.sequenceIndex === modifiedOnParent[0]!.sequenceIndex);
    if (bySeq) return { ev: bySeq, ambiguous: false };
  }

  return { ev: null, ambiguous: false };
}

type PersistSimulatedBranchArgs = {
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
  universeId: string;
  parentBranchId: string | null;
  branchName: string;
  forkSlot: bigint | null;
  forkSignature: string | null;
  forkEventIdentity: string | null;
  idempotencyKey: string | null;
  initialBalancesJson: unknown;
  continuationPolicy: ContinuationPolicy;
  baselineEvents: TimelineActionEvent[];
  simOutput: ReturnType<typeof runCounterfactualSimulation>;
  extraAssumptions?: string[];
  hideAddresses?: boolean;
  scrubText?: (text: string | null | undefined) => string | null | undefined;
};

async function persistSimulatedBranch(args: PersistSimulatedBranchArgs) {
  const {
    tx,
    universeId,
    parentBranchId,
    branchName,
    forkSlot,
    forkSignature,
    forkEventIdentity,
    idempotencyKey,
    initialBalancesJson,
    continuationPolicy,
    baselineEvents,
    simOutput,
    extraAssumptions = [],
    hideAddresses = false,
    scrubText,
  } = args;

  const branch = await tx.universeBranch.create({
    data: {
      universeId,
      parentBranchId,
      name: branchName,
      forkSlot: hideAddresses ? null : forkSlot,
      forkSignature: hideAddresses ? null : forkSignature,
      forkEventIdentity: hideAddresses ? null : forkEventIdentity,
      idempotencyKey,
      initialBalancesJson: initialBalancesJson as object | undefined,
      continuationPolicy,
      evidenceLevel: simOutput.evidenceLevel as EvidenceLevel,
      isBaseline: false,
    },
  });

  const createdForkEvs = await tx.timelineEvent.createManyAndReturn({
    data: simOutput.events.map((ev) => {
      const srcEv = baselineEvents.find((b) => b.id === ev.id);
      return {
        branchId: branch.id,
        sequenceIndex: ev.sequenceIndex,
        slot: hideAddresses ? 0n : BigInt(ev.slot),
        blockTime: hideAddresses ? null : ev.blockTime ? new Date(ev.blockTime * 1000) : null,
        originalSignature: hideAddresses ? null : (ev.originalSignature ?? null),
        eventIdentity: hideAddresses
          ? `redacted-ev-${ev.sequenceIndex}`
          : (ev.eventIdentity ?? srcEv?.eventIdentity ?? null),
        actionType: ev.actionType,
        protocolSlug: srcEv?.protocolSlug ?? null,
        status: ev.status,
        evidenceLevel: ev.evidenceLevel as EvidenceLevel,
        inputAssetsJson: ev.inputs,
        outputAssetsJson: ev.outputs,
        decimalsByMintJson: srcEv?.decimalsByMint ?? undefined,
        feeLamports: BigInt(ev.feeLamports),
        valuationUsd: ev.valuationUsd,
        notes: scrubText ? (scrubText(ev.notes) ?? ev.notes) : ev.notes,
        isModified: ev.isModified,
      };
    }),
  });

  const eventIdMap = new Map<string, string>();
  for (const ev of simOutput.events) {
    const row = createdForkEvs.find((r) => r.sequenceIndex === ev.sequenceIndex);
    if (row) eventIdMap.set(ev.id, row.id);
  }

  const depsData = simOutput.dependencies
    .map((dep) => {
      const sourceId = eventIdMap.get(dep.sourceEventId);
      const targetId = eventIdMap.get(dep.targetEventId);
      if (!sourceId || !targetId) return null;
      return {
        branchId: branch.id,
        sourceEventId: sourceId,
        targetEventId: targetId,
        dependencyType: dep.dependencyType,
        mintAddress: dep.mintAddress,
        isSatisfied: dep.isSatisfied,
        resolution: dep.resolution,
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null);

  if (depsData.length > 0) {
    await tx.timelineDependency.createMany({ data: depsData });
  }

  const simRun = await tx.simulationRun.create({
    data: {
      branchId: branch.id,
      status: JobStatus.COMPLETED,
      progressPct: 100,
      completedAt: new Date(),
    },
  });

  await tx.simulationManifest.create({
    data: {
      simulationRunId: simRun.id,
      startingStateHash: simOutput.manifest.startingStateHash,
      resultingStateHash: simOutput.manifest.resultingStateHash,
      continuationPolicy: simOutput.manifest.continuationPolicy as ContinuationPolicy,
      executionMode: simOutput.manifest.executionMode as EvidenceLevel,
      engineVersion: simOutput.manifest.engineVersion,
      protocolModelVersion: simOutput.manifest.protocolModelVersion,
      priceReferencesJson: simOutput.manifest.priceReferences as unknown as object[],
      assumptionsJson: [...simOutput.manifest.assumptions, ...extraAssumptions],
      modifiedEventsJson: simOutput.manifest.modifications as object[],
    },
  });

  const remappedFirstChangedId = simOutput.comparison.firstChangedEventId
    ? eventIdMap.get(simOutput.comparison.firstChangedEventId) ?? null
    : null;
  const remappedFirstAffectedId = simOutput.comparison.firstAffectedDownstreamEventId
    ? eventIdMap.get(simOutput.comparison.firstAffectedDownstreamEventId) ?? null
    : null;
  const firstChangedSeq =
    simOutput.events.find((ev) => ev.id === simOutput.comparison.firstChangedEventId)?.sequenceIndex ?? null;
  const firstAffectedSeq =
    simOutput.events.find((ev) => ev.id === simOutput.comparison.firstAffectedDownstreamEventId)
      ?.sequenceIndex ?? null;

  await tx.simulationResult.create({
    data: {
      simulationRunId: simRun.id,
      evidenceLevel: simOutput.evidenceLevel as EvidenceLevel,
      finalBalancesJson: simOutput.finalBalances,
      netValueUsd: simOutput.comparison.alternativeNetUsd,
      skippedEventsCount: simOutput.comparison.skippedCount,
      failedEventsCount: simOutput.comparison.failedDependencyCount,
      unvaluedAssetsCount: simOutput.comparison.unvaluedMints.length,
      summaryJson: {
        ...simOutput.comparison,
        firstChangedEventId: remappedFirstChangedId,
        firstAffectedDownstreamEventId: remappedFirstAffectedId,
        firstChangedSequenceIndex: firstChangedSeq,
        firstAffectedSequenceIndex: firstAffectedSeq,
      } as object,
    },
  });

  if (simOutput.warnings.length > 0) {
    await tx.simulationWarning.createMany({
      data: simOutput.warnings.map((w) => ({
        simulationRunId: simRun.id,
        severity: w.severity,
        code: w.code,
        message: w.message,
        affectedEventId: w.affectedEventId,
      })),
    });
  }

  return { branch, simulationRunId: simRun.id };
}

type DecisionPayload = {
  mode: 'SKIP' | 'SCALE_50' | 'CUSTOM' | 'UNCHANGED';
  customInputAmountBase?: string;
  amountInput?: string;
  percentageBasis?: 'ORIGINAL_TRADE' | 'TOTAL_HOLDINGS';
  percentageValue?: string;
  delayToSlot?: number;
  delayToBlockTime?: number;
  replacementOutMint?: string;
  replacementOutAmountBase?: string;
  stopAfterEvent?: boolean;
};

export function computeDecisionFingerprint(args: {
  ownerScope?: string | null;
  walletAddress: string;
  network: string;
  parentBranchId?: string | null;
  eventIdentity: string;
  normalizedAmountBase?: string | null;
  percentageBasis?: string | null;
  replacementOutMint?: string | null;
  delayToSlot?: number | null;
  continuationPolicy: string;
  resolutions?: Array<{ eventIdentity?: string; action: string; amountBase?: string | null }>;
}): string {
  const canonical = JSON.stringify({
    o: args.ownerScope ?? 'anon',
    w: args.walletAddress,
    n: args.network,
    p: args.parentBranchId ?? 'ROOT',
    e: args.eventIdentity,
    a: args.normalizedAmountBase ?? null,
    b: args.percentageBasis ?? null,
    r: args.replacementOutMint ?? null,
    d: args.delayToSlot ?? null,
    c: args.continuationPolicy,
    res: args.resolutions ?? [],
  });
  return `op-${createHash('sha256').update(canonical).digest('hex').slice(0, 24)}`;
}

const KNOWN_MINT_SYMS: Record<string, string> = {
  So11111111111111111111111111111111111111112: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'BONK',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'JUP',
};

function derivePlainBranchName(args: {
  mode: string;
  inputMint?: string;
  inputDecimals?: number;
  proposedBase?: bigint;
  originalBase?: bigint;
  percentageBasis?: string;
  percentageValue?: string;
  actionType?: string;
  explicitName?: string;
}): string {
  if (args.explicitName) return args.explicitName;
  if (args.mode === 'SKIP' || args.proposedBase === 0n) return 'Skipped Swap';
  if (args.mode === 'UNCHANGED' || (args.proposedBase !== undefined && args.proposedBase === args.originalBase)) {
    return 'Original Decision (100%)';
  }
  if (args.percentageBasis === 'TOTAL_HOLDINGS' && args.percentageValue) {
    return `Sold ${args.percentageValue}% of holdings`;
  }
  if (args.mode === 'SCALE_50') return 'Bought Half (50%)';
  if (args.proposedBase !== undefined && args.inputMint) {
    const sym = KNOWN_MINT_SYMS[args.inputMint] ?? `${args.inputMint.slice(0, 4)}…`;
    const dec = args.inputDecimals ?? 9;
    const qty = formatBaseUnitsExact(args.proposedBase, dec);
    const verb = args.inputMint === SOL_MINT ? 'Spent' : 'Sold';
    return `${verb} ${qty} ${sym}`;
  }
  return 'Custom Timeline';
}

function buildModificationForDecision(
  targetSimEv: TimelineActionEvent,
  decision: DecisionPayload
): { ok: true; mod: ForkModification; proposedBase: bigint; inputMint: string; inputDecimals: number; originalBase: bigint } | { ok: false; error: string } {
  const inputEntries = Object.entries(targetSimEv.inputs);
  const inputMint = inputEntries[0]?.[0] ?? SOL_MINT;
  const originalBase = BigInt(inputEntries[0]?.[1] ?? '0');
  const inputDecimals = targetSimEv.decimalsByMint[inputMint] ?? (inputMint === SOL_MINT ? 9 : 6);

  if (decision.mode === 'SKIP' || decision.customInputAmountBase === '0') {
    return {
      ok: true,
      proposedBase: 0n,
      inputMint,
      inputDecimals,
      originalBase,
      mod: {
        targetEventId: targetSimEv.id,
        modificationType: 'SKIP',
        note: 'Skipped this swap in your alternate timeline.',
      },
    };
  }

  if (decision.replacementOutMint) {
    return {
      ok: true,
      proposedBase: originalBase,
      inputMint,
      inputDecimals,
      originalBase,
      mod: {
        targetEventId: targetSimEv.id,
        modificationType: 'REPLACE_SWAP',
        replacementOutMint: decision.replacementOutMint,
        replacementOutAmountBase: decision.replacementOutAmountBase,
        delayToSlot: decision.delayToSlot,
        delayToBlockTime: decision.delayToBlockTime,
      },
    };
  }

  let proposedBase = originalBase;
  if (decision.mode === 'SCALE_50') {
    proposedBase = originalBase / 2n;
  } else if (decision.customInputAmountBase !== undefined) {
    if (!/^\d+$/.test(decision.customInputAmountBase)) {
      return { ok: false, error: 'Invalid base-unit integer amount.' };
    }
    proposedBase = BigInt(decision.customInputAmountBase);
  } else if (decision.amountInput !== undefined) {
    const parsedAmt = parseDecimalToBaseUnits(decision.amountInput, inputDecimals);
    if (!parsedAmt.ok) return { ok: false, error: parsedAmt.error };
    proposedBase = parsedAmt.baseUnits;
  }

  const sym = KNOWN_MINT_SYMS[inputMint] ?? `${inputMint.slice(0, 4)}…`;
  const qtyHuman = formatBaseUnitsExact(proposedBase, inputDecimals);
  return {
    ok: true,
    proposedBase,
    inputMint,
    inputDecimals,
    originalBase,
    mod: {
      targetEventId: targetSimEv.id,
      modificationType: 'SCALE_INPUT',
      customInputAmountBase: proposedBase.toString(),
      percentageBasis: decision.percentageBasis,
      percentageValue: decision.percentageValue,
      delayToSlot: decision.delayToSlot,
      delayToBlockTime: decision.delayToBlockTime,
      stopAfterEvent: decision.stopAfterEvent,
      note:
        proposedBase === originalBase
          ? `Replayed original ${qtyHuman} ${sym} trade (100%).`
          : `Set trade input to ${qtyHuman} ${sym}.`,
    },
  };
}

function canAccessForkOperation(
  op: { userId: string | null; guestSessionId: string | null },
  caller: CallerIdentity
): boolean {
  if (op.userId) return caller.userId === op.userId;
  if (op.guestSessionId) return caller.guestSessionId === op.guestSessionId;
  return false;
}

const activeForkOperations = new Map<string, { cancelled: boolean }>();

async function runForkOperation(operationId: string): Promise<void> {
  const token = { cancelled: false };
  activeForkOperations.set(operationId, token);

  const isCancelled = async (): Promise<boolean> => {
    if (token.cancelled) return true;
    const latest = await prisma.forkOperation.findUnique({
      where: { id: operationId },
      select: { status: true },
    });
    if (!latest || latest.status === 'CANCELLED') {
      token.cancelled = true;
      return true;
    }
    return false;
  };

  try {
    const op = await prisma.forkOperation.findUnique({ where: { id: operationId } });
    if (!op || op.status === 'CANCELLED' || op.status === 'SUCCEEDED') return;

    await prisma.forkOperation.update({
      where: { id: operationId },
      data: { status: 'RUNNING', stage: 'CHECKING_WINDOW' },
    });

    const wallet = await prisma.wallet.findUnique({
      where: { address_network: { address: op.walletAddress, network: op.network } },
    });
    if (!wallet) {
      await prisma.forkOperation.update({
        where: { id: operationId },
        data: {
          status: 'FAILED',
          stage: 'FAILED',
          errorCode: 'WALLET_NOT_LOADED',
          errorMessage: 'Wallet history not loaded on server yet. Load wallet history first.',
          retryable: true,
          completedAt: new Date(),
        },
      });
      return;
    }

    if (await isCancelled()) return;

    const checkpoint = await prisma.ledgerCheckpoint.findFirst({
      where: { walletId: wallet.id },
      orderBy: { createdAt: 'desc' },
    });

    const windowSigs = Array.isArray(op.windowSignaturesJson)
      ? (op.windowSignaturesJson as string[])
      : [];
    const sigSet = Array.from(new Set([...windowSigs, op.selectedSignature]));

    const cachedTxs = await prisma.historicalTransaction.findMany({
      where: {
        walletId: wallet.id,
        ...(sigSet.length > 0 ? { signature: { in: sigSet } } : {}),
      },
      orderBy: [{ slot: 'asc' }, { txIndex: 'asc' }],
    });

    const rawTxList = cachedTxs.map(
      (r) => r.rawJson as unknown as Parameters<typeof resolveForkStartingState>[0]['initialTransactions'][number]
    );

    const resolved = await resolveForkStartingState({
      walletAddress: op.walletAddress,
      initialTransactions: rawTxList,
      targetSignature: op.selectedSignature,
      targetEventIdentity: op.selectedEventIdentity ?? undefined,
      knownCheckpointBalances: (checkpoint?.balancesJson as Record<string, string> | null) ?? null,
      knownCheckpointSlot: checkpoint ? Number(checkpoint.slot) : null,
      archivalProvider: solanaProviders.archival,
      fallbackProvider: solanaProviders.fallbackArchival,
      registry: protocolRegistry,
      onProgress: async (info) => {
        if (token.cancelled) return;
        await prisma.forkOperation
          .update({
            where: { id: operationId },
            data: {
              stage: info.stage,
              pagesChecked: info.pagesChecked,
              txCount: info.txCount,
            },
          })
          .catch(() => {});
      },
    });

    if (await isCancelled()) return;

    if (!resolved.ok || !resolved.selectedEvent) {
      const code = resolved.errorCode ?? 'INSUFFICIENT_HISTORY';
      await prisma.forkOperation.update({
        where: { id: operationId },
        data: {
          status: 'FAILED',
          stage: 'FAILED',
          errorCode: code,
          errorMessage:
            resolved.errorMessage ?? 'Could not establish a verified starting balance for this trade.',
          missingMintsJson: resolved.missingMints ?? [],
          pagesChecked: resolved.coveredWindow.backfillPagesFetched,
          txCount: resolved.coveredWindow.txCount,
          retryable: code === 'PROVIDER_TRANSIENT_ERROR' || code === 'INSUFFICIENT_HISTORY',
          completedAt: new Date(),
        },
      });
      return;
    }

    await prisma.forkOperation.update({
      where: { id: operationId },
      data: {
        stage: 'SIMULATING',
        pagesChecked: resolved.coveredWindow.backfillPagesFetched,
        txCount: resolved.coveredWindow.txCount,
      },
    });

    const baselineEventsSim: TimelineActionEvent[] = resolved.events.map((ev, idx) => ({
      id: `base-ev-${idx}`,
      eventIdentity: ev.eventIdentity,
      sequenceIndex: idx,
      slot: ev.slot,
      blockTime: ev.blockTime,
      signature: ev.signature,
      succeeded: ev.succeeded,
      feePayer: ev.feePayer ?? undefined,
      actionType: ev.actionType,
      protocolSlug: ev.protocolSlug,
      isExternalFlow: ev.actionType.startsWith('EXTERNAL_'),
      inputs: ev.inputs,
      outputs: ev.outputs,
      feeLamports: ev.feeLamports.toString(),
      decimalsByMint: ev.decimalsByMint,
      notes: ev.notes,
    }));

    const targetIdx = resolved.events.findIndex(
      (e) => e.eventIdentity === resolved.selectedEvent!.eventIdentity
    );
    if (targetIdx < 0) {
      await prisma.forkOperation.update({
        where: { id: operationId },
        data: {
          status: 'FAILED',
          stage: 'FAILED',
          errorCode: 'EVENT_NOT_FOUND',
          errorMessage: 'Selected event not found in resolved timeline.',
          retryable: false,
          completedAt: new Date(),
        },
      });
      return;
    }
    const targetSimEv = baselineEventsSim[targetIdx]!;
    const decisionPayload = ((op as Record<string, unknown>).decisionPayloadJson as DecisionPayload | null) ?? {
      mode: op.mode === 'SKIP' ? 'SKIP' : 'SCALE_50',
    };

    const built = buildModificationForDecision(targetSimEv, decisionPayload);
    if (!built.ok) {
      await prisma.forkOperation.update({
        where: { id: operationId },
        data: {
          status: 'FAILED',
          stage: 'FAILED',
          errorCode: 'INVALID_AMOUNT',
          errorMessage: built.error,
          retryable: false,
          completedAt: new Date(),
        },
      });
      return;
    }

    const simOutput = runCounterfactualSimulation({
      walletAddress: op.walletAddress,
      network: op.network,
      initialBalances: resolved.startingBalances,
      baselineEvents: baselineEventsSim,
      modifications: [built.mod],
      continuationPolicy: op.continuationPolicy as
        | 'STRICT_REPLAY'
        | 'PROPORTIONAL_REPLAY'
        | 'INTENT_BASED_REPLAY'
        | 'HOLD_AFTER_FORK'
        | 'MANUAL_TIMELINE',
      verifiedHistoricalExecution: false,
      isIllustrative: false,
    });

    if (await isCancelled()) return;

    await prisma.forkOperation.update({
      where: { id: operationId },
      data: { stage: 'PERSISTING' },
    });

    const branchName = derivePlainBranchName({
      mode: decisionPayload.mode,
      inputMint: built.inputMint,
      inputDecimals: built.inputDecimals,
      proposedBase: built.proposedBase,
      originalBase: built.originalBase,
      percentageBasis: decisionPayload.percentageBasis,
      percentageValue: decisionPayload.percentageValue,
      explicitName: op.name ?? undefined,
    });

    const persisted = await prisma.$transaction(
      async (tx) => {
        const universe = await tx.universe.create({
          data: {
            userId: op.userId,
            guestSessionId: op.userId ? null : op.guestSessionId,
            walletId: wallet.id,
            name:
              op.name ??
              `Wallet ${op.walletAddress.slice(0, 4)}…${op.walletAddress.slice(-4)} Timeline`,
            description: `Scoped timeline (${resolved.startingStateSource}, ${resolved.coveredWindow.txCount} txs).`,
            isPublic: false,
            isIllustrative: false,
          },
        });

        const baselineBranch = await tx.universeBranch.create({
          data: {
            universeId: universe.id,
            name: 'What actually happened',
            initialBalancesJson: resolved.startingBalances,
            continuationPolicy: ContinuationPolicy.STRICT_REPLAY,
            evidenceLevel: EvidenceLevel.VERIFIED_HISTORICAL_STATE,
            isBaseline: true,
          },
        });

        await tx.timelineEvent.createMany({
          data: resolved.events.map((ev, i) => ({
            branchId: baselineBranch.id,
            sequenceIndex: i,
            slot: BigInt(ev.slot),
            blockTime: ev.blockTime ? new Date(ev.blockTime * 1000) : null,
            originalSignature: ev.signature,
            eventIdentity: ev.eventIdentity,
            actionType: ev.actionType,
            protocolSlug: ev.protocolSlug,
            status: ev.succeeded ? 'EXECUTED' : 'FAILED_ONCHAIN',
            evidenceLevel: EvidenceLevel.VERIFIED_HISTORICAL_STATE,
            inputAssetsJson: ev.inputs,
            outputAssetsJson: ev.outputs,
            decimalsByMintJson: ev.decimalsByMint,
            feeLamports: ev.feeLamports,
            notes: ev.notes,
          })),
        });

        const { branch } = await persistSimulatedBranch({
          tx,
          universeId: universe.id,
          parentBranchId: baselineBranch.id,
          branchName,
          forkSlot: BigInt(resolved.selectedEvent!.slot),
          forkSignature: resolved.selectedEvent!.signature,
          forkEventIdentity: resolved.selectedEvent!.eventIdentity,
          idempotencyKey: op.operationKey,
          initialBalancesJson: resolved.startingBalances,
          continuationPolicy: op.continuationPolicy as ContinuationPolicy,
          baselineEvents: baselineEventsSim,
          simOutput,
          extraAssumptions: [
            `Starting state source: ${resolved.startingStateSource} (slots ${resolved.coveredWindow.earliestSlot ?? '?'}–${resolved.coveredWindow.latestSlot ?? '?'}, ${resolved.coveredWindow.backfillPagesFetched} backfill page(s)).`,
          ],
        });

        return { universeId: universe.id, branchId: branch.id };
      },
      { maxWait: 10_000, timeout: 30_000 }
    );

    if (await isCancelled()) return;

    if (simOutput.pausedConflict) {
      await prisma.forkOperation.update({
        where: { id: operationId },
        data: {
          status: 'PAUSED',
          stage: 'PAUSED_CONFLICT',
          pausedConflictJson: simOutput.pausedConflict as unknown as object,
          resultUniverseId: persisted.universeId,
          resultBranchId: persisted.branchId,
        } as Record<string, unknown>,
      });
      return;
    }

    await prisma.forkOperation.update({
      where: { id: operationId },
      data: {
        status: 'SUCCEEDED',
        stage: 'COMPLETED',
        pausedConflictJson: null,
        resultUniverseId: persisted.universeId,
        resultBranchId: persisted.branchId,
        completedAt: new Date(),
      } as Record<string, unknown>,
    });
  } catch (err) {
    await prisma.forkOperation
      .update({
        where: { id: operationId },
        data: {
          status: 'FAILED',
          stage: 'FAILED',
          errorCode: 'INTERNAL_ERROR',
          errorMessage: err instanceof Error ? err.message : String(err),
          retryable: true,
          completedAt: new Date(),
        },
      })
      .catch(() => {});
  } finally {
    activeForkOperations.delete(operationId);
  }
}

app.post('/api/v1/decisions/preview', async (c) => {
  const caller = await getCallerIdentity(c);
  const body = await c.req.json();
  const parsed = z
    .object({
      event: z.object({
        id: z.string(),
        eventIdentity: z.string().optional(),
        sequenceIndex: z.number(),
        slot: z.number(),
        blockTime: z.number().nullable(),
        actionType: z.string(),
        protocolSlug: z.string(),
        isExternalFlow: z.boolean().default(false),
        inputs: z.record(z.string()),
        outputs: z.record(z.string()),
        feeLamports: z.string(),
        decimalsByMint: z.record(z.number()),
        poolContext: z
          .object({
            reserveInBase: z.string(),
            reserveOutBase: z.string(),
            feeBps: z.number(),
          })
          .optional(),
      }),
      balancesBeforeEvent: z.record(z.string()),
      walletAddress: z.string().optional(),
      selectedSignature: z.string().optional(),
      universeId: z.string().optional(),
      parentBranchId: z.string().optional(),
      amountInput: z.string().optional(),
      percentageValue: z.string().optional(),
      percentageBasis: z.enum(['ORIGINAL_TRADE', 'TOTAL_HOLDINGS']).optional(),
      customInputAmountBase: z.string().optional(),
      mode: z.enum(['SKIP', 'SCALE_50', 'CUSTOM', 'UNCHANGED']).optional(),
      holdingsVerified: z.boolean().optional(),
      holdingsMissingReason: z.string().optional(),
      hasInterveningEvents: z.boolean().optional(),
      hasVerifiedDelayedQuote: z.boolean().optional(),
      hasVerifiedAlternativeRoute: z.boolean().optional(),
      requestKey: z.string().optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid preview payload', details: parsed.error.flatten() }, 400);
  }

  // Resolve verified token decimals from DB Token table + VERIFIED_MAINNET_DECIMALS
  const allMints = Array.from(
    new Set([
      SOL_MINT,
      ...Object.keys(parsed.data.event.inputs),
      ...Object.keys(parsed.data.event.outputs),
    ])
  );
  const tokenRows = await prisma.token.findMany({
    where: { mintAddress: { in: allMints } },
    select: { mintAddress: true, decimals: true },
  });
  const mergedDecimals: Record<string, number> = {
    ...VERIFIED_MAINNET_DECIMALS,
    ...parsed.data.event.decimalsByMint,
  };
  for (const row of tokenRows) {
    mergedDecimals[row.mintAddress] = row.decimals;
  }

  // Fail closed: never trust client-supplied holdingsVerified or balancesBeforeEvent
  let authBalances: Record<string, string> = {};
  let authHoldingsVerified = false;
  let authHoldingsReason: string | undefined =
    'Historical holdings could not be verified on the server for this decision.';
  const primaryInMint = Object.keys(parsed.data.event.inputs)[0] ?? SOL_MINT;

  // Authoritative server-side historical holdings resolution when wallet+sig or universe+branch are supplied
  if (parsed.data.walletAddress && parsed.data.selectedSignature) {
    const walletRow = await prisma.wallet.findUnique({
      where: { address_network: { address: parsed.data.walletAddress, network: 'mainnet-beta' } },
    });
    if (!walletRow) {
      authHoldingsReason =
        'Wallet history is not indexed on the server; % of holdings is unavailable.';
    } else {
      const txRow = await prisma.historicalTransaction.findUnique({
        where: {
          walletId_signature: { walletId: walletRow.id, signature: parsed.data.selectedSignature },
        },
      });
      if (!txRow?.rawJson) {
        authHoldingsReason =
          'Transaction raw evidence is unavailable on the server; % of holdings is unavailable.';
      } else {
        const resolved = resolveBalancesBeforeInstruction({
          walletAddress: parsed.data.walletAddress,
          tx: txRow.rawJson as unknown as Parameters<
            typeof resolveBalancesBeforeInstruction
          >[0]['tx'],
          targetEventIdentity: parsed.data.event.eventIdentity,
          registry: protocolRegistry,
        });
        authBalances = resolved.balances;
        authHoldingsVerified = Boolean(resolved.totalHoldingsVerifiedByMint[primaryInMint]);
        if (!authHoldingsVerified) {
          authHoldingsReason =
            resolved.missingReasonByMint[primaryInMint] ??
            'Historical total holdings before this instruction could not be verified across all wallet token accounts.';
        }
      }
    }
  } else if (parsed.data.universeId && parsed.data.parentBranchId) {
    const uni = await prisma.universe.findUnique({
      where: { id: parsed.data.universeId },
      include: {
        branches: {
          where: { id: parsed.data.parentBranchId },
          include: { events: { orderBy: { sequenceIndex: 'asc' } } },
        },
      },
    });
    const branch = uni?.branches?.[0];
    if (!uni) {
      authHoldingsReason = 'Universe was not found on the server; % of holdings is unavailable.';
    } else if (!canReadUniverse(uni, caller)) {
      authHoldingsReason =
        'You do not have access to verify historical holdings on this branch.';
    } else if (!branch) {
      authHoldingsReason = 'Parent branch was not found on this universe.';
    } else {
      const targetEv =
        (parsed.data.event.eventIdentity
          ? branch.events.find((e) => e.eventIdentity === parsed.data.event.eventIdentity)
          : undefined) ??
        branch.events.find((e) => e.id === parsed.data.event.id) ??
        branch.events.find((e) => e.sequenceIndex === parsed.data.event.sequenceIndex);
      const initBals = (branch.initialBalancesJson as Record<string, string> | null) ?? {};
      if (!targetEv) {
        authHoldingsReason = 'Selected event was not found on the parent branch.';
      } else if (Object.keys(initBals).length === 0 && !uni.isIllustrative) {
        authHoldingsReason =
          'Opening balance snapshot is missing for this branch; % of holdings is unavailable.';
      } else {
        const balMap: Record<string, bigint> = {};
        for (const [m, v] of Object.entries(initBals)) balMap[m] = BigInt(v || '0');
        for (const ev of branch.events) {
          if (ev.sequenceIndex >= targetEv.sequenceIndex) break;
          if (ev.status === 'EXECUTED' || ev.status === 'MODIFIED' || ev.status === 'SCALED') {
            for (const [m, a] of Object.entries((ev.inputAssetsJson as Record<string, string>) ?? {})) {
              balMap[m] = (balMap[m] ?? 0n) - BigInt(a || '0');
            }
            for (const [m, a] of Object.entries((ev.outputAssetsJson as Record<string, string>) ?? {})) {
              balMap[m] = (balMap[m] ?? 0n) + BigInt(a || '0');
            }
          }
          balMap[SOL_MINT] = (balMap[SOL_MINT] ?? 0n) - ev.feeLamports;
        }
        authBalances = Object.fromEntries(
          Object.entries(balMap)
            .filter(([, v]) => v > 0n)
            .map(([m, v]) => [m, v.toString()])
        );
        authHoldingsVerified = primaryInMint in authBalances;
        if (!authHoldingsVerified) {
          authHoldingsReason =
            'No verified historical balance for this asset before the selected event.';
        }
      }
    }
  }

  const preview = previewForkDecision({
    ...parsed.data,
    event: {
      ...parsed.data.event,
      decimalsByMint: mergedDecimals,
    },
    balancesBeforeEvent: authBalances,
    holdingsVerified: authHoldingsVerified,
    holdingsMissingReason: authHoldingsReason,
  });
  return c.json(toJsonSafe({ preview }), 200);
});

app.post('/api/v1/fork-operations', async (c) => {
  const caller = await getCallerIdentity(c);
  const body = await c.req.json();
  const parsed = z
    .object({
      operationKey: z.string().min(4).max(256).optional(),
      walletAddress: z.string().min(32).max(64),
      selectedSignature: z.string().min(10),
      selectedEventIdentity: z.string().optional(),
      mode: z.enum(['SKIP', 'SCALE_50', 'CUSTOM', 'UNCHANGED']).default('CUSTOM'),
      customInputAmountBase: z.string().optional(),
      amountInput: z.string().optional(),
      percentageBasis: z.enum(['ORIGINAL_TRADE', 'TOTAL_HOLDINGS']).optional(),
      percentageValue: z.string().optional(),
      delayToSlot: z.number().int().optional(),
      delayToBlockTime: z.number().int().optional(),
      replacementOutMint: z.string().optional(),
      replacementOutAmountBase: z.string().optional(),
      stopAfterEvent: z.boolean().optional(),
      continuationPolicy: z.enum([
        'STRICT_REPLAY',
        'PROPORTIONAL_REPLAY',
        'INTENT_BASED_REPLAY',
        'HOLD_AFTER_FORK',
        'MANUAL_TIMELINE',
      ]),
      windowSignatures: z.array(z.string()).max(500).optional(),
      name: z.string().min(1).max(120).optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid fork operation payload', details: parsed.error.flatten() }, 400);
  }

  const ownerScope = caller.userId ?? caller.guestSessionId ?? 'anon';
  const computedKey =
    parsed.data.operationKey ??
    computeDecisionFingerprint({
      ownerScope,
      walletAddress: parsed.data.walletAddress,
      network: 'mainnet-beta',
      eventIdentity: parsed.data.selectedEventIdentity ?? parsed.data.selectedSignature,
      normalizedAmountBase: parsed.data.customInputAmountBase ?? parsed.data.amountInput ?? parsed.data.mode,
      percentageBasis: parsed.data.percentageBasis ?? null,
      replacementOutMint: parsed.data.replacementOutMint ?? null,
      delayToSlot: parsed.data.delayToSlot ?? null,
      continuationPolicy: parsed.data.continuationPolicy,
    });

  const existing = await prisma.forkOperation.findUnique({
    where: { operationKey: computedKey },
  });
  if (existing) {
    if (!canAccessForkOperation(existing, caller)) {
      return c.json({ error: 'Forbidden' }, 403);
    }
    return c.json(toJsonSafe({ operation: existing, deduplicated: true }), 200);
  }

  const decisionPayload: DecisionPayload = {
    mode: parsed.data.mode,
    customInputAmountBase: parsed.data.customInputAmountBase,
    amountInput: parsed.data.amountInput,
    percentageBasis: parsed.data.percentageBasis,
    percentageValue: parsed.data.percentageValue,
    delayToSlot: parsed.data.delayToSlot,
    delayToBlockTime: parsed.data.delayToBlockTime,
    replacementOutMint: parsed.data.replacementOutMint,
    replacementOutAmountBase: parsed.data.replacementOutAmountBase,
    stopAfterEvent: parsed.data.stopAfterEvent,
  };

  const created = await prisma.forkOperation.create({
    data: {
      operationKey: computedKey,
      userId: caller.userId,
      guestSessionId: caller.userId ? null : caller.guestSessionId,
      walletAddress: parsed.data.walletAddress,
      network: 'mainnet-beta',
      selectedSignature: parsed.data.selectedSignature,
      selectedEventIdentity: parsed.data.selectedEventIdentity ?? null,
      mode: parsed.data.mode,
      continuationPolicy: parsed.data.continuationPolicy,
      windowSignaturesJson: parsed.data.windowSignatures ?? [],
      decisionPayloadJson: decisionPayload as unknown as object,
      name: parsed.data.name ?? null,
      status: 'PENDING',
      stage: 'CHECKING_WINDOW',
      startedAt: new Date(),
    } as Parameters<typeof prisma.forkOperation.create>[0]['data'],
  });

  void runForkOperation(created.id);

  return c.json(toJsonSafe({ operation: created, deduplicated: false }), 202);
});

app.get('/api/v1/fork-operations/:id', async (c) => {
  const caller = await getCallerIdentity(c);
  const op = await prisma.forkOperation.findUnique({
    where: { id: c.req.param('id') },
  });
  if (!op) {
    return c.json({ error: 'Fork operation not found' }, 404);
  }
  if (!canAccessForkOperation(op, caller)) {
    return c.json({ error: 'Forbidden' }, 403);
  }
  return c.json(toJsonSafe({ operation: op }), 200);
});

app.post('/api/v1/fork-operations/:id/retry', async (c) => {
  const caller = await getCallerIdentity(c);
  const op = await prisma.forkOperation.findUnique({
    where: { id: c.req.param('id') },
  });
  if (!op) {
    return c.json({ error: 'Fork operation not found' }, 404);
  }
  if (!canAccessForkOperation(op, caller)) {
    return c.json({ error: 'Forbidden' }, 403);
  }
  if (op.status === 'SUCCEEDED' || op.status === 'RUNNING') {
    return c.json(toJsonSafe({ operation: op }), 200);
  }

  const updated = await prisma.forkOperation.update({
    where: { id: op.id },
    data: {
      status: 'PENDING',
      stage: 'CHECKING_WINDOW',
      errorCode: null,
      errorMessage: null,
      missingMintsJson: [],
      pagesChecked: 0,
      startedAt: new Date(),
      completedAt: null,
    },
  });

  void runForkOperation(updated.id);
  return c.json(toJsonSafe({ operation: updated }), 202);
});

app.post('/api/v1/fork-operations/:id/cancel', async (c) => {
  const caller = await getCallerIdentity(c);
  const op = await prisma.forkOperation.findUnique({
    where: { id: c.req.param('id') },
  });
  if (!op) {
    return c.json({ error: 'Fork operation not found' }, 404);
  }
  if (!canAccessForkOperation(op, caller)) {
    return c.json({ error: 'Forbidden' }, 403);
  }
  if (op.status === 'SUCCEEDED' || op.status === 'FAILED' || op.status === 'CANCELLED') {
    return c.json(toJsonSafe({ operation: op }), 200);
  }

  const active = activeForkOperations.get(op.id);
  if (active) active.cancelled = true;

  const updated = await prisma.forkOperation.update({
    where: { id: op.id },
    data: {
      status: 'CANCELLED',
      stage: 'CANCELLED',
      completedAt: new Date(),
    },
  });
  return c.json(toJsonSafe({ operation: updated }), 200);
});

app.post('/api/v1/fork-operations/:id/resolve', async (c) => {
  const caller = await getCallerIdentity(c);
  const op = await prisma.forkOperation.findUnique({
    where: { id: c.req.param('id') },
  });
  if (!op) return c.json({ error: 'Fork operation not found' }, 404);
  if (!canAccessForkOperation(op, caller)) return c.json({ error: 'Forbidden' }, 403);
  if (!op.resultUniverseId || !op.resultBranchId) {
    return c.json({ error: 'Operation has no paused branch to resolve.' }, 400);
  }

  const body = await c.req.json();
  const parsed = z
    .object({
      resolutionAction: z.enum([
        'SELL_AVAILABLE',
        'CUSTOM_AMOUNT',
        'SKIP_EVENT',
        'STOP_AND_COMPARE',
      ]),
      customAmountInput: z.string().optional(),
      customInputAmountBase: z.string().optional(),
      operationKey: z.string().min(4).max(256).optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid conflict resolution payload', details: parsed.error.flatten() }, 400);
  }

  const conflict = (op as Record<string, unknown>).pausedConflictJson as PausedConflictInfo | null;
  if (!conflict) {
    return c.json({ error: 'This operation is not paused on a downstream conflict.' }, 400);
  }

  const universe = await prisma.universe.findUnique({
    where: { id: op.resultUniverseId },
    include: {
      branches: {
        include: {
          events: { orderBy: { sequenceIndex: 'asc' } },
          simulationRuns: { orderBy: { createdAt: 'desc' }, take: 1, include: { manifest: true } },
        },
      },
    },
  });
  if (!universe) return c.json({ error: 'Universe not found' }, 404);

  const baselineBranch = universe.branches.find((b) => b.isBaseline);
  const parentBranch = universe.branches.find((b) => b.id === op.resultBranchId);
  if (!baselineBranch || !parentBranch) {
    return c.json({ error: 'Paused parent branch not found' }, 404);
  }

  const baselineEventsSim: TimelineActionEvent[] = baselineBranch.events.map((e) => ({
    id: e.id,
    eventIdentity: e.eventIdentity ?? undefined,
    sequenceIndex: e.sequenceIndex,
    slot: Number(e.slot),
    blockTime: e.blockTime ? Math.floor(e.blockTime.getTime() / 1000) : null,
    signature: e.originalSignature ?? undefined,
    succeeded: e.status !== 'FAILED_ONCHAIN',
    actionType: e.actionType,
    protocolSlug: e.protocolSlug ?? 'unknown-program',
    isExternalFlow: e.actionType.startsWith('EXTERNAL_'),
    inputs: (e.inputAssetsJson as Record<string, string>) ?? {},
    outputs: (e.outputAssetsJson as Record<string, string>) ?? {},
    feeLamports: e.feeLamports.toString(),
    decimalsByMint: (e.decimalsByMintJson as Record<string, number>) ?? { [SOL_MINT]: 9 },
    notes: e.notes ?? undefined,
  }));

  const targetBaselineEv =
    baselineEventsSim.find((e) => e.sequenceIndex === conflict.sequenceIndex) ??
    baselineEventsSim.find((e) => e.eventIdentity === conflict.eventIdentity);
  if (!targetBaselineEv) {
    return c.json({ error: 'Conflicting event not found in baseline.' }, 400);
  }

  // Carry forward prior branch modifications from manifest with stable identity resolution
  const prevMods = Array.isArray(parentBranch.simulationRuns[0]?.manifest?.modifiedEventsJson)
    ? (parentBranch.simulationRuns[0]!.manifest!.modifiedEventsJson as unknown as ForkModification[])
    : [];
  const prevModsMap = new Map<string, ForkModification>();
  for (const m of prevMods) {
    const resolved = resolveModificationTargetEvent(m, baselineEventsSim, {
      forkEventIdentity: parentBranch.forkEventIdentity,
      forkSignature: parentBranch.forkSignature,
      events: parentBranch.events,
    });
    if (resolved.ambiguous || !resolved.ev) {
      return c.json(
        {
          error:
            'Unable to unambiguously resolve prior branch decision event on this timeline.',
          code: 'AMBIGUOUS_PRIOR_MODIFICATION',
        },
        422
      );
    }
    prevModsMap.set(resolved.ev.id, {
      ...m,
      targetEventId: resolved.ev.id,
      targetEventIdentity: resolved.ev.eventIdentity,
      targetSequenceIndex: resolved.ev.sequenceIndex,
      targetSignature: resolved.ev.signature,
    });
  }

  let newMod: ForkModification;
  let childBranchName = 'Resolved Conflict';
  const missingSym = KNOWN_MINT_SYMS[conflict.missingMint] ?? `${conflict.missingMint.slice(0, 4)}…`;

  if (parsed.data.resolutionAction === 'SKIP_EVENT') {
    newMod = {
      targetEventId: targetBaselineEv.id,
      targetEventIdentity: targetBaselineEv.eventIdentity,
      targetSequenceIndex: targetBaselineEv.sequenceIndex,
      targetSignature: targetBaselineEv.signature,
      modificationType: 'SKIP',
      note: 'Skipped this later trade after earlier fork.',
    };
    childBranchName = 'Skipped later trade';
  } else if (parsed.data.resolutionAction === 'STOP_AND_COMPARE') {
    newMod = {
      targetEventId: targetBaselineEv.id,
      targetEventIdentity: targetBaselineEv.eventIdentity,
      targetSequenceIndex: targetBaselineEv.sequenceIndex,
      targetSignature: targetBaselineEv.signature,
      modificationType: 'SCALE_INPUT',
      stopAfterEvent: true,
      note: `Stopped timeline before Step #${conflict.sequenceIndex + 1} for side-by-side comparison.`,
    };
    childBranchName = `Stopped at Step #${conflict.sequenceIndex + 1}`;
  } else {
    let amtBase = BigInt(conflict.availableAfterFeesBase);
    if (parsed.data.resolutionAction === 'CUSTOM_AMOUNT') {
      if (parsed.data.customInputAmountBase) {
        amtBase = BigInt(parsed.data.customInputAmountBase);
      } else if (parsed.data.customAmountInput) {
        const parsedAmt = parseDecimalToBaseUnits(parsed.data.customAmountInput, conflict.decimals);
        if (!parsedAmt.ok) return c.json({ error: parsedAmt.error }, 400);
        amtBase = parsedAmt.baseUnits;
      } else {
        return c.json({ error: 'Enter a custom amount.' }, 400);
      }
      if (amtBase > BigInt(conflict.availableAfterFeesBase)) {
        return c.json(
          {
            error: `Amount exceeds available ${formatBaseUnitsExact(BigInt(conflict.availableAfterFeesBase), conflict.decimals)} ${missingSym} after fees.`,
          },
          400
        );
      }
    }
    if (amtBase <= 0n) {
      return c.json({ error: 'Available amount after fees is zero; skip or stop instead.' }, 400);
    }
    const qtyHuman = formatBaseUnitsExact(amtBase, conflict.decimals);
    newMod = {
      targetEventId: targetBaselineEv.id,
      targetEventIdentity: targetBaselineEv.eventIdentity,
      targetSequenceIndex: targetBaselineEv.sequenceIndex,
      targetSignature: targetBaselineEv.signature,
      modificationType: 'SCALE_INPUT',
      customInputAmountBase: amtBase.toString(),
      note: `Used available ${qtyHuman} ${missingSym} at Step #${conflict.sequenceIndex + 1}.`,
    };
    childBranchName =
      parsed.data.resolutionAction === 'SELL_AVAILABLE'
        ? `Sold available ${qtyHuman} ${missingSym}`
        : `Used ${qtyHuman} ${missingSym}`;
  }

  prevModsMap.set(targetBaselineEv.id, newMod);
  const allMods = Array.from(prevModsMap.values());
  const childIdemKey =
    parsed.data.operationKey ??
    computeDecisionFingerprint({
      walletAddress: op.walletAddress,
      network: op.network,
      parentBranchId: parentBranch.id,
      eventIdentity: targetBaselineEv.eventIdentity ?? targetBaselineEv.id,
      normalizedAmountBase: newMod.customInputAmountBase ?? parsed.data.resolutionAction,
      continuationPolicy: 'MANUAL_TIMELINE',
    });

  // Deduplicate child branch if already saved
  const existingChild = await prisma.universeBranch.findUnique({
    where: { idempotencyKey: childIdemKey },
  });
  if (existingChild) {
    return c.json(
      toJsonSafe({
        operation: op,
        universeId: universe.id,
        branchId: existingChild.id,
        branch: existingChild,
        pausedConflict: null,
        deduplicated: true,
      }),
      200
    );
  }

  const simOutput = runCounterfactualSimulation({
    walletAddress: op.walletAddress,
    network: op.network,
    initialBalances: (baselineBranch.initialBalancesJson as Record<string, string> | null) ?? {},
    baselineEvents: baselineEventsSim,
    modifications: allMods,
    continuationPolicy: 'MANUAL_TIMELINE',
    verifiedHistoricalExecution: false,
    isIllustrative: universe.isIllustrative,
  });

  const persistedChild = await prisma.$transaction(async (tx) => {
    const { branch } = await persistSimulatedBranch({
      tx,
      universeId: universe.id,
      parentBranchId: parentBranch.id,
      branchName: childBranchName,
      forkSlot: BigInt(targetBaselineEv.slot),
      forkSignature: targetBaselineEv.signature ?? null,
      forkEventIdentity: targetBaselineEv.eventIdentity ?? null,
      idempotencyKey: childIdemKey,
      initialBalancesJson: baselineBranch.initialBalancesJson,
      continuationPolicy: ContinuationPolicy.MANUAL_TIMELINE,
      baselineEvents: baselineEventsSim,
      simOutput,
    });
    return branch;
  });

  const nextOp = await prisma.forkOperation.update({
    where: { id: op.id },
    data: (simOutput.pausedConflict
      ? {
          status: 'PAUSED',
          stage: 'PAUSED_CONFLICT',
          pausedConflictJson: simOutput.pausedConflict as unknown as object,
          resultBranchId: persistedChild.id,
        }
      : {
          status: 'SUCCEEDED',
          stage: 'COMPLETED',
          pausedConflictJson: null,
          resultBranchId: persistedChild.id,
          completedAt: new Date(),
        }) as Record<string, unknown>,
  });

  return c.json(
    toJsonSafe({
      operation: nextOp,
      universeId: universe.id,
      branchId: persistedChild.id,
      branch: persistedChild,
      pausedConflict: simOutput.pausedConflict ?? null,
      stoppedEarlySequenceIndex: simOutput.stoppedEarlySequenceIndex ?? null,
      deduplicated: false,
    }),
    201
  );
});

/**
 * Idempotent one-click preparation + fork endpoint.
 * Resolves verified starting balances (from checkpoint, tx preBalances, or bounded automatic backfill),
 * reconciles the baseline, simulates the alternative fork, and returns the exact branch.
 */
app.post('/api/v1/universes/prepare-and-fork', async (c) => {
  const caller = await getCallerIdentity(c);
  const body = await c.req.json();
  const parsed = z
    .object({
      operationId: z.string().min(4).max(256),
      walletAddress: z.string().min(32).max(64),
      selectedSignature: z.string().min(10),
      selectedEventIdentity: z.string().optional(),
      mode: z.enum(['SKIP', 'SCALE_50']),
      continuationPolicy: z.enum([
        'STRICT_REPLAY',
        'PROPORTIONAL_REPLAY',
        'INTENT_BASED_REPLAY',
        'HOLD_AFTER_FORK',
      ]),
      windowSignatures: z.array(z.string()).max(500).optional(),
      name: z.string().min(1).max(120).optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid prepare-and-fork payload', details: parsed.error.flatten() }, 400);
  }

  // 1. Idempotency check across preparation + fork using operationId
  const existingBranch = await prisma.universeBranch.findUnique({
    where: { idempotencyKey: parsed.data.operationId },
    include: {
      universe: true,
      events: { orderBy: { sequenceIndex: 'asc' } },
      simulationRuns: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: { manifest: true, result: true, warnings: true },
      },
    },
  });
  if (existingBranch && canReadUniverse(existingBranch.universe, caller)) {
    return c.json(
      toJsonSafe({
        universeId: existingBranch.universeId,
        branchId: existingBranch.id,
        branch: existingBranch,
        deduplicated: true,
      }),
      200
    );
  }

  const wallet = await prisma.wallet.findUnique({
    where: { address_network: { address: parsed.data.walletAddress, network: 'mainnet-beta' } },
  });
  if (!wallet) {
    return c.json(
      { error: 'Wallet history not loaded on server yet. Load wallet history first.' },
      404
    );
  }

  const checkpoint = await prisma.ledgerCheckpoint.findFirst({
    where: { walletId: wallet.id },
    orderBy: { createdAt: 'desc' },
  });

  const sigSet = Array.from(
    new Set([...(parsed.data.windowSignatures ?? []), parsed.data.selectedSignature])
  );
  const cachedTxs = await prisma.historicalTransaction.findMany({
    where: {
      walletId: wallet.id,
      ...(sigSet.length > 0 ? { signature: { in: sigSet } } : {}),
    },
    orderBy: [{ slot: 'asc' }, { txIndex: 'asc' }],
  });

  const rawTxList = cachedTxs.map(
    (r) => r.rawJson as unknown as Parameters<typeof resolveForkStartingState>[0]['initialTransactions'][number]
  );

  const resolved = await resolveForkStartingState({
    walletAddress: parsed.data.walletAddress,
    initialTransactions: rawTxList,
    targetSignature: parsed.data.selectedSignature,
    targetEventIdentity: parsed.data.selectedEventIdentity,
    knownCheckpointBalances: (checkpoint?.balancesJson as Record<string, string> | null) ?? null,
    knownCheckpointSlot: checkpoint ? Number(checkpoint.slot) : null,
    archivalProvider: solanaProviders.archival,
    fallbackProvider: solanaProviders.fallbackArchival,
    registry: protocolRegistry,
  });

  if (!resolved.ok || !resolved.selectedEvent) {
    return c.json(
      {
        error:
          resolved.errorMessage ??
          'Could not establish a verified starting balance for this trade.',
        code: resolved.errorCode ?? 'INSUFFICIENT_HISTORY',
        missingMints: resolved.missingMints ?? [],
      },
      422
    );
  }

  const baselineEventsSim: TimelineActionEvent[] = resolved.events.map((ev, idx) => ({
    id: `base-ev-${idx}`,
    eventIdentity: ev.eventIdentity,
    sequenceIndex: idx,
    slot: ev.slot,
    blockTime: ev.blockTime,
    signature: ev.signature,
    succeeded: ev.succeeded,
    feePayer: ev.feePayer ?? undefined,
    actionType: ev.actionType,
    protocolSlug: ev.protocolSlug,
    isExternalFlow: ev.actionType.startsWith('EXTERNAL_'),
    inputs: ev.inputs,
    outputs: ev.outputs,
    feeLamports: ev.feeLamports.toString(),
    decimalsByMint: ev.decimalsByMint,
    notes: ev.notes,
  }));

  const targetIdx = resolved.events.findIndex(
    (e) => e.eventIdentity === resolved.selectedEvent!.eventIdentity
  );
  if (targetIdx < 0) {
    return c.json({ error: 'Selected event not found in resolved timeline.' }, 422);
  }
  const targetSimEv = baselineEventsSim[targetIdx]!;

  const simOutput = runCounterfactualSimulation({
    walletAddress: parsed.data.walletAddress,
    network: 'mainnet-beta',
    initialBalances: resolved.startingBalances,
    baselineEvents: baselineEventsSim,
    modifications: [
      parsed.data.mode === 'SKIP'
        ? {
            targetEventId: targetSimEv.id,
            modificationType: 'SKIP',
            note: 'Skipped this swap in your alternate timeline.',
          }
        : {
            targetEventId: targetSimEv.id,
            modificationType: 'SCALE_INPUT',
            scaleRatio: 0.5,
            note: 'Bought half (50% of original swap size).',
          },
    ],
    continuationPolicy: parsed.data.continuationPolicy,
    verifiedHistoricalExecution: false,
    isIllustrative: false,
  });

  const persisted = await prisma.$transaction(async (tx) => {
    const universe = await tx.universe.create({
      data: {
        userId: caller.userId,
        guestSessionId: caller.userId ? null : caller.guestSessionId,
        walletId: wallet.id,
        name:
          parsed.data.name ??
          `Wallet ${parsed.data.walletAddress.slice(0, 4)}…${parsed.data.walletAddress.slice(-4)} Timeline`,
        description: `Scoped timeline (${resolved.startingStateSource}, ${resolved.coveredWindow.txCount} txs).`,
        isPublic: false,
        isIllustrative: false,
      },
    });

    const baselineBranch = await tx.universeBranch.create({
      data: {
        universeId: universe.id,
        name: 'What actually happened',
        initialBalancesJson: resolved.startingBalances,
        continuationPolicy: ContinuationPolicy.STRICT_REPLAY,
        evidenceLevel: EvidenceLevel.VERIFIED_HISTORICAL_STATE,
        isBaseline: true,
      },
    });

    await tx.timelineEvent.createMany({
      data: resolved.events.map((ev, i) => ({
        branchId: baselineBranch.id,
        sequenceIndex: i,
        slot: BigInt(ev.slot),
        blockTime: ev.blockTime ? new Date(ev.blockTime * 1000) : null,
        originalSignature: ev.signature,
        eventIdentity: ev.eventIdentity,
        actionType: ev.actionType,
        protocolSlug: ev.protocolSlug,
        status: ev.succeeded ? 'EXECUTED' : 'FAILED_ONCHAIN',
        evidenceLevel: EvidenceLevel.VERIFIED_HISTORICAL_STATE,
        inputAssetsJson: ev.inputs,
        outputAssetsJson: ev.outputs,
        decimalsByMintJson: ev.decimalsByMint,
        feeLamports: ev.feeLamports,
        notes: ev.notes,
      })),
    });

    const { branch: forkBranch } = await persistSimulatedBranch({
      tx,
      universeId: universe.id,
      parentBranchId: baselineBranch.id,
      branchName: parsed.data.mode === 'SKIP' ? 'Skipped Swap' : 'Bought Half (50%)',
      forkSlot: BigInt(resolved.selectedEvent!.slot),
      forkSignature: resolved.selectedEvent!.signature,
      forkEventIdentity: resolved.selectedEvent!.eventIdentity,
      idempotencyKey: parsed.data.operationId,
      initialBalancesJson: resolved.startingBalances,
      continuationPolicy: parsed.data.continuationPolicy as ContinuationPolicy,
      baselineEvents: baselineEventsSim,
      simOutput,
      extraAssumptions: [
        `Starting state source: ${resolved.startingStateSource} (slots ${resolved.coveredWindow.earliestSlot ?? '?'}–${resolved.coveredWindow.latestSlot ?? '?'}, ${resolved.coveredWindow.backfillPagesFetched} backfill page(s)).`,
      ],
    });

    return { universeId: universe.id, branchId: forkBranch.id, branch: forkBranch };
  }, { maxWait: 10_000, timeout: 30_000 });

  return c.json(
    toJsonSafe({
      universeId: persisted.universeId,
      branchId: persisted.branchId,
      branch: persisted.branch,
      output: simOutput,
      startingStateSource: resolved.startingStateSource,
      coveredWindow: resolved.coveredWindow,
      deduplicated: false,
    }),
    201
  );
});

/**
 * Atomically forks a branch, resolves real token decimals & timestamped CoinGecko valuations
 * (without hardcoded prices), propagates downstream events, and persists the full branch & manifest.
 */
app.post('/api/v1/universes/:id/fork', async (c) => {
  const universeId = c.req.param('id');
  const caller = await getCallerIdentity(c);
  const body = await c.req.json();
  const parsed = z
    .object({
      parentBranchId: z.string(),
      name: z.string().min(1).max(120),
      idempotencyKey: z.string().min(4).max(128).optional(),
      continuationPolicy: z.enum([
        'STRICT_REPLAY',
        'PROPORTIONAL_REPLAY',
        'INTENT_BASED_REPLAY',
        'HOLD_AFTER_FORK',
        'MANUAL_TIMELINE',
      ]),
      modifications: z.array(z.any()).min(1),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid fork payload', details: parsed.error.flatten() }, 400);

  const universe = await prisma.universe.findUnique({
    where: { id: universeId },
    include: { wallet: true },
  });
  if (!universe) return c.json({ error: 'Universe not found' }, 404);
  if (!canReadUniverse(universe, caller)) {
    return c.json({ error: 'You do not have permission to fork this private universe.' }, 403);
  }

  const effectivePrivacy = await getEffectivePrivacyForUniverse(universe, caller, c);
  if (!effectivePrivacy.canFork) {
    return c.json(
      {
        error:
          effectivePrivacy.forkBlockedReason ??
          'Forking is disabled because the creator hid balances on this shared universe.',
        code: 'FORK_UNAVAILABLE_PRIVACY',
      },
      403
    );
  }

  // Idempotency guard: avoid duplicate universes or orphan branches on retry
  if (parsed.data.idempotencyKey) {
    const existingBranch = await prisma.universeBranch.findUnique({
      where: { idempotencyKey: parsed.data.idempotencyKey },
      include: {
        universe: true,
        events: { orderBy: { sequenceIndex: 'asc' } },
        simulationRuns: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { manifest: true, result: true, warnings: true },
        },
      },
    });
    if (existingBranch && canReadUniverse(existingBranch.universe, caller)) {
      return c.json(
        toJsonSafe({
          universeId: existingBranch.universeId,
          branch: existingBranch,
          deduplicated: true,
        }),
        200
      );
    }
  }

  const parentBranch = await prisma.universeBranch.findUnique({
    where: { id: parsed.data.parentBranchId },
    include: { events: { orderBy: { sequenceIndex: 'asc' } } },
  });
  if (!parentBranch || parentBranch.universeId !== universeId) {
    return c.json({ error: 'Parent branch does not belong to the selected universe.' }, 400);
  }

  // Resolve token decimals from DB / event metadata (never hardcoded)
  const allMints = new Set<string>([SOL_MINT]);
  for (const e of parentBranch.events) {
    Object.keys((e.inputAssetsJson as Record<string, string>) ?? {}).forEach((m) => allMints.add(m));
    Object.keys((e.outputAssetsJson as Record<string, string>) ?? {}).forEach((m) => allMints.add(m));
  }
  const dbTokens = await prisma.token.findMany({
    where: { mintAddress: { in: Array.from(allMints) } },
  });
  const tokenDecimalsMap: Record<string, number> = { ...KNOWN_MINT_DECIMALS };
  for (const t of dbTokens) {
    tokenDecimalsMap[t.mintAddress] = t.decimals;
  }

  // Resolve timestamped historical USD prices via ValuationEngine (strictly never substitute Date.now() for missing blockTime)
  const priceReferences: PriceReferenceRecord[] = [];
  const priceCache = new Map<string, string | null>();

  const baselineEvents: TimelineActionEvent[] = [];
  for (const e of parentBranch.events) {
    const inputs = (e.inputAssetsJson as Record<string, string>) ?? {};
    const outputs = (e.outputAssetsJson as Record<string, string>) ?? {};
    const eventDecimals = {
      ...tokenDecimalsMap,
      ...((e.decimalsByMintJson as Record<string, number> | null) ?? {}),
    };
    const eventTs = e.blockTime ? Math.floor(e.blockTime.getTime() / 1000) : null;
    const pricesUsdByMint: Record<string, string> = {};

    if (!universe.isIllustrative) {
      for (const mint of [...Object.keys(inputs), ...Object.keys(outputs)]) {
        if (eventTs === null) {
          priceReferences.push({
            mintAddress: mint,
            timestamp: 0,
            cutoffTimestamp: 0,
            priceUsd: null,
            valuationMethod: 'UNAVAILABLE',
            sourceEndpoint: 'missing_block_time',
            isAvailable: false,
          });
          continue;
        }
        const cacheKey = `${mint}:${eventTs}`;
        if (!priceCache.has(cacheKey)) {
          const pt = await valuationEngine.getHistoricalPriceUsd(mint, eventTs, {
            cutoffTimestamp: eventTs,
          });
          priceCache.set(cacheKey, pt.isAvailable ? pt.price : null);
          priceReferences.push({
            mintAddress: mint,
            timestamp: pt.timestamp,
            cutoffTimestamp: eventTs,
            priceUsd: pt.price,
            valuationMethod: pt.valuationMethod,
            sourceEndpoint: pt.sourceEndpoint,
            isAvailable: pt.isAvailable,
          });
        }
        const resolved = priceCache.get(cacheKey);
        if (resolved) pricesUsdByMint[mint] = resolved;
      }
    }

    baselineEvents.push({
      id: e.id,
      eventIdentity: e.eventIdentity ?? undefined,
      sequenceIndex: e.sequenceIndex,
      slot: Number(e.slot),
      blockTime: e.blockTime ? Math.floor(e.blockTime.getTime() / 1000) : null,
      signature: e.originalSignature ?? undefined,
      succeeded: !(
        e.status === 'FAILED_ONCHAIN' ||
        (e.actionType === 'FAILED_TRANSACTION' &&
          Object.keys(inputs).length === 0 &&
          Object.keys(outputs).length === 0)
      ),
      actionType: e.actionType,
      protocolSlug: e.protocolSlug ?? 'unknown-program',
      isExternalFlow: e.actionType.startsWith('EXTERNAL_'),
      inputs,
      outputs,
      feeLamports: e.feeLamports.toString(),
      decimalsByMint: eventDecimals,
      pricesUsdByMint: Object.keys(pricesUsdByMint).length > 0 ? pricesUsdByMint : undefined,
      notes: e.notes ?? undefined,
    });
  }

  // Save-time revalidation for TOTAL_HOLDINGS modifications
  for (const mod of parsed.data.modifications) {
    if (mod.percentageBasis === 'TOTAL_HOLDINGS') {
      const initBals = (parentBranch.initialBalancesJson as Record<string, string> | null) ?? {};
      if (Object.keys(initBals).length === 0 && !universe.isIllustrative) {
        return c.json(
          {
            error:
              'Historical holdings cannot be verified for % of holdings. Please refresh the preview and choose an amount based on the original trade.',
            code: 'HOLDINGS_UNVERIFIED_REFRESH_PREVIEW',
          },
          409
        );
      }
      if (mod.expectedHoldingsBase !== undefined) {
        const targetEv =
          (mod.targetEventIdentity
            ? parentBranch.events.find((e) => e.eventIdentity === mod.targetEventIdentity)
            : undefined) ?? parentBranch.events.find((e) => e.id === mod.targetEventId);
        if (targetEv) {
          const balMap: Record<string, bigint> = {};
          for (const [m, v] of Object.entries(initBals)) balMap[m] = BigInt(v || '0');
          for (const ev of parentBranch.events) {
            if (ev.sequenceIndex >= targetEv.sequenceIndex) break;
            if (ev.status === 'EXECUTED' || ev.status === 'MODIFIED' || ev.status === 'SCALED') {
              for (const [m, a] of Object.entries((ev.inputAssetsJson as Record<string, string>) ?? {})) {
                balMap[m] = (balMap[m] ?? 0n) - BigInt(a || '0');
              }
              for (const [m, a] of Object.entries((ev.outputAssetsJson as Record<string, string>) ?? {})) {
                balMap[m] = (balMap[m] ?? 0n) + BigInt(a || '0');
              }
            }
            balMap[SOL_MINT] = (balMap[SOL_MINT] ?? 0n) - ev.feeLamports;
          }
          const primaryInMint = Object.keys((targetEv.inputAssetsJson as Record<string, string>) ?? {})[0] ?? SOL_MINT;
          const serverHeld = (balMap[primaryInMint] ?? 0n).toString();
          if (serverHeld !== String(mod.expectedHoldingsBase)) {
            return c.json(
              {
                error:
                  'Server-verified historical holdings differ from the previewed balance. Please refresh the preview before creating your timeline.',
                code: 'HOLDINGS_PREVIEW_STALE',
              },
              409
            );
          }
        }
      }
    }
  }

  const enrichedModifications = parsed.data.modifications.map((m) => {
    const matchedEv =
      (m.targetEventIdentity
        ? baselineEvents.find((b) => b.eventIdentity === m.targetEventIdentity)
        : undefined) ?? baselineEvents.find((b) => b.id === m.targetEventId);
    return {
      ...m,
      targetEventId: matchedEv?.id ?? m.targetEventId,
      targetEventIdentity: m.targetEventIdentity ?? matchedEv?.eventIdentity,
      targetSequenceIndex: matchedEv?.sequenceIndex,
      targetSignature: matchedEv?.signature,
    };
  });

  const simInput: SimulationInput = {
    walletAddress: universe.wallet.address,
    network: universe.wallet.network,
    parentBranchId: parentBranch.id,
    initialBalances: (parentBranch.initialBalancesJson as Record<string, string> | null) ?? {},
    baselineEvents,
    modifications: enrichedModifications,
    continuationPolicy: parsed.data.continuationPolicy,
    verifiedHistoricalExecution: false, // Server-side truth: never trust client flags
    isIllustrative: universe.isIllustrative,
    priceReferences,
  };

  let output;
  try {
    const res = await fetch(`${env.SIMULATION_ENGINE_URL}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(simInput),
    });
    if (res.ok) {
      const json = (await res.json()) as { output: ReturnType<typeof runCounterfactualSimulation> };
      output = json.output;
    } else {
      output = runCounterfactualSimulation(simInput);
    }
  } catch {
    output = runCounterfactualSimulation(simInput);
  }

  // Atomic persistence (including cloning shared universe ancestor chain when non-owner forks)
  const firstModTargetId = parsed.data.modifications[0]?.targetEventId as string | undefined;
  const firstModIdentity = parsed.data.modifications[0]?.targetEventIdentity as string | undefined;
  const forkTargetEv =
    parentBranch.events.find((e) => e.id === firstModTargetId) ??
    (firstModIdentity
      ? parentBranch.events.find((e) => e.eventIdentity === firstModIdentity)
      : undefined);

  if (!forkTargetEv) {
    return c.json(
      { error: 'Selected target event was not found on the parent branch.', code: 'TARGET_EVENT_NOT_FOUND' },
      400
    );
  }
  if (
    forkTargetEv.status === 'FAILED_ONCHAIN' ||
    (forkTargetEv.actionType === 'FAILED_TRANSACTION' &&
      Object.keys((forkTargetEv.inputAssetsJson as Record<string, string>) ?? {}).length === 0)
  ) {
    return c.json(
      { error: 'Failed onchain transactions did not move tokens and cannot be forked.', code: 'FAILED_ONCHAIN_EVENT' },
      422
    );
  }

  const needsDerivedCopy = universe.isIllustrative || !ownsPrivateResource(universe, caller);
  const fullSourceAddr = universe.wallet.address;
  const maskedSourceAddr = `${fullSourceAddr.slice(0, 4)}…${fullSourceAddr.slice(-4)}`;
  const scrubCopyText = (val: string | null | undefined): string | null | undefined => {
    if (!val || !effectivePrivacy.hideAddresses) return val;
    return val.split(fullSourceAddr).join(maskedSourceAddr);
  };

  const persisted = await prisma.$transaction(async (tx) => {
    let targetUniverseId = universe.id;
    let resolvedParentBranchId = parentBranch.id;
    const copiedEventIdMap = new Map<string, string>();
    const copiedEventIdentityMap = new Map<string, string>();

    if (needsDerivedCopy) {
      const allSourceBranches = await tx.universeBranch.findMany({
        where: { universeId: universe.id },
        include: { events: { orderBy: { sequenceIndex: 'asc' } } },
        orderBy: { createdAt: 'asc' },
      });
      // Build ancestor chain from root baseline down to parentBranch
      const sourceById = new Map(allSourceBranches.map((b) => [b.id, b]));
      const chain: typeof allSourceBranches = [];
      let cur: (typeof allSourceBranches)[number] | undefined =
        sourceById.get(parentBranch.id);
      while (cur) {
        chain.unshift(cur);
        cur = cur.parentBranchId ? sourceById.get(cur.parentBranchId) : undefined;
      }

      const copyUniverse = await tx.universe.create({
        data: {
          userId: caller.userId,
          guestSessionId: caller.userId ? null : caller.guestSessionId,
          walletId: universe.walletId,
          name: `${scrubCopyText(universe.name) ?? universe.name} (Your Fork)`,
          description: scrubCopyText(universe.description),
          isPublic: false,
          isIllustrative: false,
          sourceUniverseId: universe.sourceUniverseId ?? universe.id,
          privacyRedactionJson: {
            hideAddresses: effectivePrivacy.hideAddresses,
            hideBalances: effectivePrivacy.hideBalances,
            isDerived: true,
          },
        },
      });
      targetUniverseId = copyUniverse.id;

      const copiedBranchIdMap = new Map<string, string>();
      for (const srcB of chain) {
        const copyB = await tx.universeBranch.create({
          data: {
            universeId: copyUniverse.id,
            parentBranchId: srcB.parentBranchId ? (copiedBranchIdMap.get(srcB.parentBranchId) ?? null) : null,
            name: scrubCopyText(srcB.name) ?? srcB.name,
            forkSlot: effectivePrivacy.hideAddresses ? null : srcB.forkSlot,
            forkSignature: effectivePrivacy.hideAddresses ? null : srcB.forkSignature,
            forkEventIdentity: effectivePrivacy.hideAddresses ? null : srcB.forkEventIdentity,
            initialBalancesJson: srcB.initialBalancesJson ?? undefined,
            continuationPolicy: srcB.continuationPolicy,
            evidenceLevel: srcB.evidenceLevel,
            isBaseline: srcB.isBaseline,
          },
        });
        copiedBranchIdMap.set(srcB.id, copyB.id);
        if (srcB.events.length > 0) {
          const createdCopiedEvents = await tx.timelineEvent.createManyAndReturn({
            data: srcB.events.map((ev) => ({
              branchId: copyB.id,
              sequenceIndex: ev.sequenceIndex,
              slot: effectivePrivacy.hideAddresses ? 0n : ev.slot,
              blockTime: effectivePrivacy.hideAddresses ? null : ev.blockTime,
              originalSignature: effectivePrivacy.hideAddresses ? null : ev.originalSignature,
              eventIdentity: effectivePrivacy.hideAddresses
                ? `redacted-ev-${ev.sequenceIndex}`
                : ev.eventIdentity,
              actionType: ev.actionType,
              protocolSlug: ev.protocolSlug,
              status: ev.status,
              evidenceLevel: ev.evidenceLevel,
              inputAssetsJson: ev.inputAssetsJson as object,
              outputAssetsJson: ev.outputAssetsJson as object,
              decimalsByMintJson: (ev.decimalsByMintJson as object | null) ?? undefined,
              feeLamports: ev.feeLamports,
              valuationUsd: ev.valuationUsd,
              notes: scrubCopyText(ev.notes),
              isModified: ev.isModified,
            })),
          });
          if (srcB.id === parentBranch.id) {
            for (const srcEv of srcB.events) {
              const newEv = createdCopiedEvents.find((ce) => ce.sequenceIndex === srcEv.sequenceIndex);
              if (newEv) {
                copiedEventIdMap.set(srcEv.id, newEv.id);
                if (newEv.eventIdentity) copiedEventIdentityMap.set(srcEv.id, newEv.eventIdentity);
              }
            }
          }
        }
      }
      resolvedParentBranchId = copiedBranchIdMap.get(parentBranch.id) ?? resolvedParentBranchId;
    }

    const remappedOutput =
      needsDerivedCopy && copiedEventIdMap.size > 0
        ? {
            ...output,
            manifest: {
              ...output.manifest,
              modifications: output.manifest.modifications.map((m) => {
                const newId = copiedEventIdMap.get(m.targetEventId);
                const newIdentity = copiedEventIdentityMap.get(m.targetEventId);
                return {
                  ...m,
                  targetEventId: newId ?? m.targetEventId,
                  targetEventIdentity: effectivePrivacy.hideAddresses
                    ? (newIdentity ?? (m.targetSequenceIndex !== undefined ? `redacted-ev-${m.targetSequenceIndex}` : undefined))
                    : (newIdentity ?? m.targetEventIdentity),
                  targetSignature: effectivePrivacy.hideAddresses ? undefined : m.targetSignature,
                };
              }),
            },
          }
        : output;

    const { branch, simulationRunId } = await persistSimulatedBranch({
      tx,
      universeId: targetUniverseId,
      parentBranchId: resolvedParentBranchId,
      branchName: parsed.data.name,
      forkSlot: forkTargetEv?.slot ?? null,
      forkSignature: forkTargetEv?.originalSignature ?? null,
      forkEventIdentity: forkTargetEv?.eventIdentity ?? null,
      idempotencyKey: parsed.data.idempotencyKey ?? null,
      initialBalancesJson: parentBranch.initialBalancesJson ?? undefined,
      continuationPolicy: parsed.data.continuationPolicy as ContinuationPolicy,
      baselineEvents,
      simOutput: remappedOutput,
      hideAddresses: effectivePrivacy.hideAddresses,
      scrubText: scrubCopyText,
    });

    return { universeId: targetUniverseId, branch, simulationRunId };
  }, { maxWait: 10_000, timeout: 30_000 });

  const safeOutput = effectivePrivacy.hideAddresses
    ? {
        ...output,
        walletAddress: maskedSourceAddr,
        events: output.events.map((e) => ({
          ...e,
          originalSignature: undefined,
          eventIdentity: `redacted-ev-${e.sequenceIndex}`,
          notes: scrubCopyText(e.notes) ?? e.notes,
        })),
      }
    : output;

  return c.json(
    toJsonSafe({
      universeId: persisted.universeId,
      copiedFromUniverseId: persisted.universeId !== universe.id ? universe.id : null,
      branch: effectivePrivacy.hideAddresses
        ? { ...persisted.branch, forkSignature: null, forkSlot: null, forkEventIdentity: null }
        : persisted.branch,
      simulationRunId: persisted.simulationRunId,
      pausedConflict: output.pausedConflict ?? null,
      stoppedEarlySequenceIndex: output.stoppedEarlySequenceIndex ?? null,
      output: safeOutput,
    }),
    201
  );
});

/**
 * Shared server-side conflict resolution for any paused universe branch (demo clones & personal timelines).
 * Resolves the conflicting event on the universe baseline, carries forward prior branch modifications once,
 * and saves the resolved child branch under `parentBranchId: branchId`.
 */
app.post('/api/v1/universes/:id/branches/:branchId/resolve-conflict', async (c) => {
  const universeId = c.req.param('id');
  const branchId = c.req.param('branchId');
  const caller = await getCallerIdentity(c);
  const body = await c.req.json();
  const parsed = z
    .object({
      conflictSequenceIndex: z.number().int().min(0),
      conflictEventIdentity: z.string().optional(),
      missingMint: z.string().min(10),
      decimals: z.number().int().min(0).max(18),
      availableAfterFeesBase: z.string().regex(/^\d+$/),
      resolutionAction: z.enum([
        'SELL_AVAILABLE',
        'CUSTOM_AMOUNT',
        'SKIP_EVENT',
        'STOP_AND_COMPARE',
      ]),
      customAmountInput: z.string().optional(),
      customInputAmountBase: z.string().regex(/^\d+$/).optional(),
      idempotencyKey: z.string().min(4).max(128).optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid conflict resolution payload', details: parsed.error.flatten() }, 400);
  }

  const universe = await prisma.universe.findUnique({
    where: { id: universeId },
    include: {
      wallet: true,
      branches: {
        include: {
          events: { orderBy: { sequenceIndex: 'asc' } },
          simulationRuns: { orderBy: { createdAt: 'desc' }, take: 1, include: { manifest: true } },
        },
      },
    },
  });
  if (!universe) return c.json({ error: 'Universe not found' }, 404);
  if (!canReadUniverse(universe, caller)) return c.json({ error: 'Forbidden' }, 403);
  if (universe.isIllustrative || !ownsPrivateResource(universe, caller)) {
    return c.json({ error: 'Cannot mutate a shared universe directly.' }, 403);
  }

  const baselineBranch = universe.branches.find((b) => b.isBaseline);
  const parentBranch = universe.branches.find((b) => b.id === branchId);
  if (!baselineBranch || !parentBranch) {
    return c.json({ error: 'Baseline or parent branch not found.' }, 404);
  }

  const baselineEventsSim: TimelineActionEvent[] = baselineBranch.events.map((e) => ({
    id: e.id,
    eventIdentity: e.eventIdentity ?? undefined,
    sequenceIndex: e.sequenceIndex,
    slot: Number(e.slot),
    blockTime: e.blockTime ? Math.floor(e.blockTime.getTime() / 1000) : null,
    signature: e.originalSignature ?? undefined,
    succeeded: e.status !== 'FAILED_ONCHAIN',
    actionType: e.actionType,
    protocolSlug: e.protocolSlug ?? 'unknown-program',
    isExternalFlow: e.actionType.startsWith('EXTERNAL_'),
    inputs: (e.inputAssetsJson as Record<string, string>) ?? {},
    outputs: (e.outputAssetsJson as Record<string, string>) ?? {},
    feeLamports: e.feeLamports.toString(),
    decimalsByMint: (e.decimalsByMintJson as Record<string, number>) ?? VERIFIED_MAINNET_DECIMALS,
    notes: e.notes ?? undefined,
  }));

  const targetBaselineEv =
    (parsed.data.conflictEventIdentity
      ? baselineEventsSim.find((e) => e.eventIdentity === parsed.data.conflictEventIdentity)
      : undefined) ??
    baselineEventsSim.find((e) => e.sequenceIndex === parsed.data.conflictSequenceIndex);
  if (!targetBaselineEv) {
    return c.json({ error: 'Conflicting event not found in baseline.' }, 400);
  }

  // Carry forward prior modifications mapped cleanly to baseline event IDs (never duplicated)
  const prevModsRaw = Array.isArray(parentBranch.simulationRuns[0]?.manifest?.modifiedEventsJson)
    ? (parentBranch.simulationRuns[0]!.manifest!.modifiedEventsJson as unknown as ForkModification[])
    : [];
  const prevModsMap = new Map<string, ForkModification>();
  for (const m of prevModsRaw) {
    const resolved = resolveModificationTargetEvent(m, baselineEventsSim, {
      forkEventIdentity: parentBranch.forkEventIdentity,
      forkSignature: parentBranch.forkSignature,
      events: parentBranch.events,
    });
    if (resolved.ambiguous || !resolved.ev) {
      return c.json(
        {
          error:
            'Unable to unambiguously resolve prior branch decision event on this timeline.',
          code: 'AMBIGUOUS_PRIOR_MODIFICATION',
        },
        422
      );
    }
    prevModsMap.set(resolved.ev.id, {
      ...m,
      targetEventId: resolved.ev.id,
      targetEventIdentity: resolved.ev.eventIdentity,
      targetSequenceIndex: resolved.ev.sequenceIndex,
      targetSignature: resolved.ev.signature,
    });
  }

  const missingSym =
    KNOWN_MINT_SYMS[parsed.data.missingMint] ?? `${parsed.data.missingMint.slice(0, 4)}…`;
  let newMod: ForkModification;
  let childBranchName = 'Resolved Conflict';

  if (parsed.data.resolutionAction === 'SKIP_EVENT') {
    newMod = {
      targetEventId: targetBaselineEv.id,
      targetEventIdentity: targetBaselineEv.eventIdentity,
      targetSequenceIndex: targetBaselineEv.sequenceIndex,
      targetSignature: targetBaselineEv.signature,
      modificationType: 'SKIP',
      note: 'Skipped this later trade after earlier fork.',
    };
    childBranchName = 'Skipped later sale';
  } else if (parsed.data.resolutionAction === 'STOP_AND_COMPARE') {
    newMod = {
      targetEventId: targetBaselineEv.id,
      targetEventIdentity: targetBaselineEv.eventIdentity,
      targetSequenceIndex: targetBaselineEv.sequenceIndex,
      targetSignature: targetBaselineEv.signature,
      modificationType: 'SCALE_INPUT',
      stopAfterEvent: true,
      note: `Stopped timeline before Step #${parsed.data.conflictSequenceIndex + 1} for side-by-side comparison.`,
    };
    childBranchName = `Stopped at Step #${parsed.data.conflictSequenceIndex + 1}`;
  } else {
    let amtBase = BigInt(parsed.data.availableAfterFeesBase);
    if (parsed.data.resolutionAction === 'CUSTOM_AMOUNT') {
      if (parsed.data.customInputAmountBase) {
        amtBase = BigInt(parsed.data.customInputAmountBase);
      } else if (parsed.data.customAmountInput) {
        const parsedAmt = parseDecimalToBaseUnits(
          parsed.data.customAmountInput,
          parsed.data.decimals
        );
        if (!parsedAmt.ok) return c.json({ error: parsedAmt.error }, 400);
        amtBase = parsedAmt.baseUnits;
      } else {
        return c.json({ error: 'Enter a custom token amount.' }, 400);
      }
      if (amtBase > BigInt(parsed.data.availableAfterFeesBase)) {
        return c.json(
          {
            error: `Amount exceeds available ${formatBaseUnitsExact(BigInt(parsed.data.availableAfterFeesBase), parsed.data.decimals)} ${missingSym} after fees.`,
          },
          400
        );
      }
    }
    if (amtBase <= 0n) {
      return c.json({ error: 'Available amount after fees is zero; skip or stop instead.' }, 400);
    }
    const qtyHuman = formatBaseUnitsExact(amtBase, parsed.data.decimals);
    newMod = {
      targetEventId: targetBaselineEv.id,
      targetEventIdentity: targetBaselineEv.eventIdentity,
      targetSequenceIndex: targetBaselineEv.sequenceIndex,
      targetSignature: targetBaselineEv.signature,
      modificationType: 'SCALE_INPUT',
      customInputAmountBase: amtBase.toString(),
      note: `Sold ${qtyHuman} ${missingSym} at Step #${parsed.data.conflictSequenceIndex + 1}.`,
    };
    childBranchName =
      parsed.data.resolutionAction === 'SELL_AVAILABLE'
        ? `Sold available ${qtyHuman} ${missingSym}`
        : `Sold ${qtyHuman} ${missingSym}`;
  }

  prevModsMap.set(targetBaselineEv.id, newMod);
  const allMods = Array.from(prevModsMap.values());

  const childIdemKey =
    parsed.data.idempotencyKey ??
    computeDecisionFingerprint({
      ownerScope: caller.userId ?? caller.guestSessionId ?? 'anon',
      walletAddress: universe.wallet.address,
      network: universe.wallet.network,
      parentBranchId: parentBranch.id,
      eventIdentity: targetBaselineEv.eventIdentity ?? targetBaselineEv.id,
      normalizedAmountBase: newMod.customInputAmountBase ?? parsed.data.resolutionAction,
      continuationPolicy: 'MANUAL_TIMELINE',
    });

  const existingChild = await prisma.universeBranch.findUnique({
    where: { idempotencyKey: childIdemKey },
  });
  if (existingChild) {
    return c.json(
      toJsonSafe({
        universeId: universe.id,
        branchId: existingChild.id,
        branch: existingChild,
        deduplicated: true,
      }),
      200
    );
  }

  const simOutput = runCounterfactualSimulation({
    walletAddress: universe.wallet.address,
    network: universe.wallet.network,
    initialBalances: (baselineBranch.initialBalancesJson as Record<string, string> | null) ?? {},
    baselineEvents: baselineEventsSim,
    modifications: allMods,
    continuationPolicy: 'MANUAL_TIMELINE',
    verifiedHistoricalExecution: false,
    isIllustrative: universe.isIllustrative,
  });

  const persisted = await prisma.$transaction(async (tx) => {
    const { branch } = await persistSimulatedBranch({
      tx,
      universeId: universe.id,
      parentBranchId: parentBranch.id,
      branchName: childBranchName,
      forkSlot: BigInt(targetBaselineEv.slot),
      forkSignature: targetBaselineEv.signature ?? null,
      forkEventIdentity: targetBaselineEv.eventIdentity ?? null,
      idempotencyKey: childIdemKey,
      initialBalancesJson: baselineBranch.initialBalancesJson,
      continuationPolicy: ContinuationPolicy.MANUAL_TIMELINE,
      baselineEvents: baselineEventsSim,
      simOutput,
    });
    return branch;
  });

  return c.json(
    toJsonSafe({
      universeId: universe.id,
      branchId: persisted.id,
      branch: persisted,
      output: simOutput,
      pausedConflict: simOutput.pausedConflict ?? null,
      stoppedEarlySequenceIndex: simOutput.stoppedEarlySequenceIndex ?? null,
      deduplicated: false,
    }),
    201
  );
});

// ---------------- DEMO ----------------
app.get('/api/v1/demo/universe', async (c) => {
  const universe = await prisma.universe.findUnique({
    where: { shareSlug: 'demo-sol-bonk-fork' },
    include: {
      wallet: true,
      branches: {
        orderBy: { createdAt: 'asc' },
        include: {
          events: { orderBy: { sequenceIndex: 'asc' } },
          dependencies: true,
          simulationRuns: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { result: true, manifest: true, warnings: true },
          },
        },
      },
    },
  });
  if (!universe) return c.json({ error: 'Demo universe not seeded' }, 404);
  const decimalsByMint = await resolveDecimalsForBranches(universe.branches);
  const normalized = normalizeUniverseLabels(universe);
  return c.json(toJsonSafe({ universe: { ...normalized, decimalsByMint } }));
});

// ---------------- BLIND REPLAY & FRIEND CHALLENGES ----------------
app.get('/api/v1/replays', async (c) => {
  const scenarios = await prisma.replayScenario.findMany({
    where: { isPublic: true },
    orderBy: [{ isDaily: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      slug: true,
      title: true,
      category: true,
      difficulty: true,
      isDaily: true,
      decisionTime: true,
      revealTime: true,
      cutoffContextJson: true,
      availableActions: true,
    },
  });

  // Deterministic UTC daily rotation across eligible scenarios
  const todayUtc = new Date().toISOString().slice(0, 10);
  const epochDay = Math.floor(Date.parse(`${todayUtc}T00:00:00Z`) / 86_400_000);
  const dailyScenario =
    scenarios.length > 0 ? scenarios[epochDay % scenarios.length] ?? scenarios[0] : null;

  return c.json({
    scenarios,
    dailyScenario,
    dailyDateUtc: todayUtc,
    isRepeatCatalog: scenarios.length <= 2,
  });
});

// ---------------- HOME CONTINUE YOUR TIMELINE ----------------
app.get('/api/v1/home/continue', async (c) => {
  const caller = await getCallerIdentity(c);
  const orFilters: Array<Record<string, unknown>> = [];
  if (caller.userId) orFilters.push({ userId: caller.userId });
  if (caller.guestSessionId) orFilters.push({ guestSessionId: caller.guestSessionId });

  if (orFilters.length === 0) {
    return c.json({ kind: null });
  }

  // Priority 1: Unresolved paused conflict
  const pausedOp = await prisma.forkOperation.findFirst({
    where: { OR: orFilters, status: 'PAUSED' },
    orderBy: { updatedAt: 'desc' },
  });
  if (pausedOp) {
    const conflict = (pausedOp as Record<string, unknown>).pausedConflictJson as PausedConflictInfo | null;
    return c.json(
      toJsonSafe({
        kind: 'PAUSED_CONFLICT',
        operationId: pausedOp.id,
        universeId: pausedOp.resultUniverseId,
        branchId: pausedOp.resultBranchId,
        reminder:
          conflict?.explanation ??
          'You paused on a downstream trade conflict. Resume to choose what happens next.',
        href: `/app/time-machine?wallet=${encodeURIComponent(pausedOp.walletAddress)}&forkOp=${encodeURIComponent(pausedOp.id)}`,
      })
    );
  }

  // Priority 2: Active in-progress fork operation
  const activeOp = await prisma.forkOperation.findFirst({
    where: { OR: orFilters, status: { in: ['PENDING', 'RUNNING'] } },
    orderBy: { updatedAt: 'desc' },
  });
  if (activeOp) {
    return c.json(
      toJsonSafe({
        kind: 'IN_PROGRESS_FORK',
        operationId: activeOp.id,
        stage: activeOp.stage,
        pagesChecked: activeOp.pagesChecked,
        reminder: `Fork preparation in progress (${activeOp.pagesChecked} page(s) checked).`,
        href: `/app/time-machine?wallet=${encodeURIComponent(activeOp.walletAddress)}&forkOp=${encodeURIComponent(activeOp.id)}`,
      })
    );
  }

  // Priority 3: Last personally explored non-illustrative universe
  const recentUniverse = await prisma.universe.findFirst({
    where: { OR: orFilters, isIllustrative: false },
    orderBy: { updatedAt: 'desc' },
    include: {
      branches: {
        orderBy: { updatedAt: 'desc' },
        take: 2,
      },
    },
  });
  if (recentUniverse) {
    const targetBranch =
      recentUniverse.branches.find((b) => !b.isBaseline) ?? recentUniverse.branches[0];
    return c.json(
      toJsonSafe({
        kind: 'RECENT_BRANCH',
        universeId: recentUniverse.id,
        branchId: targetBranch?.id ?? null,
        universeName: recentUniverse.name,
        branchName: targetBranch?.name ?? 'Baseline',
        reminder: `Continue "${targetBranch?.name ?? recentUniverse.name}".`,
        href: `/app/universe/${recentUniverse.id}${targetBranch ? `?branch=${targetBranch.id}` : ''}`,
      })
    );
  }

  return c.json({ kind: null });
});

app.get('/api/v1/replays/:id', async (c) => {
  const id = c.req.param('id');
  const scenario = await prisma.replayScenario.findFirst({
    where: { OR: [{ id }, { slug: id }] },
    select: {
      id: true,
      slug: true,
      title: true,
      category: true,
      difficulty: true,
      isDaily: true,
      decisionTime: true,
      revealTime: true,
      cutoffContextJson: true,
      availableActions: true,
    },
  });
  if (!scenario) return c.json({ error: 'Scenario not found' }, 404);
  return c.json({ scenario });
});

app.post('/api/v1/replays/:id/attempt', async (c) => {
  const id = c.req.param('id');
  const caller = await getCallerIdentity(c);
  const body = await c.req.json();
  const parsed = z
    .object({
      actionId: z.string().min(1),
      reasoning: z.string().max(1000).optional(),
      challengeCode: z.string().optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid attempt payload' }, 400);

  const scenario = await prisma.replayScenario.findFirst({
    where: { OR: [{ id }, { slug: id }] },
  });
  if (!scenario) return c.json({ error: 'Scenario not found' }, 404);

  const actions = (scenario.availableActions as Array<{ id: string; label: string; riskNote?: string }>) ?? [];
  const chosen = actions.find((a) => a.id === parsed.data.actionId);
  if (!chosen) {
    return c.json({ error: 'Selected action does not belong to this scenario.' }, 400);
  }

  let challengeId: string | null = null;
  if (parsed.data.challengeCode) {
    const ch = await prisma.friendChallenge.findUnique({
      where: { shareCode: parsed.data.challengeCode },
    });
    if (ch && ch.scenarioId === scenario.id) {
      challengeId = ch.id;
    }
  }

  const rubric = evaluateReplayAttempt({
    action: chosen,
    cutoffContext: (scenario.cutoffContextJson as Record<string, unknown>) ?? {},
    hiddenOutcome: (scenario.hiddenOutcomeJson as Record<string, unknown>) ?? {},
    reasoning: parsed.data.reasoning,
  });

  const attempt = await prisma.replayAttempt.create({
    data: {
      scenarioId: scenario.id,
      challengeId,
      userId: caller.userId,
      guestSessionId: caller.userId ? null : caller.guestSessionId,
      chosenAction: { actionId: chosen.id, label: chosen.label },
      reasoning: parsed.data.reasoning ?? null,
      outcomeSummary: {
        ...(scenario.hiddenOutcomeJson as object),
        rubric: rubric as unknown as object,
      },
      educationalScore: rubric.score,
    },
  });

  return c.json({
    attempt,
    rubric,
    revealedOutcome: scenario.hiddenOutcomeJson,
    explanationMd: scenario.explanationMd,
  });
});

app.post('/api/v1/replays/:id/challenge', async (c) => {
  const id = c.req.param('id');
  const caller = await getCallerIdentity(c);
  const scenario = await prisma.replayScenario.findFirst({
    where: { OR: [{ id }, { slug: id }] },
  });
  if (!scenario) return c.json({ error: 'Scenario not found' }, 404);

  let hideBalances = true;
  if (caller.userId) {
    const user = await prisma.user.findUnique({ where: { id: caller.userId } });
    const prefs = (user?.preferences as Partial<PrivacyPreferences> | null) ?? DEFAULT_PRIVACY;
    hideBalances = prefs.hideBalancesOnShare ?? true;
  } else {
    hideBalances = readGuestPrivacy(c, env.AUTH_SECRET).hideBalancesOnShare;
  }

  const shareCode = randomBytes(6).toString('base64url');
  const challenge = await prisma.friendChallenge.create({
    data: {
      scenarioId: scenario.id,
      creatorUserId: caller.userId,
      shareCode,
      title: `Challenge: ${scenario.title}`,
      hideBalances,
    },
  });
  return c.json({ challenge, shareUrl: `/app/replay/${scenario.slug}?challenge=${shareCode}` }, 201);
});

app.get('/api/v1/challenges/:code', async (c) => {
  const code = c.req.param('code');
  const challenge = await prisma.friendChallenge.findUnique({
    where: { shareCode: code },
    include: {
      scenario: {
        select: { id: true, slug: true, title: true, decisionTime: true },
      },
      attempts: {
        orderBy: { completedAt: 'asc' },
        select: {
          id: true,
          chosenAction: true,
          educationalScore: true,
          completedAt: true,
          // Never expose userId, wallet address, or balances
        },
      },
    },
  });
  if (!challenge) return c.json({ error: 'Challenge not found' }, 404);

  return c.json({
    challenge: {
      shareCode: challenge.shareCode,
      title: challenge.title,
      hideBalances: challenge.hideBalances,
      scenario: challenge.scenario,
      participantCount: challenge.attempts.length,
      participants: challenge.attempts.map((a, idx) => ({
        label: `Participant #${idx + 1}`,
        chosenAction: a.chosenAction,
        educationalScore: a.educationalScore,
        completedAt: a.completedAt,
      })),
    },
  });
});

// ---------------- GHOST WALLETS (PRIVATE BY DEFAULT) ----------------
app.get('/api/v1/ghost-wallets', async (c) => {
  const caller = await getCallerIdentity(c);
  const orFilters: Array<Record<string, unknown>> = [];
  if (caller.userId) orFilters.push({ userId: caller.userId });
  if (caller.guestSessionId) orFilters.push({ guestSessionId: caller.guestSessionId });

  const ghosts =
    orFilters.length === 0
      ? []
      : await prisma.ghostWallet.findMany({
          where: { OR: orFilters },
          include: { sourceWallet: true },
          orderBy: { updatedAt: 'desc' },
          take: 25,
        });
  return c.json(toJsonSafe({ ghostWallets: ghosts }));
});

app.post('/api/v1/ghost-wallets', async (c) => {
  const caller = await getCallerIdentity(c);
  const body = await c.req.json();
  const parsed = z
    .object({
      name: z.string().min(1).max(80),
      sourceWalletAddress: z.string().min(32).max(64),
      policy: z.enum(['MIRROR_SUPPORTED', 'HOLD_SNAPSHOT', 'CUSTOM_RULES']).default('MIRROR_SUPPORTED'),
      initialBalances: z.record(z.string()).default({}),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid ghost wallet payload' }, 400);

  const wallet = await prisma.wallet.upsert({
    where: { address_network: { address: parsed.data.sourceWalletAddress, network: 'mainnet-beta' } },
    update: {},
    create: { address: parsed.data.sourceWalletAddress, network: 'mainnet-beta' },
  });

  const ghost = await prisma.ghostWallet.create({
    data: {
      userId: caller.userId,
      guestSessionId: caller.userId ? null : caller.guestSessionId,
      sourceWalletId: wallet.id,
      name: parsed.data.name,
      policy: parsed.data.policy,
      balancesJson: parsed.data.initialBalances,
      rulesJson: { nonCustodialVirtualOnly: true },
    },
    include: { sourceWallet: true },
  });
  return c.json(toJsonSafe({ ghostWallet: ghost }), 201);
});

function canAccessGhostWallet(
  ghost: { userId: string | null; guestSessionId: string | null },
  caller: CallerIdentity
): boolean {
  if (ghost.userId) return caller.userId === ghost.userId;
  if (ghost.guestSessionId) return caller.guestSessionId === ghost.guestSessionId;
  return false;
}

app.post('/api/v1/ghost-wallets/:id/simulate', async (c) => {
  const caller = await getCallerIdentity(c);
  const ghost = await prisma.ghostWallet.findUnique({
    where: { id: c.req.param('id') },
    include: { sourceWallet: true },
  });
  if (!ghost) return c.json({ error: 'Ghost wallet not found' }, 404);
  if (!canAccessGhostWallet(ghost, caller)) return c.json({ error: 'Forbidden' }, 403);

  const initialMap = (ghost.balancesJson as Record<string, string> | null) ?? {};
  const initialSolLamports = BigInt(initialMap[SOL_MINT] ?? '15000000000');

  const histTxs = await prisma.historicalTransaction.findMany({
    where: { walletId: ghost.sourceWalletId },
    orderBy: [{ slot: 'asc' }, { txIndex: 'asc' }],
    take: 30,
  });

  type SimStep = {
    label: string;
    actionType: string;
    solDeltaLamports: bigint;
    feeLamports: bigint;
    isSwap: boolean;
  };

  let steps: SimStep[] = [];
  let dataSource: 'RECONSTRUCTED_HISTORY' | 'UNIVERSE_BASELINE' | 'ILLUSTRATIVE_SAMPLE' =
    'RECONSTRUCTED_HISTORY';

  if (histTxs.length > 0) {
    steps = histTxs.map((tx) => {
      const raw = tx.rawJson as unknown as {
        accountKeys?: Array<{ pubkey: string }>;
        preBalances?: Array<string | number>;
        postBalances?: Array<string | number>;
      } | null;
      const idx =
        raw?.accountKeys?.findIndex((k) => k.pubkey === ghost.sourceWallet.address) ?? -1;
      let delta = 0n;
      if (idx >= 0 && raw?.preBalances?.[idx] !== undefined && raw?.postBalances?.[idx] !== undefined) {
        delta = BigInt(raw.postBalances[idx]!) - BigInt(raw.preBalances[idx]!);
      }
      return {
        label: tx.summary || tx.classification,
        actionType: tx.classification,
        solDeltaLamports: delta,
        feeLamports: tx.feeLamports,
        isSwap: tx.classification.includes('SWAP'),
      };
    });
  } else {
    const existingUni = await prisma.universe.findFirst({
      where: { walletId: ghost.sourceWalletId },
      include: {
        branches: {
          where: { isBaseline: true },
          include: { events: { orderBy: { sequenceIndex: 'asc' }, take: 30 } },
          take: 1,
        },
      },
    });
    const baselineEvs = existingUni?.branches?.[0]?.events ?? [];
    if (baselineEvs.length > 0) {
      dataSource = 'UNIVERSE_BASELINE';
      steps = baselineEvs.map((ev) => {
        const inp = (ev.inputAssetsJson as Record<string, string> | null) ?? {};
        const out = (ev.outputAssetsJson as Record<string, string> | null) ?? {};
        const solIn = BigInt(inp[SOL_MINT] ?? '0');
        const solOut = BigInt(out[SOL_MINT] ?? '0');
        return {
          label: ev.notes || ev.actionType,
          actionType: ev.actionType,
          solDeltaLamports: solOut - solIn - ev.feeLamports,
          feeLamports: ev.feeLamports,
          isSwap: ev.actionType.includes('SWAP'),
        };
      });
    } else {
      dataSource = 'ILLUSTRATIVE_SAMPLE';
      steps = [
        {
          label: 'Opening 15.00 SOL wallet balance',
          actionType: 'CHECKPOINT',
          solDeltaLamports: 0n,
          feeLamports: 0n,
          isSwap: false,
        },
        {
          label: 'Swapped 10.00 SOL for 52M BONK on Jupiter',
          actionType: 'SWAP',
          solDeltaLamports: -10000010000n,
          feeLamports: 10000n,
          isSwap: true,
        },
        {
          label: 'Swapped 52M BONK for 1,612 USDC on Raydium',
          actionType: 'SWAP',
          solDeltaLamports: -10000n,
          feeLamports: 10000n,
          isSwap: true,
        },
      ];
    }
  }

  let realSol = initialSolLamports;
  let ghostSol = initialSolLamports;
  let tradesSkipped = 0;
  let tradesScaled = 0;
  let feesSavedLamports = 0n;

  const virtualLog: Array<{
    step: number;
    label: string;
    realOutcome: string;
    ghostOutcome: string;
  }> = [];

  steps.forEach((step, idx) => {
    realSol += step.solDeltaLamports;
    let ghostOutcome = 'Mirrored';
    if (ghost.policy === 'HOLD_SNAPSHOT' && step.isSwap) {
      tradesSkipped++;
      feesSavedLamports += step.feeLamports;
      ghostOutcome = 'Skipped (Hold rule kept SOL)';
    } else if (ghost.policy === 'CUSTOM_RULES' && step.isSwap) {
      tradesScaled++;
      ghostSol += step.solDeltaLamports / 2n;
      feesSavedLamports += step.feeLamports / 2n;
      ghostOutcome = 'Scaled to 50% size';
    } else {
      ghostSol += step.solDeltaLamports;
    }

    if (virtualLog.length < 10) {
      virtualLog.push({
        step: idx + 1,
        label: step.label,
        realOutcome: `${(Number(step.solDeltaLamports) / 1e9).toFixed(4)} SOL`,
        ghostOutcome,
      });
    }
  });

  if (realSol < 0n) realSol = 0n;
  if (ghostSol < 0n) ghostSol = 0n;

  const realEndingSol = (Number(realSol) / 1e9).toFixed(4);
  const ghostEndingSol = (Number(ghostSol) / 1e9).toFixed(4);
  const solDelta = (Number(ghostSol - realSol) / 1e9).toFixed(4);
  const feesSavedSol = (Number(feesSavedLamports) / 1e9).toFixed(6);

  const simulation = {
    dataSource,
    policy: ghost.policy,
    tradesAnalyzed: steps.length,
    tradesSkipped,
    tradesScaled,
    realEndingSol,
    ghostEndingSol,
    solDelta,
    feesSavedSol,
    virtualLog,
    simulatedAt: new Date().toISOString(),
  };

  const prevRules = (ghost.rulesJson as Record<string, unknown> | null) ?? {};
  const updated = await prisma.ghostWallet.update({
    where: { id: ghost.id },
    data: {
      rulesJson: {
        ...prevRules,
        lastSimulation: simulation,
      },
    },
    include: { sourceWallet: true },
  });

  return c.json(toJsonSafe({ ghostWallet: updated, simulation }), 200);
});

app.patch('/api/v1/ghost-wallets/:id', async (c) => {
  const caller = await getCallerIdentity(c);
  const ghost = await prisma.ghostWallet.findUnique({
    where: { id: c.req.param('id') },
  });
  if (!ghost) return c.json({ error: 'Ghost wallet not found' }, 404);
  if (!canAccessGhostWallet(ghost, caller)) return c.json({ error: 'Forbidden' }, 403);

  const body = await c.req.json();
  const parsed = z
    .object({
      name: z.string().min(1).max(80).optional(),
      status: z.enum(['ACTIVE', 'PAUSED']).optional(),
      policy: z.enum(['MIRROR_SUPPORTED', 'HOLD_SNAPSHOT', 'CUSTOM_RULES']).optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid ghost wallet update payload' }, 400);

  const updated = await prisma.ghostWallet.update({
    where: { id: ghost.id },
    data: {
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
      ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
      ...(parsed.data.policy !== undefined ? { policy: parsed.data.policy } : {}),
    },
    include: { sourceWallet: true },
  });

  return c.json(toJsonSafe({ ghostWallet: updated }), 200);
});

app.delete('/api/v1/ghost-wallets/:id', async (c) => {
  const caller = await getCallerIdentity(c);
  const ghost = await prisma.ghostWallet.findUnique({
    where: { id: c.req.param('id') },
  });
  if (!ghost) return c.json({ error: 'Ghost wallet not found' }, 404);
  if (!canAccessGhostWallet(ghost, caller)) return c.json({ error: 'Forbidden' }, 403);

  await prisma.ghostWallet.delete({ where: { id: ghost.id } });
  return c.json({ deleted: true, id: ghost.id }, 200);
});

// ---------------- FUTURE CAPSULES (PRIVATE + SERVER REVEAL TIMING) ----------------
app.get('/api/v1/capsules', async (c) => {
  const caller = await getCallerIdentity(c);
  const orFilters: Array<Record<string, unknown>> = [];
  if (caller.userId) orFilters.push({ userId: caller.userId });
  if (caller.guestSessionId) orFilters.push({ guestSessionId: caller.guestSessionId });

  const rawCapsules =
    orFilters.length === 0
      ? []
      : await prisma.futureCapsule.findMany({
          where: { OR: orFilters },
          include: { commitment: true },
          orderBy: { createdAt: 'desc' },
          take: 50,
        });

  const now = new Date();
  const capsules = rawCapsules.map((cap) => {
    const canReveal = now >= cap.revealAt;
    const isRevealed = Boolean(cap.revealedAt);
    return {
      id: cap.id,
      title: cap.title,
      revealAt: cap.revealAt,
      createdAt: cap.createdAt,
      isRevealed,
      canReveal,
      commitmentHash: cap.commitmentHash,
      commitmentStatus: cap.commitment?.signature ? 'SUBMITTED' : 'PREPARED_NOT_SUBMITTED',
      // Only expose thesis/outcome once revealed
      ...(isRevealed
        ? {
            hypotheticalAction: cap.hypotheticalAction,
            reasoning: cap.reasoning,
            revealOutcomeJson: cap.revealOutcomeJson,
            revealedAt: cap.revealedAt,
          }
        : {}),
    };
  });

  return c.json(toJsonSafe({ capsules }));
});

app.post('/api/v1/capsules', async (c) => {
  const caller = await getCallerIdentity(c);
  const body = await c.req.json();
  const parsed = z
    .object({
      title: z.string().min(1).max(120),
      selectedAssets: z.array(z.string()).min(1),
      hypotheticalAction: z.string().min(1).max(500),
      reasoning: z.string().min(1).max(2000),
      revealDays: z.number().int().min(1).max(365).default(30),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid capsule payload' }, 400);

  const saltHex = randomBytes(16).toString('hex');
  const commitmentPayload = JSON.stringify({
    title: parsed.data.title,
    hypotheticalAction: parsed.data.hypotheticalAction,
    saltHex,
  });
  const commitmentHash = createHash('sha256').update(commitmentPayload).digest('hex');
  const revealAt = new Date(Date.now() + parsed.data.revealDays * 24 * 60 * 60 * 1000);

  const capsule = await prisma.futureCapsule.create({
    data: {
      userId: caller.userId,
      guestSessionId: caller.userId ? null : caller.guestSessionId,
      title: parsed.data.title,
      selectedAssetsJson: parsed.data.selectedAssets,
      hypotheticalAction: parsed.data.hypotheticalAction,
      reasoning: parsed.data.reasoning,
      marketContextJson: { capturedAt: new Date().toISOString() },
      revealAt,
      saltHex,
      commitmentHash,
      isPublic: false,
    },
  });

  await prisma.onchainCommitment.create({
    data: {
      capsuleId: capsule.id,
      network: 'devnet',
      memoPayload: `FORKMORROW_CAPSULE_V1:${commitmentHash}`,
      commitmentHash,
      status: 'PREPARED_NOT_SUBMITTED',
    },
  });

  return c.json(
    toJsonSafe({
      capsule: {
        id: capsule.id,
        title: capsule.title,
        revealAt: capsule.revealAt,
        commitmentHash: capsule.commitmentHash,
        commitmentStatus: 'PREPARED_NOT_SUBMITTED',
        isRevealed: false,
      },
    }),
    201
  );
});

app.post('/api/v1/capsules/:id/reveal', async (c) => {
  const id = c.req.param('id');
  const caller = await getCallerIdentity(c);
  const capsule = await prisma.futureCapsule.findUnique({ where: { id } });
  if (!capsule) return c.json({ error: 'Capsule not found' }, 404);
  if (!ownsPrivateResource(capsule, caller)) {
    return c.json({ error: 'Forbidden' }, 403);
  }
  if (new Date() < capsule.revealAt) {
    return c.json(
      {
        error: 'Capsule is still locked until its reveal date.',
        revealAt: capsule.revealAt.toISOString(),
      },
      403
    );
  }

  const revealed = await prisma.futureCapsule.update({
    where: { id },
    data: {
      revealedAt: capsule.revealedAt ?? new Date(),
      revealOutcomeJson: capsule.revealOutcomeJson ?? {
        revealedAt: new Date().toISOString(),
        note: 'Capsule unlocked on schedule. Compare your original thesis against current market conditions.',
      },
    },
  });

  return c.json(toJsonSafe({ capsule: revealed }));
});

// ---------------- WEEKLY WALLET STORY ----------------
app.get('/api/v1/weekly-story', async (c) => {
  const address = c.req.query('address');
  const caller = await getCallerIdentity(c);
  const weekEnd = new Date();
  const weekStart = new Date(weekEnd.getTime() - 7 * 24 * 60 * 60 * 1000);

  if (!address) {
    return c.json({
      isQuiet: true,
      weekStart: weekStart.toISOString(),
      weekEnd: weekEnd.toISOString(),
      message: 'Select or reconstruct a Solana wallet in Time Machine to generate its 7-day story.',
    });
  }

  const wallet = await prisma.wallet.findUnique({
    where: { address_network: { address, network: 'mainnet-beta' } },
  });
  if (!wallet) {
    return c.json({
      isQuiet: true,
      address,
      weekStart: weekStart.toISOString(),
      weekEnd: weekEnd.toISOString(),
      message: 'This wallet has not been reconstructed yet. Load it in Time Machine first.',
    });
  }

  const txs = await prisma.historicalTransaction.findMany({
    where: {
      walletId: wallet.id,
      blockTime: { gte: weekStart, lte: weekEnd },
    },
    orderBy: { blockTime: 'desc' },
  });

  const totalFeesLamports = txs.reduce((acc, t) => acc + t.feeLamports, 0n);
  const protocols = Array.from(new Set(txs.map((t) => t.protocolSlug).filter(Boolean)));
  const notableSwap =
    txs.find((t) => t.succeeded && t.classification.includes('SWAP')) ??
    txs.find((t) => t.succeeded) ??
    txs[0] ??
    null;

  let hideAddresses = true;
  if (caller.userId) {
    const user = await prisma.user.findUnique({ where: { id: caller.userId } });
    const prefs = (user?.preferences as Partial<PrivacyPreferences> | null) ?? DEFAULT_PRIVACY;
    hideAddresses = prefs.hideAddressesOnShare ?? true;
  } else {
    hideAddresses = readGuestPrivacy(c, env.AUTH_SECRET).hideAddressesOnShare;
  }

  return c.json(
    toJsonSafe({
      isQuiet: txs.length === 0,
      address,
      weekStart: weekStart.toISOString(),
      weekEnd: weekEnd.toISOString(),
      stats: {
        transactionCount: txs.length,
        totalFeesSol: (Number(totalFeesLamports) / 1e9).toFixed(6),
        protocolsUsed: protocols,
      },
      notableDecision: notableSwap
        ? {
            signature: notableSwap.signature,
            summary: notableSwap.summary,
            classification: notableSwap.classification,
            blockTime: notableSwap.blockTime,
            isReplayable: Boolean(notableSwap.succeeded && notableSwap.classification.includes('SWAP')),
          }
        : null,
      sharePreview: {
        maskedWallet: hideAddresses ? `${address.slice(0, 4)}…${address.slice(-4)}` : address,
        headline:
          txs.length === 0
            ? 'Quiet week on Solana — 0 transactions recorded.'
            : `${txs.length} verified Solana transactions across ${protocols.length || 1} protocol(s).`,
      },
    })
  );
});

// ---------------- DECISION DNA ----------------
app.get('/api/v1/decision-dna/:address', async (c) => {
  const address = c.req.param('address');
  const wallet = await prisma.wallet.findUnique({
    where: { address_network: { address, network: 'mainnet-beta' } },
    include: { ledgerEvents: true },
  });
  if (!wallet) return c.json({ error: 'Wallet not found' }, 404);

  const events = wallet.ledgerEvents.map((e) => ({
    id: e.id,
    signature: e.transactionId ?? e.id,
    network: e.network,
    slot: Number(e.slot),
    txIndex: e.txIndex,
    ixIndex: e.ixIndex,
    innerIxIndex: e.innerIxIndex,
    blockTime: e.blockTime ? Math.floor(e.blockTime.getTime() / 1000) : null,
    eventType: e.eventType,
    mintAddress: e.mintAddress,
    decimals: 9,
    amountBase: e.amountBase,
    direction: e.direction as 'INFLOW' | 'OUTFLOW' | 'FEE' | 'NEUTRAL',
    isExternalFlow: e.eventType.startsWith('EXTERNAL_'),
    protocolSlug: e.protocolSlug ?? 'unknown-program',
    succeeded: true,
    evidenceLevel: 'VERIFIED_HISTORICAL_STATE' as const,
  }));

  return c.json({ dna: computeDecisionDna(events) });
});

// ---------------- BILLING (SANDBOX) ----------------
app.get('/api/v1/billing/plans', async (c) => {
  const plans = await prisma.plan.findMany({ where: { isActive: true } });
  return c.json({ plans });
});

// ---------------- ADMIN (STRICT RBAC) ----------------
app.use('/api/v1/admin/*', async (c, next) => {
  const user = await getSessionUser(c);
  if (!user) return c.json({ error: 'Authentication required' }, 401);
  if (user.role !== 'ADMIN') return c.json({ error: 'Forbidden: Admin role required' }, 403);
  await next();
});

app.get('/api/v1/admin/overview', async (c) => {
  const [usersCount, walletsCount, txCount, universesCount, simCount, replaysCount, capsulesCount] =
    await Promise.all([
      prisma.user.count(),
      prisma.wallet.count(),
      prisma.historicalTransaction.count(),
      prisma.universe.count(),
      prisma.simulationRun.count(),
      prisma.replayAttempt.count(),
      prisma.futureCapsule.count(),
    ]);

  return c.json(
    toJsonSafe({
      metrics: { usersCount, walletsCount, txCount, universesCount, simCount, replaysCount, capsulesCount },
      coingeckoQuota: coingecko.getQuotaSnapshot(),
      protocols: protocolRegistry.getCompatibilityMatrix(),
    })
  );
});

// ---------------- PRIVACY-SAFE FUNNEL ANALYTICS ----------------
app.post('/api/v1/analytics/track', async (c) => {
  const caller = await getCallerIdentity(c);
  if (caller.userId) {
    const user = await prisma.user.findUnique({
      where: { id: caller.userId },
      select: { preferences: true },
    });
    const prefs = (user?.preferences as { analyticsEnabled?: boolean } | null) ?? null;
    if (prefs?.analyticsEnabled === false) {
      return c.json({ ok: true, skipped: 'opted_out' }, 200);
    }
  }

  const body = await c.req.json();
  const parsed = z
    .object({
      eventName: z.string(),
      visitId: z.string().max(128).optional(),
      interactionKey: z.string().max(128).optional(),
      dedupeKey: z.string().max(128).optional(),
      properties: z.record(z.unknown()).optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid analytics payload' }, 400);

  const sanitized = sanitizeAnalyticsPayload(parsed.data);
  if (!sanitized.ok) {
    return c.json({ error: sanitized.error ?? 'Event payload rejected by analytics allowlist' }, 400);
  }

  const guestId =
    caller.guestSessionId ??
    (!caller.userId
      ? ensureGuestSessionId(c, env.AUTH_SECRET, env.NODE_ENV === 'production')
      : null);
  const sessionKey = caller.userId ? `u:${caller.userId}` : guestId!;
  const scopedInteractionKey = sanitized.opaqueInteractionKey
    ? `${sessionKey}:${parsed.data.eventName}:${sanitized.opaqueInteractionKey}`
    : null;

  try {
    await prisma.analyticsEvent.create({
      data: {
        userId: caller.userId,
        sessionId: guestId ?? sessionKey,
        visitId: sanitized.opaqueVisitId ?? null,
        interactionKey: scopedInteractionKey,
        schemaVersion: 2,
        eventName: parsed.data.eventName,
        properties: sanitized.sanitizedProps,
      },
    });
    return c.json({ ok: true, deduplicated: false }, 201);
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'P2002') {
      return c.json({ ok: true, deduplicated: true }, 200);
    }
    throw err;
  }
});

app.get('/api/v1/analytics/funnel', async (c) => {
  const targetNames = [
    'demo_started',
    'valid_decision_preview',
    'consequence_revealed',
    'second_decision_completed',
    'replay_completed',
    'personal_wallet_started',
    'saved_timeline_resumed',
  ];
  const allEvents: Array<{
    id: string;
    userId: string | null;
    sessionId: string | null;
    visitId: string | null;
    schemaVersion: number;
    eventName: string;
    createdAt: Date;
  }> = [];

  let cursorId: string | undefined = undefined;
  while (true) {
    const batch: typeof allEvents = await prisma.analyticsEvent.findMany({
      where: { eventName: { in: targetNames } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 2000,
      ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
      select: {
        id: true,
        userId: true,
        sessionId: true,
        visitId: true,
        schemaVersion: true,
        eventName: true,
        createdAt: true,
      },
    });
    if (batch.length === 0) break;
    allEvents.push(...batch);
    if (batch.length < 2000) break;
    cursorId = batch[batch.length - 1]?.id;
  }

  return c.json(computeFunnelMetrics(allEvents, Date.now()));
});

// ---------------- MULTI-WALLET WORKSPACE ----------------
function shortWalletLabel(address: string, nickname: string | null): string {
  return nickname?.trim() || `${address.slice(0, 4)}…${address.slice(-4)}`;
}

async function getWorkspaceWalletsForCaller(
  userId: string | null,
  guestSessionId: string | null,
): Promise<WorkspaceWalletSummary[]> {
  const results: WorkspaceWalletSummary[] = [];

  if (userId) {
    const linked = await prisma.$queryRaw<
      Array<{
        id: string;
        address: string;
        network: string;
        nickname: string | null;
        verifiedAt: Date;
        lastSyncedSlot: bigint | null;
      }>
    >`
      SELECT w."id", w."address", w."network", wo."nickname", wo."verifiedAt", w."lastSyncedSlot"
      FROM "WalletOwnership" wo
      JOIN "Wallet" w ON w."id" = wo."walletId"
      WHERE wo."userId" = ${userId} AND wo."unlinkedAt" IS NULL
      ORDER BY wo."verifiedAt" ASC
    `;
    for (const row of linked) {
      results.push({
        walletId: row.id,
        address: row.address,
        network: row.network,
        nickname: shortWalletLabel(row.address, row.nickname),
        relationship: 'LINKED',
        verifiedAt: row.verifiedAt.toISOString(),
        lastSyncedSlot: row.lastSyncedSlot != null ? String(row.lastSyncedSlot) : null,
        lastActivityAt: null,
        completenessPct: row.lastSyncedSlot != null ? 100 : 0,
        savedTimelinesCount: 0,
      });
    }

    const watched = await prisma.$queryRaw<
      Array<{ id: string; address: string; network: string; nickname: string | null; lastSyncedSlot: bigint | null }>
    >`
      SELECT w."id", w."address", w."network", ww."nickname", w."lastSyncedSlot"
      FROM "WatchedWallet" ww
      JOIN "Wallet" w ON w."id" = ww."walletId"
      WHERE ww."userId" = ${userId}
      ORDER BY ww."createdAt" ASC
    `;
    for (const row of watched) {
      results.push({
        walletId: row.id,
        address: row.address,
        network: row.network,
        nickname: shortWalletLabel(row.address, row.nickname),
        relationship: 'WATCHED',
        verifiedAt: null,
        lastSyncedSlot: row.lastSyncedSlot != null ? String(row.lastSyncedSlot) : null,
        lastActivityAt: null,
        completenessPct: row.lastSyncedSlot != null ? 100 : 0,
        savedTimelinesCount: 0,
      });
    }
  } else if (guestSessionId) {
    const watched = await prisma.$queryRaw<
      Array<{ id: string; address: string; network: string; nickname: string | null; lastSyncedSlot: bigint | null }>
    >`
      SELECT w."id", w."address", w."network", ww."nickname", w."lastSyncedSlot"
      FROM "WatchedWallet" ww
      JOIN "Wallet" w ON w."id" = ww."walletId"
      WHERE ww."guestSessionId" = ${guestSessionId}
      ORDER BY ww."createdAt" ASC
    `;
    for (const row of watched) {
      results.push({
        walletId: row.id,
        address: row.address,
        network: row.network,
        nickname: shortWalletLabel(row.address, row.nickname),
        relationship: 'WATCHED',
        verifiedAt: null,
        lastSyncedSlot: row.lastSyncedSlot != null ? String(row.lastSyncedSlot) : null,
        lastActivityAt: null,
        completenessPct: row.lastSyncedSlot != null ? 100 : 0,
        savedTimelinesCount: 0,
      });
    }
  }

  return deduplicateWallets(results);
}

app.get('/api/v1/wallets/workspace', async (c) => {
  const caller = await getCallerIdentity(c);
  const user = caller.userId ? await getSessionUser(c) : null;
  const wallets = await getWorkspaceWalletsForCaller(caller.userId, caller.guestSessionId);
  return c.json({
    wallets,
    primaryWalletAddress: user?.primaryWallet ?? null,
    // Browser wallet adapter is the sole source of truth for active signer
    activeSignerAddress: null,
    authenticated: Boolean(caller.userId),
    guestActive: !caller.userId && Boolean(caller.guestSessionId),
  });
});

app.post('/api/v1/wallets/watch', async (c) => {
  const body = await c.req.json();
  const parsed = z
    .object({
      address: z.string().trim().min(32).max(64),
      network: z.enum(['mainnet-beta', 'devnet']).default('mainnet-beta'),
      nickname: z.string().trim().max(60).optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid wallet address or network' }, 400);

  const caller = await getCallerIdentity(c);
  const guestSessionId = caller.userId
    ? null
    : (caller.guestSessionId ?? ensureGuestSessionId(c, env.AUTH_SECRET, env.NODE_ENV === 'production'));
  const { address, network, nickname } = parsed.data;
  const cleanNickname = nickname && nickname.length > 0 ? nickname : null;

  const wallet = await prisma.wallet.upsert({
    where: { address_network: { address, network } },
    update: {},
    create: { address, network },
  });

  if (caller.userId) {
    const existingLinked = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "WalletOwnership"
      WHERE "userId" = ${caller.userId} AND "walletId" = ${wallet.id} AND "unlinkedAt" IS NULL
      LIMIT 1
    `;
    if (existingLinked.length > 0) {
      return c.json({
        ok: true,
        alreadyLinked: true,
        wallet: {
          id: wallet.id,
          address: wallet.address,
          network: wallet.network,
          nickname: cleanNickname,
          relationship: 'LINKED' as const,
        },
      });
    }

    const rowId = `ww_${crypto.randomUUID().replace(/-/g, '')}`;
    await prisma.$executeRaw`
      INSERT INTO "WatchedWallet" ("id", "userId", "walletId", "nickname", "createdAt", "updatedAt")
      VALUES (${rowId}, ${caller.userId}, ${wallet.id}, ${cleanNickname}, NOW(), NOW())
      ON CONFLICT ("userId", "walletId")
      DO UPDATE SET "nickname" = COALESCE(EXCLUDED."nickname", "WatchedWallet"."nickname"), "updatedAt" = NOW()
    `;
  } else if (guestSessionId) {
    const rowId = `ww_${crypto.randomUUID().replace(/-/g, '')}`;
    await prisma.$executeRaw`
      INSERT INTO "WatchedWallet" ("id", "guestSessionId", "walletId", "nickname", "createdAt", "updatedAt")
      VALUES (${rowId}, ${guestSessionId}, ${wallet.id}, ${cleanNickname}, NOW(), NOW())
      ON CONFLICT ("guestSessionId", "walletId")
      DO UPDATE SET "nickname" = COALESCE(EXCLUDED."nickname", "WatchedWallet"."nickname"), "updatedAt" = NOW()
    `;
  }

  return c.json(
    {
      ok: true,
      wallet: {
        id: wallet.id,
        address: wallet.address,
        network: wallet.network,
        nickname: cleanNickname,
        relationship: 'WATCHED' as const,
      },
    },
    201,
  );
});

app.delete('/api/v1/wallets/watch/:address', async (c) => {
  const caller = await getCallerIdentity(c);
  if (!caller.userId && !caller.guestSessionId) {
    return c.json({ error: 'No active workspace session' }, 401);
  }
  const address = c.req.param('address');
  const network = c.req.query('network') ?? 'mainnet-beta';
  const wallet = await prisma.wallet.findUnique({
    where: { address_network: { address, network } },
  });
  if (!wallet) return c.json({ ok: true });

  if (caller.userId) {
    await prisma.$executeRaw`
      DELETE FROM "WatchedWallet" WHERE "userId" = ${caller.userId} AND "walletId" = ${wallet.id}
    `;
  } else if (caller.guestSessionId) {
    await prisma.$executeRaw`
      DELETE FROM "WatchedWallet" WHERE "guestSessionId" = ${caller.guestSessionId} AND "walletId" = ${wallet.id}
    `;
  }
  return c.json({ ok: true });
});

app.post('/api/v1/wallets/link/challenge', async (c) => {
  const caller = await getCallerIdentity(c);
  if (!caller.userId) {
    return c.json({ error: 'Sign in with your primary wallet before linking another wallet' }, 401);
  }
  const body = await c.req.json();
  const parsed = z
    .object({
      address: z.string().trim().min(32).max(64),
      network: z.enum(['mainnet-beta', 'devnet']).default('mainnet-beta'),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid wallet address' }, 400);

  const { address, network } = parsed.data;
  const existingOwners = await prisma.$queryRaw<Array<{ userId: string }>>`
    SELECT wo."userId"
    FROM "WalletOwnership" wo
    JOIN "Wallet" w ON w."id" = wo."walletId"
    WHERE w."address" = ${address} AND w."network" = ${network} AND wo."unlinkedAt" IS NULL
  `;
  if (existingOwners.some((o) => o.userId !== caller.userId)) {
    return c.json(
      { error: 'This wallet is already linked to another Forkmorrow account.' },
      409,
    );
  }
  if (existingOwners.some((o) => o.userId === caller.userId)) {
    return c.json(
      { error: 'This wallet is already linked to your account.' },
      409,
    );
  }

  const { domain, uri } = resolveChallengeOrigin(c);
  const baseChallenge = createWalletChallenge(address, domain, 5 * 60_000, uri);
  const linkMessage = `${baseChallenge.message}\nAction: Link wallet to Forkmorrow account\nTargetAccount: ${caller.userId}\nNetwork: ${network}`;

  const created = await prisma.walletChallenge.create({
    data: {
      address: baseChallenge.address,
      nonce: baseChallenge.nonce,
      domain: baseChallenge.domain,
      message: linkMessage,
      expiresAt: baseChallenge.expiresAt,
    },
  });
  await prisma.$executeRaw`
    UPDATE "WalletChallenge"
    SET "purpose" = 'LINK_WALLET', "targetUserId" = ${caller.userId}
    WHERE "id" = ${created.id}
  `;

  return c.json({
    nonce: created.nonce,
    message: created.message,
    expiresAt: created.expiresAt.toISOString(),
  });
});

app.post('/api/v1/wallets/link/verify', async (c) => {
  const caller = await getCallerIdentity(c);
  if (!caller.userId) {
    return c.json({ error: 'Sign in with your primary wallet before linking another wallet' }, 401);
  }

  const body = await c.req.json();
  const parsed = z
    .object({
      address: z.string().trim().min(32).max(64),
      network: z.enum(['mainnet-beta', 'devnet']).default('mainnet-beta'),
      nonce: z.string().min(8),
      signature: z.string().min(16),
      nickname: z.string().trim().max(60).optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid link verification payload' }, 400);

  const { address, network, nonce, signature, nickname } = parsed.data;
  const challenge = await prisma.walletChallenge.findUnique({ where: { nonce } });
  if (
    !challenge ||
    challenge.address !== address ||
    challenge.usedAt !== null ||
    challenge.expiresAt < new Date()
  ) {
    return c.json({ error: 'Link challenge expired, invalid, or already used' }, 401);
  }

  const metaRows = await prisma.$queryRaw<Array<{ purpose: string; targetUserId: string | null }>>`
    SELECT "purpose", "targetUserId" FROM "WalletChallenge" WHERE "id" = ${challenge.id} LIMIT 1
  `;
  const meta = metaRows[0];
  if (!meta || meta.purpose !== 'LINK_WALLET' || meta.targetUserId !== caller.userId) {
    return c.json({ error: 'Link challenge does not match this account or action' }, 403);
  }

  const valid = verifySolanaSignature({
    address,
    message: challenge.message,
    signatureBase58: signature,
  });
  if (!valid) return c.json({ error: 'Invalid Ed25519 signature' }, 401);

  await prisma.walletChallenge.update({
    where: { id: challenge.id },
    data: { usedAt: new Date() },
  });

  const wallet = await prisma.wallet.upsert({
    where: { address_network: { address, network } },
    update: {},
    create: { address, network },
  });

  const existingActive = await prisma.$queryRaw<Array<{ id: string; userId: string }>>`
    SELECT "id", "userId" FROM "WalletOwnership"
    WHERE "walletId" = ${wallet.id} AND "unlinkedAt" IS NULL
  `;
  if (existingActive.some((o) => o.userId !== caller.userId)) {
    return c.json(
      { error: 'This wallet is already linked to another Forkmorrow account.' },
      409,
    );
  }
  if (existingActive.some((o) => o.userId === caller.userId)) {
    return c.json(
      { error: 'This wallet is already linked to your account.' },
      409,
    );
  }

  const cleanNickname = nickname && nickname.length > 0 ? nickname : null;
  const ownership = await prisma.walletOwnership.create({
    data: {
      userId: caller.userId,
      walletId: wallet.id,
    },
  });
  if (cleanNickname) {
    await prisma.$executeRaw`
      UPDATE "WalletOwnership" SET "nickname" = ${cleanNickname} WHERE "id" = ${ownership.id}
    `;
  }
  await prisma.$executeRaw`
    DELETE FROM "WatchedWallet" WHERE "userId" = ${caller.userId} AND "walletId" = ${wallet.id}
  `;

  return c.json(
    {
      ok: true,
      linkedWallet: {
        id: wallet.id,
        address: wallet.address,
        network: wallet.network,
        nickname: cleanNickname,
        relationship: 'LINKED' as const,
        verifiedAt: ownership.verifiedAt.toISOString(),
      },
    },
    201,
  );
});

app.patch('/api/v1/wallets/:address/nickname', async (c) => {
  const caller = await getCallerIdentity(c);
  if (!caller.userId && !caller.guestSessionId) {
    return c.json({ error: 'No active workspace session' }, 401);
  }
  const address = c.req.param('address');
  const body = await c.req.json();
  const parsed = z
    .object({
      nickname: z.string().trim().max(60).nullable(),
      network: z.enum(['mainnet-beta', 'devnet']).default('mainnet-beta'),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid nickname payload' }, 400);

  const wallet = await prisma.wallet.findUnique({
    where: { address_network: { address, network: parsed.data.network } },
  });
  if (!wallet) return c.json({ error: 'Wallet not found' }, 404);

  const cleanNickname =
    parsed.data.nickname && parsed.data.nickname.length > 0 ? parsed.data.nickname : null;

  if (caller.userId) {
    const updatedLinked = await prisma.$executeRaw`
      UPDATE "WalletOwnership"
      SET "nickname" = ${cleanNickname}
      WHERE "userId" = ${caller.userId} AND "walletId" = ${wallet.id} AND "unlinkedAt" IS NULL
    `;
    if (Number(updatedLinked) > 0) {
      return c.json({ ok: true, nickname: cleanNickname });
    }
    await prisma.$executeRaw`
      UPDATE "WatchedWallet"
      SET "nickname" = ${cleanNickname}, "updatedAt" = NOW()
      WHERE "userId" = ${caller.userId} AND "walletId" = ${wallet.id}
    `;
    return c.json({ ok: true, nickname: cleanNickname });
  }

  await prisma.$executeRaw`
    UPDATE "WatchedWallet"
    SET "nickname" = ${cleanNickname}, "updatedAt" = NOW()
    WHERE "guestSessionId" = ${caller.guestSessionId} AND "walletId" = ${wallet.id}
  `;
  return c.json({ ok: true, nickname: cleanNickname });
});

app.delete('/api/v1/wallets/link/:address', async (c) => {
  const caller = await getCallerIdentity(c);
  if (!caller.userId) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  const address = c.req.param('address');
  const network = c.req.query('network') ?? 'mainnet-beta';
  const user = await getSessionUser(c);
  if (user?.primaryWallet === address) {
    return c.json(
      { error: 'Primary sign-in wallet cannot be unlinked. Sign out to switch accounts.' },
      400,
    );
  }

  const wallet = await prisma.wallet.findUnique({
    where: { address_network: { address, network } },
  });
  if (!wallet) return c.json({ ok: true });

  await prisma.$executeRaw`
    UPDATE "WalletOwnership"
    SET "unlinkedAt" = NOW()
    WHERE "userId" = ${caller.userId} AND "walletId" = ${wallet.id} AND "unlinkedAt" IS NULL
  `;
  return c.json({ ok: true });
});

app.get('/api/v1/wallets/overview', async (c) => {
  const caller = await getCallerIdentity(c);
  const network = c.req.query('network') ?? 'mainnet-beta';
  const compareA = c.req.query('compareA')?.trim() || null;
  const compareB = c.req.query('compareB')?.trim() || null;

  const allWallets = await getWorkspaceWalletsForCaller(caller.userId, caller.guestSessionId);
  const wallets = allWallets.filter((w) => w.network === network);
  if (wallets.length === 0) {
    return c.json({
      wallets: [],
      overview: buildMultiWalletOverview([], []),
      activity: [],
      comparison: null,
    });
  }

  const walletIds = wallets.map((w) => w.walletId);
  const walletMap = new Map(wallets.map((w) => [w.walletId, w]));

  const txRows = await prisma.historicalTransaction.findMany({
    where: { walletId: { in: walletIds }, network },
    orderBy: [{ blockTime: 'desc' }, { slot: 'desc' }],
    take: 150,
    select: {
      walletId: true,
      signature: true,
      slot: true,
      blockTime: true,
      succeeded: true,
      feeLamports: true,
      classification: true,
      rawJson: true,
    },
  });

  const participations: WalletTxParticipation[] = txRows.map((tx) => {
    const w = walletMap.get(tx.walletId);
    const payload = (tx.rawJson as Record<string, unknown> | null) ?? {};
    const decoded = Array.isArray(payload.decodedEvents)
      ? (payload.decodedEvents as Array<Record<string, unknown>>)
      : [];

    const legs: TransferLegInput[] = decoded.map((ev) => {
      const mint =
        typeof ev.tokenOutMint === 'string'
          ? ev.tokenOutMint
          : typeof ev.tokenInMint === 'string'
            ? ev.tokenInMint
            : typeof ev.mint === 'string'
              ? ev.mint
              : null;
      const amountBase =
        typeof ev.amountOutBase === 'string'
          ? ev.amountOutBase
          : typeof ev.amountInBase === 'string'
            ? ev.amountInBase
            : typeof ev.amountBase === 'string'
              ? ev.amountBase
              : null;
      const verifiedDecimals =
        typeof ev.decimals === 'number'
          ? ev.decimals
          : mint === 'So11111111111111111111111111111111111111112'
            ? 9
            : null;
      const rawDir = typeof ev.direction === 'string' ? ev.direction.toUpperCase() : '';
      const direction: TransferLegInput['direction'] =
        rawDir === 'OUT' || rawDir === 'OUTFLOW'
          ? 'OUTFLOW'
          : rawDir === 'IN' || rawDir === 'INFLOW'
            ? 'INFLOW'
            : 'NEUTRAL';
      return {
        mint,
        amountBase,
        decimals: verifiedDecimals,
        decimalsVerified: verifiedDecimals !== null,
        direction,
        actionType: typeof ev.actionType === 'string' ? ev.actionType : tx.classification || 'UNKNOWN',
        sourceOwner: typeof ev.sourceOwner === 'string' ? ev.sourceOwner : null,
        destinationOwner: typeof ev.destinationOwner === 'string' ? ev.destinationOwner : null,
      };
    });

    const firstLeg = legs[0];
    return {
      network,
      signature: tx.signature,
      slot: Number(tx.slot),
      blockTime: tx.blockTime ? tx.blockTime.toISOString() : null,
      walletAddress: w?.address ?? '',
      walletLabel: w?.nickname || 'Wallet',
      direction: firstLeg?.direction ?? 'NEUTRAL',
      classification: tx.classification || 'UNKNOWN',
      mint: firstLeg?.mint ?? null,
      amountBase: firstLeg?.amountBase ?? null,
      decimals: firstLeg?.decimals ?? null,
      decimalsVerified: firstLeg?.decimalsVerified ?? false,
      sourceOwner: firstLeg?.sourceOwner ?? null,
      destinationOwner: firstLeg?.destinationOwner ?? null,
      legs: legs.length > 0 ? legs : undefined,
      feeLamports: String(tx.feeLamports ?? 0),
      succeeded: tx.succeeded,
    };
  });

  const truncatedHistory = txRows.length >= 150;
  const activity = aggregateMultiWalletActivity(participations);

  // Prefer verified complete ledger checkpoints; tx post-balances alone are scoped and NOT complete wallet snapshots
  const snapshots: RecordedWalletBalanceSnapshot[] = [];
  for (const w of wallets) {
    const checkpoint = await prisma.ledgerCheckpoint.findFirst({
      where: { walletId: w.walletId, network },
      orderBy: [{ slot: 'desc' }],
      select: { slot: true, blockTime: true, balancesJson: true, completenessStatus: true },
    });

    if (checkpoint && checkpoint.balancesJson && typeof checkpoint.balancesJson === 'object') {
      const balancesObj = checkpoint.balancesJson as Record<string, unknown>;
      const balancesByMint: Record<string, RecordedMintBalance> = {};
      for (const [mint, val] of Object.entries(balancesObj)) {
        if (typeof val === 'string') {
          const dec = mint === 'So11111111111111111111111111111111111111112' ? 9 : null;
          balancesByMint[mint] = {
            amountBase: val,
            decimals: dec,
            decimalsVerified: dec !== null,
          };
        } else if (val && typeof val === 'object') {
          const rec = val as Record<string, unknown>;
          const dec =
            typeof rec.decimals === 'number'
              ? rec.decimals
              : mint === 'So11111111111111111111111111111111111111112'
                ? 9
                : null;
          balancesByMint[mint] = {
            amountBase: String(rec.amountBase ?? rec.amountBaseUnits ?? '0'),
            decimals: dec,
            decimalsVerified: dec !== null,
          };
        }
      }
      const isComplete = checkpoint.completenessStatus === 'COMPLETE';
      snapshots.push({
        walletAddress: w.address,
        network,
        completenessPct: isComplete ? 100 : 50,
        snapshotSlot: Number(checkpoint.slot),
        snapshotTimestamp: checkpoint.blockTime ? checkpoint.blockTime.toISOString() : null,
        snapshotSource: 'LEDGER_CHECKPOINT',
        isCompleteWalletSnapshot: isComplete,
        balancesByMint,
      });
      continue;
    }

    const latestTx = await prisma.historicalTransaction.findFirst({
      where: { walletId: w.walletId, network },
      orderBy: [{ blockTime: 'desc' }, { slot: 'desc' }],
      select: { slot: true, blockTime: true, rawJson: true },
    });
    const payload = (latestTx?.rawJson as Record<string, unknown> | null) ?? {};
    const postBalances = Array.isArray(payload.postBalances)
      ? (payload.postBalances as Array<Record<string, unknown>>)
      : null;

    if (!postBalances || postBalances.length === 0) {
      snapshots.push({
        walletAddress: w.address,
        network,
        completenessPct: 0,
        snapshotSlot: latestTx?.slot ? Number(latestTx.slot) : null,
        snapshotTimestamp: latestTx?.blockTime ? latestTx.blockTime.toISOString() : null,
        snapshotSource: 'MISSING',
        isCompleteWalletSnapshot: false,
        balancesByMint: {},
      });
    } else {
      const balancesByMint: Record<string, RecordedMintBalance> = {};
      for (const b of postBalances) {
        const mint = String(b.mint ?? 'So11111111111111111111111111111111111111112');
        const dec =
          typeof b.decimals === 'number'
            ? b.decimals
            : mint === 'So11111111111111111111111111111111111111112'
              ? 9
              : null;
        balancesByMint[mint] = {
          amountBase: String(b.amountBaseUnits ?? b.amountBase ?? '0'),
          decimals: dec,
          decimalsVerified: dec !== null,
        };
      }
      snapshots.push({
        walletAddress: w.address,
        network,
        completenessPct: 0,
        snapshotSlot: latestTx?.slot ? Number(latestTx.slot) : null,
        snapshotTimestamp: latestTx?.blockTime ? latestTx.blockTime.toISOString() : null,
        snapshotSource: 'TX_POST_BALANCE_SCOPED',
        isCompleteWalletSnapshot: false,
        balancesByMint,
      });
    }
  }

  const overview = buildMultiWalletOverview(wallets, snapshots);

  let comparison = null;
  if (compareA && compareB && compareA !== compareB) {
    const walletA = wallets.find((w) => w.address === compareA);
    const walletB = wallets.find((w) => w.address === compareB);
    if (walletA && walletB) {
      comparison = buildTwoWalletComparison(
        walletA,
        walletB,
        snapshots.find((s) => s.walletAddress === compareA),
        snapshots.find((s) => s.walletAddress === compareB),
        activity,
        { truncatedHistory, valuationTimestamp: overview.valuationTimestamp },
      );
    }
  }

  return c.json({
    wallets,
    overview,
    activity,
    comparison,
  });
});

export { app };

const port = env.PORT;
if (
  process.env.VITEST !== 'true' &&
  process.env.FORKMORROW_NO_LISTEN !== '1' &&
  !process.env.NEXT_RUNTIME &&
  !process.env.VERCEL
) {
  console.log(`[forkmorrow-api] Listening on http://localhost:${port}`);
  serve({ fetch: app.fetch, port });
}
