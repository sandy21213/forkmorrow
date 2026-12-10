export const ALLOWED_ANALYTICS_EVENTS = new Set([
  'demo_started',
  'valid_decision_preview',
  'consequence_revealed',
  'second_decision_completed',
  'replay_completed',
  'personal_wallet_started',
  'saved_timeline_resumed',
] as const);

export type AllowedAnalyticsEvent =
  | 'demo_started'
  | 'valid_decision_preview'
  | 'consequence_revealed'
  | 'second_decision_completed'
  | 'replay_completed'
  | 'personal_wallet_started'
  | 'saved_timeline_resumed';

export const ALLOWED_ANALYTICS_PROP_KEYS = new Set([
  'surface',
  'actionKind',
  'hasConflict',
  'stoppedEarly',
  'stepIndex',
]);

const ALLOWED_SURFACES = new Set([
  'demo',
  'time_machine',
  'compare',
  'home',
  'multiverse',
  'weekly_story',
]);

const ALLOWED_ACTION_KINDS = new Set([
  'SKIP',
  'SCALE_50',
  'CUSTOM',
  'UNCHANGED',
  'SELL_AVAILABLE',
  'CUSTOM_AMOUNT',
  'SKIP_EVENT',
  'STOP_AND_COMPARE',
]);

const OPAQUE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const SOLANA_BASE58_RE = /[1-9A-HJ-NP-Za-km-z]{32,44}/;
const TOKEN_QTY_RE = /\d+(\.\d+)?\s*(SOL|BONK|USDC|USDT|JUP|LAMPORT)/i;

export function isValidOpaqueAnalyticsId(val: string | undefined): val is string {
  if (!val) return false;
  if (!OPAQUE_ID_RE.test(val)) return false;
  if (SOLANA_BASE58_RE.test(val)) return false;
  if (TOKEN_QTY_RE.test(val)) return false;
  if (/prev-\d{5,}/.test(val)) return false;
  return true;
}

export function sanitizeAnalyticsPayload(args: {
  eventName: string;
  visitId?: string;
  interactionKey?: string;
  dedupeKey?: string;
  properties?: Record<string, unknown>;
}): {
  ok: boolean;
  error?: string;
  sanitizedProps: Record<string, string | number | boolean>;
  opaqueVisitId?: string;
  opaqueInteractionKey?: string;
} {
  if (!ALLOWED_ANALYTICS_EVENTS.has(args.eventName as AllowedAnalyticsEvent)) {
    return { ok: false, error: 'Event name not in analytics allowlist', sanitizedProps: {} };
  }

  const sanitizedProps: Record<string, string | number | boolean> = {};
  if (args.properties) {
    for (const [k, v] of Object.entries(args.properties)) {
      if (!ALLOWED_ANALYTICS_PROP_KEYS.has(k)) {
        return {
          ok: false,
          error: `Property "${k}" is not in analytics allowlist`,
          sanitizedProps: {},
        };
      }
      if (k === 'surface') {
        if (typeof v !== 'string' || !ALLOWED_SURFACES.has(v)) {
          return { ok: false, error: 'Invalid analytics surface value', sanitizedProps: {} };
        }
        sanitizedProps.surface = v;
      } else if (k === 'actionKind') {
        if (typeof v !== 'string' || !ALLOWED_ACTION_KINDS.has(v)) {
          return { ok: false, error: 'Invalid analytics actionKind value', sanitizedProps: {} };
        }
        sanitizedProps.actionKind = v;
      } else if (k === 'hasConflict' || k === 'stoppedEarly') {
        if (typeof v !== 'boolean') {
          return { ok: false, error: `Property "${k}" must be a boolean`, sanitizedProps: {} };
        }
        sanitizedProps[k] = v;
      } else if (k === 'stepIndex') {
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 99) {
          return {
            ok: false,
            error: 'Property "stepIndex" must be an integer between 0 and 99',
            sanitizedProps: {},
          };
        }
        sanitizedProps.stepIndex = v;
      }
    }
  }

  const rawInteraction = args.interactionKey ?? args.dedupeKey;
  let opaqueInteractionKey: string | undefined;
  if (rawInteraction !== undefined) {
    if (!isValidOpaqueAnalyticsId(rawInteraction)) {
      return {
        ok: false,
        error: 'interactionKey must be an opaque alphanumeric identifier (8-64 chars)',
        sanitizedProps: {},
      };
    }
    opaqueInteractionKey = rawInteraction;
  }

  let opaqueVisitId: string | undefined;
  if (args.visitId !== undefined) {
    if (!isValidOpaqueAnalyticsId(args.visitId)) {
      return {
        ok: false,
        error: 'visitId must be an opaque alphanumeric identifier (8-64 chars)',
        sanitizedProps: {},
      };
    }
    opaqueVisitId = args.visitId;
  }

  return {
    ok: true,
    sanitizedProps,
    opaqueVisitId,
    opaqueInteractionKey,
  };
}

export interface AnalyticsEventRecord {
  userId: string | null;
  sessionId: string | null;
  visitId?: string | null;
  schemaVersion?: number | null;
  eventName: string;
  createdAt: Date;
}

export interface FunnelMetricResult {
  numerator: number;
  denominator: number;
  rate: number | null;
  displayLabel: string;
  definition: string;
}

export interface FunnelMetricsReport {
  reliableSinceVersion: number;
  visitBoundaryDescription: string;
  demoToConsequence: FunnelMetricResult;
  secondDecision: FunnelMetricResult;
  returnedWithin7Days: FunnelMetricResult;
}

const HOUR_MS = 3_600_000;
const RETURN_MIN_MS = 24 * HOUR_MS;
const RETURN_MAX_MS = 168 * HOUR_MS;

export function computeFunnelMetrics(
  events: AnalyticsEventRecord[],
  nowMs: number,
  guestToUserMap?: Map<string, string>
): FunnelMetricsReport {
  const resolvePersonId = (ev: AnalyticsEventRecord): string | null => {
    if (ev.userId) return `u:${ev.userId}`;
    if (ev.sessionId) {
      const claimedUser = guestToUserMap?.get(ev.sessionId);
      if (claimedUser) return `u:${claimedUser}`;
      return `g:${ev.sessionId}`;
    }
    return null;
  };

  const sorted = [...events].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const firstDemoStart = new Map<string, number>();
  const firstConsequenceAfterDemo = new Set<string>();
  const secondDecisionAfterDemo = new Set<string>();
  const firstReplayCompleted = new Map<string, { completedAt: number; visitId: string }>();
  const visitStartTimes = new Map<string, Map<string, number>>();

  for (const ev of sorted) {
    const pid = resolvePersonId(ev);
    if (!pid) continue;
    const t = ev.createdAt.getTime();
    const version = ev.schemaVersion ?? (ev.visitId ? 2 : 1);

    // Record visit start times ONLY for v2+ events carrying a real visitId
    if (version >= 2 && ev.visitId) {
      let personVisits = visitStartTimes.get(pid);
      if (!personVisits) {
        personVisits = new Map<string, number>();
        visitStartTimes.set(pid, personVisits);
      }
      const prevStart = personVisits.get(ev.visitId);
      if (prevStart === undefined || t < prevStart) {
        personVisits.set(ev.visitId, t);
      }
    }

    if (ev.eventName === 'demo_started') {
      if (!firstDemoStart.has(pid)) firstDemoStart.set(pid, t);
    } else if (ev.eventName === 'consequence_revealed') {
      const start = firstDemoStart.get(pid);
      if (start !== undefined && t >= start) {
        firstConsequenceAfterDemo.add(pid);
      }
    } else if (ev.eventName === 'second_decision_completed') {
      const start = firstDemoStart.get(pid);
      if (start !== undefined && t >= start) {
        secondDecisionAfterDemo.add(pid);
      }
    } else if (ev.eventName === 'replay_completed') {
      // Only include in 7-day return cohort when reliable v2 visitId is present
      if (version >= 2 && ev.visitId && !firstReplayCompleted.has(pid)) {
        firstReplayCompleted.set(pid, { completedAt: t, visitId: ev.visitId });
      }
    }
  }

  let eligible7d = 0;
  let returned7d = 0;
  for (const [pid, { completedAt, visitId: completionVisitId }] of firstReplayCompleted.entries()) {
    // Must have a full 168-hour observation window
    if (nowMs - completedAt < RETURN_MAX_MS) continue;
    eligible7d++;

    const personVisits = visitStartTimes.get(pid);
    if (!personVisits) continue;
    let hasQualifyingReturn = false;
    for (const [vid, visitStartedAt] of personVisits.entries()) {
      if (vid === completionVisitId) continue; // Same-visit activity never qualifies
      const delta = visitStartedAt - completedAt;
      if (delta >= RETURN_MIN_MS && delta <= RETURN_MAX_MS) {
        hasQualifyingReturn = true;
        break;
      }
    }
    if (hasQualifyingReturn) returned7d++;
  }

  const fmtRate = (num: number, den: number): string =>
    den === 0 ? 'Not enough data' : `${((num / den) * 100).toFixed(1)}% (${num}/${den})`;

  const demoDen = firstDemoStart.size;
  return {
    reliableSinceVersion: 2,
    visitBoundaryDescription:
      'A visit ends after 30 minutes of inactivity or a new browser session. Same-visit refreshes and retries do not count as returns.',
    demoToConsequence: {
      numerator: firstConsequenceAfterDemo.size,
      denominator: demoDen,
      rate: demoDen > 0 ? firstConsequenceAfterDemo.size / demoDen : null,
      displayLabel: fmtRate(firstConsequenceAfterDemo.size, demoDen),
      definition:
        'Unique demo starters who subsequently reveal a consequence, divided by unique demo starters.',
    },
    secondDecision: {
      numerator: secondDecisionAfterDemo.size,
      denominator: demoDen,
      rate: demoDen > 0 ? secondDecisionAfterDemo.size / demoDen : null,
      displayLabel: fmtRate(secondDecisionAfterDemo.size, demoDen),
      definition:
        'Unique demo starters who subsequently complete a downstream decision, divided by unique demo starters.',
    },
    returnedWithin7Days: {
      numerator: returned7d,
      denominator: eligible7d,
      rate: eligible7d > 0 ? returned7d / eligible7d : null,
      displayLabel: fmtRate(returned7d, eligible7d),
      definition:
        'Among users with 7 full days (168h) of observation after first replay completion, those starting a distinct later visit between 24h and 168h inclusive.',
    },
  };
}
