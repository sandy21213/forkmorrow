import { Decimal } from 'decimal.js';

export interface ConstantProductQuote {
  amountOutBase: string;
  feePaidBase: string;
  priceImpactBps: number;
  minOutConservativeBase: string;
  maxOutOptimisticBase: string;
}

/**
 * Constant-product AMM (x * y = k) using BigInt arithmetic with fee in basis points.
 * Also returns conservative/optimistic uncertainty bounds when liquidity is thin.
 */
export function quoteConstantProductSwap(params: {
  amountInBase: bigint;
  reserveInBase: bigint;
  reserveOutBase: bigint;
  feeBps?: number;
  uncertaintyPct?: number;
}): ConstantProductQuote {
  const { amountInBase, reserveInBase, reserveOutBase, feeBps = 25, uncertaintyPct = 1.5 } = params;

  if (amountInBase <= 0n) {
    throw new Error('amountInBase must be positive');
  }
  if (reserveInBase <= 0n || reserveOutBase <= 0n) {
    throw new Error('Pool reserves must be positive');
  }

  const feeNumerator = 10_000n - BigInt(feeBps);
  const amountInAfterFee = (amountInBase * feeNumerator) / 10_000n;
  const feePaid = amountInBase - amountInAfterFee;

  const numerator = amountInAfterFee * reserveOutBase;
  const denominator = reserveInBase + amountInAfterFee;
  const amountOut = numerator / denominator;

  // Price impact: (amountIn / (reserveIn + amountIn)) * 10000
  const impactDecimal = new Decimal(amountInBase.toString())
    .div(new Decimal((reserveInBase + amountInBase).toString()))
    .mul(10_000);

  const outDec = new Decimal(amountOut.toString());
  const factor = new Decimal(uncertaintyPct).div(100);
  const minOut = outDec.mul(new Decimal(1).minus(factor)).floor().toFixed(0);
  const maxOut = outDec.mul(new Decimal(1).plus(factor)).ceil().toFixed(0);

  return {
    amountOutBase: amountOut.toString(),
    feePaidBase: feePaid.toString(),
    priceImpactBps: Math.round(impactDecimal.toNumber()),
    minOutConservativeBase: minOut,
    maxOutOptimisticBase: maxOut,
  };
}
