export interface CoinGeckoClientConfig {
  apiKey?: string;
  baseUrl?: string;
  rateLimitRpm?: number;
  monthlyCreditBudget?: number;
  onRequestTelemetry?: (log: CoinGeckoTelemetryEvent) => void;
}

export interface CoinGeckoTelemetryEvent {
  endpoint: string;
  statusCode: number;
  latencyMs: number;
  cacheHit: boolean;
  providerTier: 'PRO_API' | 'PUBLIC_FALLBACK';
  errorMessage?: string;
}

export interface OhlcvCandle {
  timestamp: number; // unix seconds
  open: string;
  high: string;
  low: string;
  close: string;
  volumeUsd: string;
}

export interface SolanaTokenInfo {
  mintAddress: string;
  network: 'solana';
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  priceUsd: string | null;
  fdvUsd: string | null;
  volume24hUsd: string | null;
  logoUri: string | null;
  coingeckoId: string | null;
  topPoolAddress: string | null;
  sourceEndpoint: string;
  providerTier: 'PRO_API' | 'PUBLIC_FALLBACK';
  retrievedAt: string;
}

export interface SolanaPoolSummary {
  poolAddress: string;
  name: string;
  dexSlug: string;
  baseMint: string;
  quoteMint: string;
  reserveUsd: string;
  volume24hUsd: string;
  baseTokenPriceUsd: string | null;
}

export interface CoinGeckoKeyInfo {
  plan: string | null;
  rateLimitPerMinute: number | null;
  monthlyCallCredits: number | null;
  currentTotalMonthlyCalls: number | null;
  currentRemainingMonthlyCalls: number | null;
  available: boolean;
}
