import type {
  CoinGeckoClientConfig,
  CoinGeckoKeyInfo,
  OhlcvCandle,
  SolanaPoolSummary,
  SolanaTokenInfo,
} from './types.js';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  isNegative?: boolean;
}

export class CoinGeckoClient {
  private readonly apiKey?: string;
  private readonly baseUrl: string;
  private readonly publicOnchainBase = 'https://api.geckoterminal.com/api/v2';
  private readonly publicCgBase = 'https://api.coingecko.com/api/v3';
  private readonly rateLimitRpm: number;
  private readonly monthlyCreditBudget: number;
  private readonly onTelemetry?: CoinGeckoClientConfig['onRequestTelemetry'];

  private cache = new Map<string, CacheEntry<unknown>>();
  private inflight = new Map<string, Promise<unknown>>();
  private requestTimestamps: number[] = [];
  private consecutiveFailures = 0;
  private circuitOpenUntil = 0;

  // Local counters (explicitly distinct from provider-reported billable credits)
  private localRequestCount = 0;
  private localCacheHits = 0;
  private localRateLimit429Count = 0;

  constructor(config: CoinGeckoClientConfig = {}) {
    this.apiKey = config.apiKey?.trim() || undefined;
    this.baseUrl = (config.baseUrl ?? 'https://pro-api.coingecko.com/api/v3').replace(/\/$/, '');
    this.rateLimitRpm = config.rateLimitRpm ?? 400;
    this.monthlyCreditBudget = config.monthlyCreditBudget ?? 500_000;
    this.onTelemetry = config.onRequestTelemetry;
  }

  getQuotaSnapshot() {
    const usagePct = (this.localRequestCount / this.monthlyCreditBudget) * 100;
    const alerts: string[] = [];
    for (const threshold of [50, 75, 90, 95]) {
      if (usagePct >= threshold) alerts.push(`LOCAL_USAGE_EXCEEDED_${threshold}_PCT`);
    }
    return {
      hasProKey: Boolean(this.apiKey),
      configuredRpmLimit: this.rateLimitRpm,
      monthlyCreditBudget: this.monthlyCreditBudget,
      localRequestCount: this.localRequestCount,
      localCacheHits: this.localCacheHits,
      localRateLimit429Count: this.localRateLimit429Count,
      cacheHitRate:
        this.localRequestCount + this.localCacheHits === 0
          ? 0
          : this.localCacheHits / (this.localRequestCount + this.localCacheHits),
      circuitOpen: Date.now() < this.circuitOpenUntil,
      alerts,
    };
  }

  private async waitForRateLimit(): Promise<void> {
    const now = Date.now();
    this.requestTimestamps = this.requestTimestamps.filter((t) => now - t < 60_000);
    if (this.requestTimestamps.length >= this.rateLimitRpm) {
      const oldest = this.requestTimestamps[0] ?? now;
      const waitMs = Math.max(50, 60_000 - (now - oldest));
      await new Promise((r) => setTimeout(r, Math.min(waitMs, 5_000)));
    }
    this.requestTimestamps.push(Date.now());
  }

  private async requestJson<T>(
    path: string,
    options: { ttlMs?: number; fallbackUrl?: string } = {}
  ): Promise<{ data: T; sourceEndpoint: string; providerTier: 'PRO_API' | 'PUBLIC_FALLBACK' }> {
    const cacheKey = path;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      this.localCacheHits++;
      this.onTelemetry?.({
        endpoint: path,
        statusCode: 200,
        latencyMs: 0,
        cacheHit: true,
        providerTier: this.apiKey ? 'PRO_API' : 'PUBLIC_FALLBACK',
      });
      if (cached.isNegative) {
        throw new Error(`Negative cache hit for ${path}`);
      }
      return cached.value as {
        data: T;
        sourceEndpoint: string;
        providerTier: 'PRO_API' | 'PUBLIC_FALLBACK';
      };
    }

    const existing = this.inflight.get(cacheKey);
    if (existing) {
      return existing as Promise<{
        data: T;
        sourceEndpoint: string;
        providerTier: 'PRO_API' | 'PUBLIC_FALLBACK';
      }>;
    }

    if (Date.now() < this.circuitOpenUntil) {
      throw new Error('CoinGecko circuit breaker is temporarily open due to repeated upstream failures.');
    }

    const promise = (async () => {
      await this.waitForRateLimit();
      const usePro = Boolean(this.apiKey);
      const url = usePro
        ? `${this.baseUrl}${path}`
        : options.fallbackUrl ?? `${this.publicCgBase}${path}`;
      const providerTier: 'PRO_API' | 'PUBLIC_FALLBACK' = usePro ? 'PRO_API' : 'PUBLIC_FALLBACK';

      const headers: Record<string, string> = { Accept: 'application/json' };
      if (usePro && this.apiKey) {
        headers['x-cg-pro-api-key'] = this.apiKey;
      }

      const start = Date.now();
      let lastErr: Error | null = null;

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          this.localRequestCount++;
          const res = await fetch(url, { headers });
          const latencyMs = Date.now() - start;

          if (res.status === 429) {
            this.localRateLimit429Count++;
            this.onTelemetry?.({
              endpoint: path,
              statusCode: 429,
              latencyMs,
              cacheHit: false,
              providerTier,
              errorMessage: 'HTTP 429 rate limited',
            });
            await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
            continue;
          }

          if (!res.ok) {
            const text = await res.text();
            this.onTelemetry?.({
              endpoint: path,
              statusCode: res.status,
              latencyMs,
              cacheHit: false,
              providerTier,
              errorMessage: text.slice(0, 200),
            });
            if (res.status === 404) {
              // Negative cache for 5 minutes
              this.cache.set(cacheKey, {
                value: null,
                expiresAt: Date.now() + 5 * 60_000,
                isNegative: true,
              });
            }
            throw new Error(`CoinGecko HTTP ${res.status} on ${path}`);
          }

          const data = (await res.json()) as T;
          this.consecutiveFailures = 0;
          this.onTelemetry?.({
            endpoint: path,
            statusCode: res.status,
            latencyMs,
            cacheHit: false,
            providerTier,
          });

          const result = { data, sourceEndpoint: path, providerTier };
          this.cache.set(cacheKey, {
            value: result,
            expiresAt: Date.now() + (options.ttlMs ?? 60_000),
          });
          return result;
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 200 * 2 ** attempt));
          }
        }
      }

      this.consecutiveFailures++;
      if (this.consecutiveFailures >= 5) {
        this.circuitOpenUntil = Date.now() + 30_000;
      }
      throw lastErr ?? new Error(`CoinGecko request failed for ${path}`);
    })();

    this.inflight.set(cacheKey, promise);
    try {
      return await promise;
    } finally {
      this.inflight.delete(cacheKey);
    }
  }

  async getKeyInfo(): Promise<CoinGeckoKeyInfo> {
    if (!this.apiKey) {
      return {
        plan: 'Public Fallback (No COINGECKO_API_KEY configured)',
        rateLimitPerMinute: 30,
        monthlyCallCredits: null,
        currentTotalMonthlyCalls: this.localRequestCount,
        currentRemainingMonthlyCalls: null,
        available: false,
      };
    }
    const res = await this.requestJson<Record<string, unknown>>('/key', { ttlMs: 30_000 });
    return {
      plan: String(res.data.plan ?? 'Analyst / Pro'),
      rateLimitPerMinute:
        res.data.rate_limit_request_per_minute !== undefined
          ? Number(res.data.rate_limit_request_per_minute)
          : null,
      monthlyCallCredits:
        res.data.monthly_call_credit !== undefined ? Number(res.data.monthly_call_credit) : null,
      currentTotalMonthlyCalls:
        res.data.current_total_monthly_calls !== undefined
          ? Number(res.data.current_total_monthly_calls)
          : null,
      currentRemainingMonthlyCalls:
        res.data.current_remaining_monthly_calls !== undefined
          ? Number(res.data.current_remaining_monthly_calls)
          : null,
      available: true,
    };
  }

  /**
   * Fetches Solana token metadata & price strictly by mint address.
   */
  async getSolanaToken(mintAddress: string): Promise<SolanaTokenInfo> {
    const proPath = `/onchain/networks/solana/tokens/${mintAddress}`;
    const fallbackUrl = `${this.publicOnchainBase}/networks/solana/tokens/${mintAddress}`;
    const res = await this.requestJson<{
      data?: {
        attributes?: {
          symbol?: string;
          name?: string;
          decimals?: number;
          price_usd?: string;
          fdv_usd?: string;
          volume_usd?: { h24?: string };
          image_url?: string;
          coingecko_coin_id?: string;
        };
        relationships?: {
          top_pools?: { data?: Array<{ id?: string }> };
        };
      };
    }>(proPath, { ttlMs: 120_000, fallbackUrl });

    const attrs = res.data.data?.attributes ?? {};
    const topPoolRaw = res.data.data?.relationships?.top_pools?.data?.[0]?.id;
    const topPoolAddress = topPoolRaw ? topPoolRaw.replace(/^solana_/, '') : null;

    return {
      mintAddress,
      network: 'solana',
      symbol: attrs.symbol ?? null,
      name: attrs.name ?? null,
      decimals: attrs.decimals ?? null,
      priceUsd: attrs.price_usd ?? null,
      fdvUsd: attrs.fdv_usd ?? null,
      volume24hUsd: attrs.volume_usd?.h24 ?? null,
      logoUri: attrs.image_url ?? null,
      coingeckoId: attrs.coingecko_coin_id ?? null,
      topPoolAddress,
      sourceEndpoint: res.sourceEndpoint,
      providerTier: res.providerTier,
      retrievedAt: new Date().toISOString(),
    };
  }

  /**
   * Batch token prices on Solana by mint addresses.
   */
  async getSolanaTokenPricesBatch(
    mintAddresses: string[]
  ): Promise<Record<string, { priceUsd: string; sourceEndpoint: string; providerTier: string }>> {
    if (mintAddresses.length === 0) return {};
    const joined = mintAddresses.slice(0, 30).join(',');
    const proPath = `/onchain/simple/networks/solana/token_price/${joined}`;
    const fallbackUrl = `${this.publicOnchainBase}/simple/networks/solana/token_price/${joined}`;
    const res = await this.requestJson<{
      data?: { attributes?: { token_prices?: Record<string, string> } };
    }>(proPath, { ttlMs: 30_000, fallbackUrl });

    const prices = res.data.data?.attributes?.token_prices ?? {};
    const out: Record<string, { priceUsd: string; sourceEndpoint: string; providerTier: string }> = {};
    for (const [mint, priceUsd] of Object.entries(prices)) {
      if (priceUsd) {
        out[mint] = {
          priceUsd,
          sourceEndpoint: res.sourceEndpoint,
          providerTier: res.providerTier,
        };
      }
    }
    return out;
  }

  async getSolanaTokenPools(mintAddress: string): Promise<SolanaPoolSummary[]> {
    const proPath = `/onchain/networks/solana/tokens/${mintAddress}/pools`;
    const fallbackUrl = `${this.publicOnchainBase}/networks/solana/tokens/${mintAddress}/pools`;
    const res = await this.requestJson<{
      data?: Array<{
        id: string;
        attributes?: {
          address?: string;
          name?: string;
          reserve_in_usd?: string;
          volume_usd?: { h24?: string };
          base_token_price_usd?: string;
        };
        relationships?: {
          dex?: { data?: { id?: string } };
          base_token?: { data?: { id?: string } };
          quote_token?: { data?: { id?: string } };
        };
      }>;
    }>(proPath, { ttlMs: 120_000, fallbackUrl });

    return (res.data.data ?? []).map((p) => ({
      poolAddress: p.attributes?.address ?? p.id.replace(/^solana_/, ''),
      name: p.attributes?.name ?? 'Unknown Pool',
      dexSlug: p.relationships?.dex?.data?.id ?? 'unknown',
      baseMint: (p.relationships?.base_token?.data?.id ?? '').replace(/^solana_/, ''),
      quoteMint: (p.relationships?.quote_token?.data?.id ?? '').replace(/^solana_/, ''),
      reserveUsd: p.attributes?.reserve_in_usd ?? '0',
      volume24hUsd: p.attributes?.volume_usd?.h24 ?? '0',
      baseTokenPriceUsd: p.attributes?.base_token_price_usd ?? null,
    }));
  }

  /**
   * Fetches historical OHLCV candles for a Solana token.
   * Supports `before_timestamp` pagination and strict cutoff filtering to prevent look-ahead bias.
   */
  async getSolanaTokenOhlcv(
    mintAddress: string,
    options: {
      timeframe?: 'day' | 'hour' | 'minute';
      aggregate?: number;
      beforeTimestamp?: number;
      limit?: number;
    } = {}
  ): Promise<{
    candles: OhlcvCandle[];
    sourceEndpoint: string;
    providerTier: 'PRO_API' | 'PUBLIC_FALLBACK';
  }> {
    const tf = options.timeframe ?? 'hour';
    const params = new URLSearchParams({
      currency: 'usd',
      limit: String(options.limit ?? 100),
    });
    if (options.aggregate) params.set('aggregate', String(options.aggregate));
    if (options.beforeTimestamp) params.set('before_timestamp', String(options.beforeTimestamp));

    const proPath = `/onchain/networks/solana/tokens/${mintAddress}/ohlcv/${tf}?${params.toString()}`;
    const fallbackUrl = `${this.publicOnchainBase}/networks/solana/tokens/${mintAddress}/ohlcv/${tf}?${params.toString()}`;

    const res = await this.requestJson<{
      data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
    }>(proPath, { ttlMs: 300_000, fallbackUrl });

    const list = res.data.data?.attributes?.ohlcv_list ?? [];
    const candles: OhlcvCandle[] = list
      .map(([ts, o, h, l, c, v]) => ({
        timestamp: ts,
        open: String(o),
        high: String(h),
        low: String(l),
        close: String(c),
        volumeUsd: String(v),
      }))
      .filter((c) => !options.beforeTimestamp || c.timestamp <= options.beforeTimestamp)
      .sort((a, b) => a.timestamp - b.timestamp);

    return {
      candles,
      sourceEndpoint: res.sourceEndpoint,
      providerTier: res.providerTier,
    };
  }
}
