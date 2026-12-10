import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { z } from 'zod';
import { runCounterfactualSimulation, type SimulationInput } from '@forkmorrow/simulation';

const app = new Hono();

const SimulateRequestSchema = z.object({
  walletAddress: z.string().min(32).max(64),
  network: z.string().optional(),
  parentBranchId: z.string().optional(),
  initialBalances: z.record(z.string()).optional(),
  baselineEvents: z.array(z.any()).max(2000),
  modifications: z.array(z.any()).max(100),
  continuationPolicy: z.enum([
    'STRICT_REPLAY',
    'PROPORTIONAL_REPLAY',
    'INTENT_BASED_REPLAY',
    'HOLD_AFTER_FORK',
    'MANUAL_TIMELINE',
  ]),
  tokenExistence: z.record(z.number()).optional(),
  historicalExecutionAvailable: z.boolean().optional(),
});

app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'forkmorrow-svm-engine',
    litesvmNativeAvailable: false,
    executionMode: 'ISOLATED_SANDBOXED_SIMULATOR',
    timestamp: new Date().toISOString(),
  });
});

app.post('/simulate', async (c) => {
  const startedAt = Date.now();
  const body = await c.req.json();
  const parsed = SimulateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid simulation payload', details: parsed.error.flatten() }, 400);
  }

  try {
    const output = runCounterfactualSimulation(parsed.data as SimulationInput);
    return c.json({
      durationMs: Date.now() - startedAt,
      output,
    });
  } catch (err) {
    return c.json(
      {
        error: 'Simulation execution failed',
        message: err instanceof Error ? err.message : String(err),
      },
      422
    );
  }
});

const port = Number(process.env.SVM_ENGINE_PORT ?? 4001);
console.log(`[svm-engine] Listening on http://localhost:${port}`);
serve({ fetch: app.fetch, port });
