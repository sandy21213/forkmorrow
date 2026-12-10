import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load root .env.local then .env; allow .env.local to override empty strings
for (const candidate of [
  resolve(process.cwd(), '../../.env'),
  resolve(process.cwd(), '.env'),
  resolve(process.cwd(), '../../.env.local'),
  resolve(process.cwd(), '.env.local'),
]) {
  if (existsSync(candidate)) {
    dotenv.config({ path: candidate, override: candidate.endsWith('.env.local') });
  }
}

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_URL_UNPOOLED: z.string().optional(),
  COINGECKO_API_KEY: z.string().optional(),
  COINGECKO_BASE_URL: z.string().default('https://pro-api.coingecko.com/api/v3'),
  COINGECKO_RATE_LIMIT_RPM: z.coerce.number().default(400),
  COINGECKO_MONTHLY_CREDIT_BUDGET: z.coerce.number().default(500000),
  HELIUS_API_KEY: z.string().optional(),
  SOLANA_RPC_URL: z.string().default('https://api.mainnet-beta.solana.com'),
  SOLANA_ARCHIVAL_RPC_URL: z.string().default('https://api.mainnet-beta.solana.com'),
  SECONDARY_SOLANA_RPC_URL: z.string().optional(),
  HISTORICAL_STATE_PROVIDER_URL: z.string().optional(),
  HISTORICAL_STATE_PROVIDER_KEY: z.string().optional(),
  AUTH_SECRET: z.string().min(16).default('dev-forkmorrow-auth-secret-change-in-prod'),
  APP_URL: z.string().default('http://localhost:3000'),
  SIMULATION_ENGINE_URL: z.string().default('http://localhost:4001'),
  ADMIN_WALLET_ADDRESSES: z.string().default(''),
  BILLING_WEBHOOK_SECRET: z.string().default('sandbox_webhook_secret'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(): AppEnv {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
    throw new Error('Environment validation failed at startup.');
  }
  return parsed.data;
}
