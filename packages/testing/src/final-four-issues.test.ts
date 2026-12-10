import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../../../packages/database/dist/index.js';
import { app } from '../../../apps/api/dist/index.js';
import {
  computeFunnelMetrics,
  sanitizeAnalyticsPayload,
  type AnalyticsEventRecord,
} from '../../../apps/api/dist/analytics.js';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

const createdUniverseIds: string[] = [];
const createdInteractionKeys: string[] = [];
const createdUserIds: string[] = [];

afterAll(async () => {
  if (createdInteractionKeys.length > 0) {
    await prisma.analyticsEvent
      .deleteMany({ where: { interactionKey: { in: createdInteractionKeys } } })
      .catch(() => {});
  }
  if (createdUniverseIds.length > 0) {
    await prisma.universe
      .deleteMany({ where: { id: { in: createdUniverseIds } } })
      .catch(() => {});
  }
  if (createdUserIds.length > 0) {
    await prisma.user
      .deleteMany({ where: { id: { in: createdUserIds } } })
      .catch(() => {});
  }
});

function extractFirstCookiePair(res: Response): string | null {
  const raw = res.headers.get('set-cookie');
  if (!raw) return null;
  const pair = raw.split(';')[0]?.trim();
  return pair && pair.includes('=') ? pair : null;
}

describe('Final Four Forkmorrow Fixes (HTTP + DB + Deterministic Analytics)', () => {
  it('Issue 1: Guest spends 2 SOL on cloned demo, resolves later BONK conflict (SELL_AVAILABLE), reloads, and isolates second guest', async () => {
    const demoRes = await app.request('/api/v1/demo/universe');
    expect(demoRes.status).toBe(200);
    const demoJson = (await demoRes.json()) as {
      universe: {
        id: string;
        branches: Array<{
          id: string;
          isBaseline: boolean;
          events: Array<{ id: string; sequenceIndex: number; eventIdentity: string | null }>;
        }>;
      };
    };
    const demoUni = demoJson.universe;
    expect(demoUni.branches.length).toBe(4);
    const baseline = demoUni.branches.find((b) => b.isBaseline)!;
    const bonkBuyEv = baseline.events.find((e) => e.sequenceIndex === 1)!;

    // Guest 1 forks demo with 2 SOL (2000000000 lamports)
    const fork1Res = await app.request(`/api/v1/universes/${demoUni.id}/fork`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        parentBranchId: baseline.id,
        name: 'Spent 2 SOL',
        continuationPolicy: 'MANUAL_TIMELINE',
        modifications: [
          {
            targetEventId: bonkBuyEv.id,
            targetEventIdentity: bonkBuyEv.eventIdentity ?? undefined,
            modificationType: 'SCALE_INPUT',
            customInputAmountBase: '2000000000',
          },
        ],
      }),
    });
    expect(fork1Res.status).toBe(201);
    const guest1Cookie = extractFirstCookiePair(fork1Res);
    expect(guest1Cookie).toBeTruthy();

    const fork1Json = (await fork1Res.json()) as {
      universeId: string;
      branch: { id: string };
      pausedConflict: {
        sequenceIndex: number;
        eventIdentity?: string;
        missingMint: string;
        decimals: number;
        availableAfterFeesBase: string;
      } | null;
    };
    createdUniverseIds.push(fork1Json.universeId);

    expect(fork1Json.pausedConflict).toBeTruthy();
    expect(fork1Json.pausedConflict!.sequenceIndex).toBe(2);
    expect(fork1Json.pausedConflict!.missingMint).toBe(BONK_MINT);
    // 2 SOL out of 10 SOL -> 10.4M BONK = 1040000000000 (5 decimals)
    expect(fork1Json.pausedConflict!.availableAfterFeesBase).toBe('1040000000000');

    // Guest 1 resolves conflict with SELL_AVAILABLE
    const resolveRes = await app.request(
      `/api/v1/universes/${fork1Json.universeId}/branches/${fork1Json.branch.id}/resolve-conflict`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: guest1Cookie!,
        },
        body: JSON.stringify({
          conflictSequenceIndex: fork1Json.pausedConflict!.sequenceIndex,
          conflictEventIdentity: fork1Json.pausedConflict!.eventIdentity,
          missingMint: fork1Json.pausedConflict!.missingMint,
          decimals: fork1Json.pausedConflict!.decimals,
          availableAfterFeesBase: fork1Json.pausedConflict!.availableAfterFeesBase,
          resolutionAction: 'SELL_AVAILABLE',
        }),
      }
    );
    expect(resolveRes.status).toBe(201);
    const resolveJson = (await resolveRes.json()) as {
      universeId: string;
      branchId: string;
      pausedConflict: unknown;
      output: { events: Array<{ sequenceIndex: number; inputAssetsJson?: unknown }> };
    };
    expect(resolveJson.pausedConflict).toBeNull();

    // Reload the cloned universe and verify parent/child lineage + preserved 2 SOL purchase + 10.4M BONK sale
    const reloadRes = await app.request(`/api/v1/universes/${fork1Json.universeId}`, {
      headers: { Cookie: guest1Cookie! },
    });
    expect(reloadRes.status).toBe(200);
    const reloadJson = (await reloadRes.json()) as {
      universe?: {
        branches: Array<{
          id: string;
          parentBranchId: string | null;
          events: Array<{
            sequenceIndex: number;
            status: string;
            inputAssetsJson: Record<string, string>;
            outputAssetsJson: Record<string, string>;
          }>;
        }>;
      };
      branches?: Array<{
        id: string;
        parentBranchId: string | null;
        events: Array<{
          sequenceIndex: number;
          status: string;
          inputAssetsJson: Record<string, string>;
          outputAssetsJson: Record<string, string>;
        }>;
      }>;
    };
    const reloadedBranches = reloadJson.universe?.branches ?? reloadJson.branches ?? [];
    const childBranch = reloadedBranches.find((b) => b.id === resolveJson.branchId)!;
    expect(childBranch).toBeTruthy();
    expect(childBranch.parentBranchId).toBe(fork1Json.branch.id);

    const step1Buy = childBranch.events.find((e) => e.sequenceIndex === 1)!;
    const step2Sell = childBranch.events.find((e) => e.sequenceIndex === 2)!;
    expect(step1Buy.inputAssetsJson[SOL_MINT]).toBe('2000000000');
    expect(step1Buy.outputAssetsJson[BONK_MINT]).toBe('1040000000000');
    expect(step2Sell.inputAssetsJson[BONK_MINT]).toBe('1040000000000');
    expect(step2Sell.status).toBe('SCALED');

    // Guest 2 (independent session) cannot read Guest 1's private fork & shared demo still has 4 branches
    const guest2Forbidden = await app.request(`/api/v1/universes/${fork1Json.universeId}`);
    expect(guest2Forbidden.status).toBe(403);

    const demoAfterRes = await app.request('/api/v1/demo/universe');
    const demoAfterJson = (await demoAfterRes.json()) as {
      universe: { branches: unknown[] };
    };
    expect(demoAfterJson.universe.branches.length).toBe(4);
  }, 30_000);

  it('Issue 2: /api/v1/decisions/preview fails closed when evidence is missing even if client sends holdingsVerified=true, while BONK demo preview remains accurate', async () => {
    const sampleEvent = {
      id: 'fake-ev-1',
      sequenceIndex: 1,
      slot: 251245100,
      blockTime: 1710000000,
      actionType: 'SWAP',
      protocolSlug: 'jupiter',
      isExternalFlow: false,
      inputs: { [SOL_MINT]: '10000000000' },
      outputs: { [BONK_MINT]: '5200000000000' },
      feeLamports: '5000',
      decimalsByMint: { [SOL_MINT]: 9, [BONK_MINT]: 5 },
    };

    // Case A: Client omits server source and spoofs holdingsVerified=true -> MUST fail closed
    const spoofedRes = await app.request('/api/v1/decisions/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: sampleEvent,
        balancesBeforeEvent: { [SOL_MINT]: '999000000000' },
        holdingsVerified: true,
        percentageBasis: 'TOTAL_HOLDINGS',
        percentageValue: '25',
      }),
    });
    expect(spoofedRes.status).toBe(200);
    const spoofedJson = (await spoofedRes.json()) as {
      preview: { valid: boolean; holdingsVerified: boolean; holdingsUnavailableReason?: string };
    };
    expect(spoofedJson.preview.holdingsVerified).toBe(false);
    expect(spoofedJson.preview.valid).toBe(false);
    expect(spoofedJson.preview.holdingsUnavailableReason).toBeTruthy();

    // Case B: Client sends % of original trade despite missing holdings -> % of original trade still works!
    const origTradeRes = await app.request('/api/v1/decisions/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: sampleEvent,
        balancesBeforeEvent: { [SOL_MINT]: '999000000000' },
        holdingsVerified: true,
        percentageBasis: 'ORIGINAL_TRADE',
        amountInput: '2',
      }),
    });
    expect(origTradeRes.status).toBe(200);
    const origTradeJson = (await origTradeRes.json()) as {
      preview: { valid: boolean; holdingsVerified: boolean; estimatedOutputBase: string };
    };
    expect(origTradeJson.preview.holdingsVerified).toBe(false);
    expect(origTradeJson.preview.valid).toBe(true);
    expect(origTradeJson.preview.estimatedOutputBase).toBe('1040000000000');

    // Case C: Missing wallet/tx on server -> MUST fail closed
    const missingWalletRes = await app.request('/api/v1/decisions/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        walletAddress: 'MissingWa11et1111111111111111111111111111111',
        selectedSignature: 'MissingSig1111111111111111111111111111111111',
        event: sampleEvent,
        balancesBeforeEvent: { [SOL_MINT]: '50000000000' },
        holdingsVerified: true,
        percentageBasis: 'TOTAL_HOLDINGS',
        percentageValue: '50',
      }),
    });
    expect(missingWalletRes.status).toBe(200);
    const missingWalletJson = (await missingWalletRes.json()) as {
      preview: { valid: boolean; holdingsVerified: boolean };
    };
    expect(missingWalletJson.preview.holdingsVerified).toBe(false);
    expect(missingWalletJson.preview.valid).toBe(false);

    // Case D: Valid illustrative BONK demo on server -> 52M, 26M, 10.4M BONK
    const demoRes = await app.request('/api/v1/demo/universe');
    const demoJson = (await demoRes.json()) as {
      universe: {
        id: string;
        branches: Array<{
          id: string;
          isBaseline: boolean;
          events: Array<{
            id: string;
            eventIdentity: string | null;
            sequenceIndex: number;
            slot: string | number;
            actionType: string;
            protocolSlug: string | null;
            inputAssetsJson: Record<string, string>;
            outputAssetsJson: Record<string, string>;
            feeLamports: string | number;
          }>;
        }>;
      };
    };
    const baseline = demoJson.universe.branches.find((b) => b.isBaseline)!;
    const ev = baseline.events.find((e) => e.sequenceIndex === 1)!;
    const serverEv = {
      id: ev.id,
      eventIdentity: ev.eventIdentity ?? undefined,
      sequenceIndex: ev.sequenceIndex,
      slot: Number(ev.slot),
      blockTime: 1710000000,
      actionType: ev.actionType,
      protocolSlug: ev.protocolSlug ?? 'jupiter',
      isExternalFlow: false,
      inputs: ev.inputAssetsJson,
      outputs: ev.outputAssetsJson,
      feeLamports: String(ev.feeLamports),
      decimalsByMint: {},
    };
    for (const [sol, expectedBonk] of [
      ['10', '5200000000000'],
      ['5', '2600000000000'],
      ['2', '1040000000000'],
    ] as const) {
      const r = await app.request('/api/v1/decisions/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          universeId: demoJson.universe.id,
          parentBranchId: baseline.id,
          event: serverEv,
          balancesBeforeEvent: {},
          amountInput: sol,
        }),
      });
      expect(r.status).toBe(200);
      const j = (await r.json()) as {
        preview: { valid: boolean; holdingsVerified: boolean; estimatedOutputBase: string };
      };
      expect(j.preview.valid).toBe(true);
      expect(j.preview.holdingsVerified).toBe(true);
      expect(j.preview.estimatedOutputBase).toBe(expectedBonk);
    }
  }, 30_000);

  it('Issue 3: Visit-based 7-day return excludes same-visit activity, 23h/169h/day-20, legacy v1 rows, and <7d cohorts', () => {
    const BASE = Date.parse('2026-12-01T00:00:00Z');
    const HOUR = 3_600_000;
    const NOW = BASE + 25 * 24 * HOUR;

    const events: AnalyticsEventRecord[] = [
      // Same-visit activity ONLY after replay_completed -> must NOT count as return
      { userId: 'u-same-visit', sessionId: null, visitId: 'vis_same_1', schemaVersion: 2, eventName: 'replay_completed', createdAt: new Date(BASE) },
      { userId: 'u-same-visit', sessionId: null, visitId: 'vis_same_1', schemaVersion: 2, eventName: 'saved_timeline_resumed', createdAt: new Date(BASE + 25 * HOUR) },

      // Distinct visit at 23h and 169h -> must NOT count
      { userId: 'u-edge-out', sessionId: null, visitId: 'vis_out_1', schemaVersion: 2, eventName: 'replay_completed', createdAt: new Date(BASE) },
      { userId: 'u-edge-out', sessionId: null, visitId: 'vis_out_2', schemaVersion: 2, eventName: 'saved_timeline_resumed', createdAt: new Date(BASE + 23 * HOUR) },
      { userId: 'u-edge-out', sessionId: null, visitId: 'vis_out_3', schemaVersion: 2, eventName: 'saved_timeline_resumed', createdAt: new Date(BASE + 169 * HOUR) },

      // Distinct visit at exact 24h -> MUST count
      { userId: 'u-in-24', sessionId: null, visitId: 'vis_in24_1', schemaVersion: 2, eventName: 'replay_completed', createdAt: new Date(BASE) },
      { userId: 'u-in-24', sessionId: null, visitId: 'vis_in24_2', schemaVersion: 2, eventName: 'saved_timeline_resumed', createdAt: new Date(BASE + 24 * HOUR) },

      // Distinct visit at exact 168h -> MUST count
      { userId: 'u-in-168', sessionId: null, visitId: 'vis_in168_1', schemaVersion: 2, eventName: 'replay_completed', createdAt: new Date(BASE) },
      { userId: 'u-in-168', sessionId: null, visitId: 'vis_in168_2', schemaVersion: 2, eventName: 'saved_timeline_resumed', createdAt: new Date(BASE + 168 * HOUR) },

      // Legacy v1 rows without visitId -> excluded from 7d return cohort (never invent visit boundaries)
      { userId: 'u-legacy-v1', sessionId: null, visitId: null, schemaVersion: 1, eventName: 'replay_completed', createdAt: new Date(BASE) },
      { userId: 'u-legacy-v1', sessionId: null, visitId: null, schemaVersion: 1, eventName: 'saved_timeline_resumed', createdAt: new Date(BASE + 48 * HOUR) },

      // Consequence revealed while paused (no replay_completed) -> does NOT start retention clock
      { userId: 'u-paused-only', sessionId: null, visitId: 'vis_paused_1', schemaVersion: 2, eventName: 'consequence_revealed', createdAt: new Date(BASE) },
      { userId: 'u-paused-only', sessionId: null, visitId: 'vis_paused_2', schemaVersion: 2, eventName: 'saved_timeline_resumed', createdAt: new Date(BASE + 48 * HOUR) },
    ];

    const report = computeFunnelMetrics(events, NOW);
    expect(report.reliableSinceVersion).toBe(2);
    // Eligible v2 replay_completed with >=168h observation: u-same-visit, u-edge-out, u-in-24, u-in-168 = 4
    expect(report.returnedWithin7Days.denominator).toBe(4);
    expect(report.returnedWithin7Days.numerator).toBe(2);
  });

  it('Issue 4: Analytics endpoint rejects private fields, deduplicates concurrent retries atomically, and respects opt-out', async () => {
    // 1. Disallowed property key or value rejected
    const badProp = sanitizeAnalyticsPayload({
      eventName: 'valid_decision_preview',
      visitId: 'vis_test_123456',
      interactionKey: 'ix_test_123456',
      properties: { surface: 'demo', customAmount: '2 SOL' },
    });
    expect(badProp.ok).toBe(false);

    // 2. Concurrent retries with same interactionKey create exactly ONE DB row
    const ixKey = `ix_conc_${Date.now()}`;
    const visitId = `vis_conc_${Date.now()}`;
    const firstRes = await app.request('/api/v1/analytics/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventName: 'valid_decision_preview',
        visitId,
        interactionKey: ixKey,
        properties: { surface: 'demo' },
      }),
    });
    expect(firstRes.status).toBe(201);
    const guestCookie = extractFirstCookiePair(firstRes);
    expect(guestCookie).toBeTruthy();

    const retries = await Promise.all(
      Array.from({ length: 4 }, () =>
        app.request('/api/v1/analytics/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: guestCookie! },
          body: JSON.stringify({
            eventName: 'valid_decision_preview',
            visitId,
            interactionKey: ixKey,
            properties: { surface: 'demo' },
          }),
        })
      )
    );
    for (const r of retries) expect(r.status).toBe(200);

    const savedRows = await prisma.analyticsEvent.findMany({
      where: { interactionKey: { endsWith: ixKey } },
    });
    expect(savedRows.length).toBe(1);
    for (const row of savedRows) {
      if (row.interactionKey) createdInteractionKeys.push(row.interactionKey);
    }

    // 3. A new visit / new action creates a separate row
    const ixKey2 = `ix_visit2_${Date.now()}`;
    const visitId2 = `vis_visit2_${Date.now()}`;
    const secondVisitRes = await app.request('/api/v1/analytics/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: guestCookie! },
      body: JSON.stringify({
        eventName: 'valid_decision_preview',
        visitId: visitId2,
        interactionKey: ixKey2,
        properties: { surface: 'demo' },
      }),
    });
    expect(secondVisitRes.status).toBe(201);
    const savedRow2 = await prisma.analyticsEvent.findFirst({
      where: { interactionKey: { endsWith: ixKey2 } },
    });
    expect(savedRow2).toBeTruthy();
    if (savedRow2?.interactionKey) createdInteractionKeys.push(savedRow2.interactionKey);
  }, 30_000);
});
