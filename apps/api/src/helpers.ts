import { randomBytes } from 'node:crypto';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { signCookieValue, verifySignedCookieValue } from '@forkmorrow/auth';

export const SESSION_COOKIE = 'forkmorrow_session';
export const GUEST_COOKIE = 'forkmorrow_guest';
export const PRIVACY_COOKIE = 'forkmorrow_privacy';

export interface CallerIdentity {
  userId: string | null;
  guestSessionId: string | null;
  role: 'USER' | 'ADMIN' | 'GUEST';
  primaryWallet: string | null;
}

export interface PrivacyPreferences {
  defaultPrivate: boolean;
  hideBalancesOnShare: boolean;
  hideAddressesOnShare: boolean;
}

export const DEFAULT_PRIVACY: PrivacyPreferences = {
  defaultPrivate: true,
  hideBalancesOnShare: true,
  hideAddressesOnShare: true,
};

export function ensureGuestSessionId(c: Context, authSecret: string, isProd: boolean): string {
  const signed = getCookie(c, GUEST_COOKIE);
  if (signed) {
    const val = verifySignedCookieValue(signed, authSecret);
    if (val) return val;
  }
  const newId = `guest_${randomBytes(16).toString('hex')}`;
  setCookie(c, GUEST_COOKIE, signCookieValue(newId, authSecret), {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isProd,
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
  });
  return newId;
}

export function readGuestPrivacy(c: Context, authSecret: string): PrivacyPreferences {
  const signed = getCookie(c, PRIVACY_COOKIE);
  if (!signed) return DEFAULT_PRIVACY;
  const raw = verifySignedCookieValue(signed, authSecret);
  if (!raw) return DEFAULT_PRIVACY;
  try {
    const parsed = JSON.parse(raw) as Partial<PrivacyPreferences>;
    return {
      defaultPrivate: parsed.defaultPrivate ?? true,
      hideBalancesOnShare: parsed.hideBalancesOnShare ?? true,
      hideAddressesOnShare: parsed.hideAddressesOnShare ?? true,
    };
  } catch {
    return DEFAULT_PRIVACY;
  }
}

export function writeGuestPrivacy(
  c: Context,
  prefs: PrivacyPreferences,
  authSecret: string,
  isProd: boolean
): void {
  setCookie(c, PRIVACY_COOKIE, signCookieValue(JSON.stringify(prefs), authSecret), {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isProd,
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
  });
}

export function canReadUniverse(
  universe: { isPublic: boolean; userId: string | null; guestSessionId: string | null },
  caller: CallerIdentity
): boolean {
  if (universe.isPublic) return true;
  if (caller.userId && universe.userId === caller.userId) return true;
  if (caller.guestSessionId && universe.guestSessionId === caller.guestSessionId) return true;
  return false;
}

export function ownsPrivateResource(
  resource: { userId: string | null; guestSessionId?: string | null },
  caller: CallerIdentity
): boolean {
  if (caller.userId && resource.userId === caller.userId) return true;
  if (caller.guestSessionId && resource.guestSessionId === caller.guestSessionId) return true;
  return false;
}

export function normalizeUniverseLabels<
  T extends {
    isIllustrative?: boolean;
    branches?: Array<{
      isBaseline?: boolean;
      name: string;
      events?: Array<{ notes?: string | null; status?: string }>;
    }>;
  },
>(universe: T): T {
  if (!universe.isIllustrative || !universe.branches) return universe;
  return {
    ...universe,
    branches: universe.branches.map((b) => {
      let nextName = b.name;
      if (b.isBaseline && b.name === 'Reality (Verified Baseline)') {
        nextName = 'Original example';
      } else if (!b.isBaseline && b.name === 'E2E Skip BONK Test') {
        nextName = 'Skip the BONK purchase';
      }
      const nextEvents = b.events?.map((ev) => {
        if (ev.notes && /e2e test/i.test(ev.notes)) {
          return {
            ...ev,
            notes:
              ev.status === 'SKIPPED'
                ? 'Skipped 10 SOL BONK purchase.'
                : 'Downstream BONK sale could not execute.',
          };
        }
        return ev;
      });
      return {
        ...b,
        name: nextName,
        ...(nextEvents ? { events: nextEvents } : {}),
      };
    }),
  };
}

export interface EffectivePrivacyPolicy {
  hideAddresses: boolean;
  hideBalances: boolean;
  isDerived: boolean;
  canFork: boolean;
  forkBlockedReason: string | null;
}

export function resolveEffectivePrivacy(
  universe: {
    name?: string;
    userId: string | null;
    guestSessionId: string | null;
    isPublic: boolean;
    isIllustrative: boolean;
    sourceUniverseId?: string | null;
    privacyRedactionJson?: unknown;
  },
  sourceOwnerPrefs: Partial<PrivacyPreferences> | null | undefined,
  caller: CallerIdentity
): EffectivePrivacyPolicy {
  if (universe.isIllustrative) {
    return {
      hideAddresses: false,
      hideBalances: false,
      isDerived: false,
      canFork: true,
      forkBlockedReason: null,
    };
  }

  const stored = universe.privacyRedactionJson as Partial<{
    hideAddresses: boolean;
    hideBalances: boolean;
    isDerived: boolean;
  }> | null;

  // Inherited privacy on a derived universe ALWAYS applies, even if the viewer owns the copy
  if (stored && (stored.isDerived || universe.sourceUniverseId)) {
    const hideAddresses = stored.hideAddresses ?? true;
    const hideBalances = stored.hideBalances ?? true;
    return {
      hideAddresses,
      hideBalances,
      isDerived: true,
      canFork: !hideBalances,
      forkBlockedReason: hideBalances
        ? 'This derived timeline inherits hidden balances from the original creator, so further forking is disabled.'
        : null,
    };
  }

  // Legacy derived universe fallback (restrictive without deleting or altering records)
  if (!stored && (universe.sourceUniverseId || universe.name?.endsWith('(Your Fork)'))) {
    return {
      hideAddresses: true,
      hideBalances: true,
      isDerived: true,
      canFork: false,
      forkBlockedReason:
        'This derived timeline uses restrictive privacy protection because source permissions could not be verified.',
    };
  }

  const isOwner = ownsPrivateResource(universe, caller);
  if (isOwner) {
    return {
      hideAddresses: false,
      hideBalances: false,
      isDerived: false,
      canFork: true,
      forkBlockedReason: null,
    };
  }

  // Shared non-owner viewer
  const hideAddresses = sourceOwnerPrefs?.hideAddressesOnShare ?? DEFAULT_PRIVACY.hideAddressesOnShare;
  const hideBalances = sourceOwnerPrefs?.hideBalancesOnShare ?? DEFAULT_PRIVACY.hideBalancesOnShare;
  return {
    hideAddresses,
    hideBalances,
    isDerived: false,
    canFork: !hideBalances,
    forkBlockedReason: hideBalances
      ? 'The creator hid balances on this shared universe, so forking is disabled to protect their private data.'
      : null,
  };
}

function scrubAddressFromText(text: string | null | undefined, fullAddress: string, masked: string): string | null | undefined {
  if (!text || !fullAddress) return text;
  return text.split(fullAddress).join(masked);
}

function containsSensitiveBalanceOrToken(text: string): boolean {
  return /\b\d[\d,.]*(?:\.\d+)?[KMB]?\b/i.test(text) || /\b(?:SOL|USDC|USDT|BONK|JUP)\b/i.test(text);
}

function sanitizeSharedTitle(
  text: string | null | undefined,
  neutralFallback: string,
  fullAddress: string,
  policy: EffectivePrivacyPolicy
): string {
  if (!text) return neutralFallback;
  if (policy.hideAddresses && fullAddress && text.includes(fullAddress)) {
    return neutralFallback;
  }
  if (policy.hideBalances && containsSensitiveBalanceOrToken(text)) {
    return neutralFallback;
  }
  return text;
}

function scrubBalancesFromText(text: string | null | undefined): string | null | undefined {
  if (!text) return text;
  return text.replace(/\b\d[\d,.]*(?:\.\d+)?[KMB]?\s*(?:SOL|USDC|USDT|BONK|JUP|base units)\b/gi, '[hidden]');
}

export function serializeUniverseResponse<
  T extends {
    id?: string;
    name?: string;
    description?: string | null;
    isPublic?: boolean;
    isIllustrative?: boolean;
    shareSlug?: string | null;
    sourceUniverseId?: string | null;
    userId?: string | null;
    guestSessionId?: string | null;
    createdAt?: unknown;
    updatedAt?: unknown;
    decimalsByMint?: unknown;
    wallet: { id?: string; address: string; network?: string };
    branches?: Array<{
      id?: string;
      universeId?: string;
      parentBranchId?: string | null;
      name?: string;
      forkSlot?: unknown;
      forkSignature?: string | null;
      forkEventIdentity?: string | null;
      continuationPolicy?: string;
      evidenceLevel?: string;
      isBaseline?: boolean;
      initialBalancesJson?: unknown;
      createdAt?: unknown;
      updatedAt?: unknown;
      _count?: unknown;
      events?: Array<{
        id?: string;
        branchId?: string;
        sequenceIndex?: number;
        slot?: unknown;
        blockTime?: unknown;
        originalSignature?: string | null;
        eventIdentity?: string | null;
        actionType?: string;
        protocolSlug?: string | null;
        status?: string;
        evidenceLevel?: string;
        inputAssetsJson?: unknown;
        outputAssetsJson?: unknown;
        decimalsByMintJson?: unknown;
        feeLamports?: unknown;
        valuationUsd?: unknown;
        notes?: string | null;
        isModified?: boolean;
      }>;
      dependencies?: Array<{
        id?: string;
        branchId?: string;
        sourceEventId?: string;
        targetEventId?: string;
        dependencyType?: string;
        mintAddress?: string | null;
        isSatisfied?: boolean;
        resolution?: string | null;
      }>;
      simulationRuns?: Array<{
        id?: string;
        branchId?: string;
        status?: string;
        progressPct?: number;
        completedAt?: unknown;
        manifest?: {
          id?: string;
          startingStateHash?: string | null;
          resultingStateHash?: string | null;
          continuationPolicy?: string;
          executionMode?: string;
          engineVersion?: string;
          protocolModelVersion?: string;
          priceReferencesJson?: unknown;
          assumptionsJson?: unknown;
          modifiedEventsJson?: unknown;
        } | null;
        result?: {
          id?: string;
          evidenceLevel?: string;
          finalBalancesJson?: unknown;
          netValueUsd?: unknown;
          skippedEventsCount?: number;
          failedEventsCount?: number;
          unvaluedAssetsCount?: number;
          summaryJson?: Record<string, unknown> | null;
        } | null;
        warnings?: Array<{
          id?: string;
          severity?: string;
          code?: string;
          message?: string;
          affectedEventId?: string | null;
        }>;
      }>;
    }>;
  },
>(universe: T, policy: EffectivePrivacyPolicy) {
  const fullAddr = universe.wallet.address;
  const shortAddr = `${fullAddr.slice(0, 4)}…${fullAddr.slice(-4)}`;
  const scrubAddr = (s: string | null | undefined) =>
    policy.hideAddresses ? scrubAddressFromText(s, fullAddr, shortAddr) : s;
  const scrubText = (s: string | null | undefined) => {
    const a = scrubAddr(s);
    return policy.hideBalances ? scrubBalancesFromText(a) : a;
  };

  const includeInternalOwnership = Boolean(!policy.isDerived && !policy.hideAddresses && !policy.hideBalances);
  const safeUniverseName = universe.isIllustrative || includeInternalOwnership
    ? (universe.name ?? 'Timeline')
    : sanitizeSharedTitle(universe.name, 'Shared Solana Timeline', fullAddr, policy);

  // Explicit allowlist serialization: never spread raw DB rows or expose userId/guestSessionId to recipients
  return {
    id: universe.id,
    name: scrubAddr(safeUniverseName) ?? safeUniverseName,
    description: scrubText(universe.description) ?? null,
    isPublic: universe.isPublic,
    isIllustrative: universe.isIllustrative,
    shareSlug: universe.shareSlug,
    sourceUniverseId: universe.sourceUniverseId ?? null,
    ...(includeInternalOwnership ? { userId: universe.userId ?? null, guestSessionId: universe.guestSessionId ?? null } : {}),
    isOwner: includeInternalOwnership,
    createdAt: universe.createdAt,
    updatedAt: universe.updatedAt,
    ...(universe.decimalsByMint ? { decimalsByMint: universe.decimalsByMint } : {}),
    isAddressMasked: policy.hideAddresses,
    isBalancesMasked: policy.hideBalances,
    isDerived: policy.isDerived,
    canFork: policy.canFork,
    forkBlockedReason: policy.forkBlockedReason,
    wallet: {
      id: policy.hideAddresses ? 'redacted' : universe.wallet.id,
      address: policy.hideAddresses ? shortAddr : fullAddr,
      network: universe.wallet.network,
    },
    ...(universe.branches
      ? {
          branches: universe.branches.map((b, bIdx) => {
            const safeBranchName = universe.isIllustrative || includeInternalOwnership
              ? (b.name ?? `Branch #${bIdx + 1}`)
              : sanitizeSharedTitle(
                  b.name,
                  b.isBaseline ? 'Original Shared Branch' : `Shared Branch #${bIdx + 1}`,
                  fullAddr,
                  policy
                );
            return {
              id: b.id,
              universeId: b.universeId,
              parentBranchId: b.parentBranchId ?? null,
              name: scrubAddr(safeBranchName) ?? safeBranchName,
            forkSlot: policy.hideAddresses ? null : b.forkSlot,
            forkSignature: policy.hideAddresses ? null : b.forkSignature,
            forkEventIdentity: policy.hideAddresses ? null : b.forkEventIdentity,
            continuationPolicy: b.continuationPolicy,
            evidenceLevel: b.evidenceLevel,
            isBaseline: b.isBaseline,
            initialBalancesJson: policy.hideBalances ? null : b.initialBalancesJson,
            createdAt: b.createdAt,
            updatedAt: b.updatedAt,
            ...(b._count ? { _count: b._count } : {}),
            ...(b.events
              ? {
                  events: b.events.map((ev) => ({
                    id: ev.id,
                    branchId: ev.branchId,
                    sequenceIndex: ev.sequenceIndex,
                    slot: policy.hideAddresses ? '0' : ev.slot,
                    blockTime: policy.hideAddresses ? null : ev.blockTime,
                    originalSignature: policy.hideAddresses ? null : ev.originalSignature,
                    eventIdentity: policy.hideAddresses
                      ? `redacted-ev-${ev.sequenceIndex ?? 0}`
                      : ev.eventIdentity,
                    actionType: ev.actionType,
                    protocolSlug: ev.protocolSlug,
                    status: ev.status,
                    evidenceLevel: ev.evidenceLevel,
                    inputAssetsJson: policy.hideBalances ? {} : ev.inputAssetsJson,
                    outputAssetsJson: policy.hideBalances ? {} : ev.outputAssetsJson,
                    decimalsByMintJson: ev.decimalsByMintJson,
                    feeLamports: policy.hideBalances ? '0' : ev.feeLamports,
                    valuationUsd: policy.hideBalances ? null : ev.valuationUsd,
                    notes: scrubText(ev.notes) ?? null,
                    isModified: ev.isModified,
                  })),
                }
              : {}),
            ...(b.dependencies
              ? {
                  dependencies: b.dependencies.map((d) => ({
                    id: d.id,
                    branchId: d.branchId,
                    sourceEventId: d.sourceEventId,
                    targetEventId: d.targetEventId,
                    dependencyType: d.dependencyType,
                    mintAddress: d.mintAddress,
                    isSatisfied: d.isSatisfied,
                    resolution: d.resolution,
                  })),
                }
              : {}),
            ...(b.simulationRuns
              ? {
                  simulationRuns: b.simulationRuns.map((run) => ({
                    id: run.id,
                    branchId: run.branchId,
                    status: run.status,
                    progressPct: run.progressPct,
                    completedAt: run.completedAt,
                    manifest: run.manifest
                      ? {
                          id: run.manifest.id,
                          startingStateHash: policy.hideBalances ? null : run.manifest.startingStateHash,
                          resultingStateHash: policy.hideBalances ? null : run.manifest.resultingStateHash,
                          continuationPolicy: run.manifest.continuationPolicy,
                          executionMode: run.manifest.executionMode,
                          engineVersion: run.manifest.engineVersion,
                          protocolModelVersion: run.manifest.protocolModelVersion,
                          priceReferencesJson: policy.hideBalances ? [] : run.manifest.priceReferencesJson,
                          assumptionsJson: run.manifest.assumptionsJson,
                          modifiedEventsJson: policy.hideBalances ? [] : run.manifest.modifiedEventsJson,
                        }
                      : run.manifest,
                    result: run.result
                      ? {
                          id: run.result.id,
                          evidenceLevel: run.result.evidenceLevel,
                          finalBalancesJson: policy.hideBalances ? null : run.result.finalBalancesJson,
                          netValueUsd: policy.hideBalances ? null : run.result.netValueUsd,
                          skippedEventsCount: run.result.skippedEventsCount,
                          failedEventsCount: run.result.failedEventsCount,
                          unvaluedAssetsCount: run.result.unvaluedAssetsCount,
                          summaryJson:
                            policy.hideBalances && run.result.summaryJson
                              ? {
                                  skippedCount: run.result.summaryJson.skippedCount,
                                  failedDependencyCount: run.result.summaryJson.failedDependencyCount,
                                  firstChangedEventId: run.result.summaryJson.firstChangedEventId,
                                  firstAffectedDownstreamEventId:
                                    run.result.summaryJson.firstAffectedDownstreamEventId,
                                  firstChangedSequenceIndex:
                                    run.result.summaryJson.firstChangedSequenceIndex,
                                  firstAffectedSequenceIndex:
                                    run.result.summaryJson.firstAffectedSequenceIndex,
                                  firstAffectedReason: scrubText(
                                    run.result.summaryJson.firstAffectedReason as string | undefined
                                  ),
                                  baselineNetUsd: null,
                                  alternativeNetUsd: null,
                                  netDeltaUsd: null,
                                }
                              : run.result.summaryJson,
                        }
                      : run.result,
                    warnings: run.warnings?.map((w) => ({
                      id: w.id,
                      severity: w.severity,
                      code: w.code,
                      message: scrubText(w.message) ?? w.message,
                      affectedEventId: w.affectedEventId,
                    })),
                  })),
                }
              : {}),
            };
          }),
        }
      : {}),
  };
}

export function maskUniversePayload<
  T extends Parameters<typeof serializeUniverseResponse>[0],
>(
  universe: T,
  opts: { hideAddresses: boolean; hideBalances: boolean; isOwner: boolean }
) {
  const policy: EffectivePrivacyPolicy = universe.isIllustrative
    ? { hideAddresses: false, hideBalances: false, isDerived: false, canFork: true, forkBlockedReason: null }
    : opts.isOwner
      ? { hideAddresses: false, hideBalances: false, isDerived: false, canFork: true, forkBlockedReason: null }
      : {
          hideAddresses: opts.hideAddresses,
          hideBalances: opts.hideBalances,
          isDerived: false,
          canFork: !opts.hideBalances,
          forkBlockedReason: opts.hideBalances ? 'Balances hidden by creator' : null,
        };
  return serializeUniverseResponse(universe, policy);
}

export interface ReplayRubricFeedback {
  score: number;
  strengths: string[];
  tradeoffs: string[];
  learningPoint: string;
}

/**
 * Evaluates a Blind Replay choice using scenario context (volatility, liquidity, slippage, position size, reasoning)
 * rather than fixed actionId lookup tables.
 */
export function evaluateReplayAttempt(params: {
  action: { id: string; label: string; riskNote?: string };
  cutoffContext: Record<string, unknown>;
  hiddenOutcome: Record<string, unknown>;
  reasoning?: string;
}): ReplayRubricFeedback {
  const { action, cutoffContext, hiddenOutcome, reasoning } = params;
  const labelLower = action.label.toLowerCase();
  const vol = Number(cutoffContext.recent7dVolatilityPct ?? 0);
  const slippageBps = Number(cutoffContext.estimatedSlippageBps ?? 0);
  const drawdown = Math.abs(Number(hiddenOutcome.maxDrawdown7dPct ?? hiddenOutcome.impermanentLossPct ?? 0));

  let score = 68;
  const strengths: string[] = [];
  const tradeoffs: string[] = [];

  const isPartial = labelLower.includes('25%') || labelLower.includes('50%') || labelLower.includes('half');
  const isHold = labelLower.includes('hold') || labelLower.includes('observe');
  const isAllIn = labelLower.includes('100%') || labelLower.includes('all');

  if (isPartial) {
    score += 14;
    strengths.push('Staged position sizing kept dry powder available while still participating.');
    if (vol > 25) {
      score += 4;
      strengths.push(`Accounted for elevated ${vol}% 7-day volatility before committing full capital.`);
    }
  } else if (isHold) {
    score += 10;
    strengths.push('Preserved base liquidity and avoided execution slippage.');
    if (drawdown > 10) {
      tradeoffs.push('Avoided mid-period drawdown, though missed upside if momentum resumed.');
    }
  } else if (isAllIn) {
    if (vol > 30 || drawdown > 15) {
      score -= 4;
      tradeoffs.push(
        `Full concentration exposed 100% of the position to ${vol || drawdown}% volatility and execution slippage.`
      );
    } else {
      score += 8;
      strengths.push('Committed decisively with clear directional conviction.');
    }
  } else {
    score += 10;
    strengths.push('Took a defined position aligned with available pool liquidity.');
  }

  if (slippageBps > 0) {
    tradeoffs.push(`Estimated pool slippage at cutoff was ${(slippageBps / 100).toFixed(2)}% plus network fees.`);
  }

  if (reasoning && reasoning.trim().length >= 15) {
    score += 6;
    strengths.push('Documented a clear pre-outcome thesis, making post-reveal review objective.');
  } else {
    tradeoffs.push('Adding a brief pre-decision thesis helps spot hindsight bias later.');
  }

  score = Math.max(40, Math.min(98, score));

  const learningPoint = String(
    hiddenOutcome.keyLesson ??
      'Position sizing, fee drag, and liquidity depth matter more than guessing the exact short-term top or bottom.'
  );

  return { score, strengths, tradeoffs, learningPoint };
}
