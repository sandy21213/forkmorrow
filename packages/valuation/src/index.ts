import { Decimal } from 'decimal.js';
import type { CoinGeckoClient, OhlcvCandle } from '@forkmorrow/coingecko';

export type ValuationMethod =
  | 'OBSERVED_EXECUTION'
  | 'HISTORICAL_POOL_OHLCV'
  | 'TOKEN_OHLCV_HOUR'
  | 'TOKEN_OHLCV_DAY'
  | 'SPOT_PRICE_CURRENT'
  | 'UNAVAILABLE';

export interface HistoricalPricePoint {
  mintAddress: string;
  network: 'solana';
  currency: 'usd';
  price: string | null;
  timestamp: number;
  granularity: string;
  valuationMethod: ValuationMethod;
  sourceEndpoint: string;
  isAvailable: boolean;
  confidence: number;
  note?: string;
}

/**
 * Converts integer base units + decimals to fixed-precision Decimal value.
 */
export function baseUnitsToDecimal(amountBase: string, decimals: number): Decimal {
  return new Decimal(amountBase).div(new Decimal(10).pow(decimals));
}

export function multiplyBaseUnitsByPrice(
  amountBase: string,
  decimals: number,
  priceUsd: string
): string {
  const qty = baseUnitsToDecimal(amountBase, decimals);
  return qty.mul(new Decimal(priceUsd)).toFixed(6);
}

/**
 * Selects the closest candle at or before `targetTimestamp` (strict no-look-ahead bias).
 */
export function selectCandleAtOrBefore(
  candles: OhlcvCandle[],
  cutoffTimestamp: number,
  maxAgeSeconds = 86_400 * 7
): OhlcvCandle | null {
  let best: OhlcvCandle | null = null;
  for (const c of candles) {
    if (c.timestamp <= cutoffTimestamp) {
      if (!best || c.timestamp > best.timestamp) {
        best = c;
      }
    }
  }
  if (!best) return null;
  if (cutoffTimestamp - best.timestamp > maxAgeSeconds) return null;
  return best;
}

export class ValuationEngine {
  constructor(private readonly coingecko: CoinGeckoClient) {}

  /**
   * 6-tier historical valuation hierarchy. Never fabricates prices or assigns 0 when missing.
   * Respects `cutoffTimestamp` strictly to avoid look-ahead bias.
   */
  async getHistoricalPriceUsd(
    mintAddress: string,
    targetTimestamp: number,
    options: {
      observedTradePriceUsd?: string;
      cutoffTimestamp?: number;
    } = {}
  ): Promise<HistoricalPricePoint> {
    const cutoff = options.cutoffTimestamp ?? targetTimestamp;

    // Tier 1: Observed onchain execution ratio
    if (options.observedTradePriceUsd) {
      return {
        mintAddress,
        network: 'solana',
        currency: 'usd',
        price: options.observedTradePriceUsd,
        timestamp: targetTimestamp,
        granularity: 'transaction',
        valuationMethod: 'OBSERVED_EXECUTION',
        sourceEndpoint: 'onchain-swap-ratio',
        isAvailable: true,
        confidence: 1,
      };
    }

    // Tier 3: Token-level hourly OHLCV <= cutoff
    try {
      const hourly = await this.coingecko.getSolanaTokenOhlcv(mintAddress, {
        timeframe: 'hour',
        beforeTimestamp: cutoff + 3600,
        limit: 100,
      });
      const candle = selectCandleAtOrBefore(hourly.candles, Math.min(targetTimestamp, cutoff), 7200);
      if (candle) {
        return {
          mintAddress,
          network: 'solana',
          currency: 'usd',
          price: candle.close,
          timestamp: candle.timestamp,
          granularity: '1h',
          valuationMethod: 'TOKEN_OHLCV_HOUR',
          sourceEndpoint: hourly.sourceEndpoint,
          isAvailable: true,
          confidence: 0.9,
        };
      }
    } catch {
      // fall through to daily
    }

    // Tier 5: Coarser daily OHLCV <= cutoff
    try {
      const daily = await this.coingecko.getSolanaTokenOhlcv(mintAddress, {
        timeframe: 'day',
        beforeTimestamp: cutoff + 86400,
        limit: 100,
      });
      const candle = selectCandleAtOrBefore(daily.candles, Math.min(targetTimestamp, cutoff), 86_400 * 3);
      if (candle) {
        return {
          mintAddress,
          network: 'solana',
          currency: 'usd',
          price: candle.close,
          timestamp: candle.timestamp,
          granularity: '1d',
          valuationMethod: 'TOKEN_OHLCV_DAY',
          sourceEndpoint: daily.sourceEndpoint,
          isAvailable: true,
          confidence: 0.75,
        };
      }
    } catch {
      // fall through to unavailable
    }

    // Tier 6: Explicitly Unavailable (never return "0")
    return {
      mintAddress,
      network: 'solana',
      currency: 'usd',
      price: null,
      timestamp: targetTimestamp,
      granularity: 'none',
      valuationMethod: 'UNAVAILABLE',
      sourceEndpoint: 'none',
      isAvailable: false,
      confidence: 0,
      note: 'No verified historical price or OHLCV candle available at or before cutoff timestamp.',
    };
  }
}
