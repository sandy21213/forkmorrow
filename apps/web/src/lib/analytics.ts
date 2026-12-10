export type FunnelEventName =
  | 'demo_started'
  | 'valid_decision_preview'
  | 'consequence_revealed'
  | 'second_decision_completed'
  | 'replay_completed'
  | 'personal_wallet_started'
  | 'saved_timeline_resumed';

const VISIT_TIMEOUT_MS = 30 * 60 * 1000;
const VISIT_ID_KEY = 'forkmorrow.visitId';
const VISIT_ACTIVE_AT_KEY = 'forkmorrow.visitLastActiveAt';

function randomOpaqueSuffix(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  }
  return `${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
}

export function createInteractionId(): string {
  return `ix_${randomOpaqueSuffix()}`;
}

export function getOrCreateVisitId(): string {
  if (typeof window === 'undefined') return `vis_${randomOpaqueSuffix()}`;
  const now = Date.now();
  try {
    const existingId = window.sessionStorage.getItem(VISIT_ID_KEY);
    const lastActive = Number(window.sessionStorage.getItem(VISIT_ACTIVE_AT_KEY) ?? '0');
    if (existingId && lastActive > 0 && now - lastActive <= VISIT_TIMEOUT_MS) {
      window.sessionStorage.setItem(VISIT_ACTIVE_AT_KEY, String(now));
      return existingId;
    }
    const nextId = `vis_${randomOpaqueSuffix()}`;
    window.sessionStorage.setItem(VISIT_ID_KEY, nextId);
    window.sessionStorage.setItem(VISIT_ACTIVE_AT_KEY, String(now));
    return nextId;
  } catch {
    return `vis_${randomOpaqueSuffix()}`;
  }
}

export function trackAnalyticsEvent(
  eventName: FunnelEventName,
  interactionKey?: string,
  properties?: Record<string, string | number | boolean>
): void {
  if (typeof window === 'undefined') return;
  const visitId = getOrCreateVisitId();
  fetch('/api/v1/analytics/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      eventName,
      visitId,
      interactionKey: interactionKey ?? createInteractionId(),
      properties,
    }),
    keepalive: true,
  }).catch(() => {});
}
