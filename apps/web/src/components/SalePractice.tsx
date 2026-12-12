'use client';

import { useState } from 'react';
import { formatExplorerQty, tryResolveExplorerDecimals, type ExplorerBranchRecord } from '@/lib/reality-layout';
import { formatTokenSymbol } from './MotionPrimitives';

export function SalePractice({ baseline, decimalsByMint }: {
  baseline: ExplorerBranchRecord;
  decimalsByMint: Record<string, number>;
}) {
  const [buy, setBuy] = useState(50);
  const [sell, setSell] = useState(100);
  const purchase = baseline.events.find(event => event.sequenceIndex === 1);
  const sale = baseline.events.find(event => event.sequenceIndex === 2);
  const outputs = purchase?.outputAssetsJson ?? {};
  const inputs = sale?.inputAssetsJson ?? {};
  const mint = Object.keys(outputs).find(key => inputs[key] && inputs[key] === outputs[key]);
  if (!mint) return null;
  const decimals = tryResolveExplorerDecimals(mint, decimalsByMint, purchase?.decimalsByMintJson);
  if (decimals === null) return null;
  const full = BigInt(outputs[mint]!);
  if (full <= 0n) return null;
  const held = full * BigInt(buy) / 100n;
  const requested = full * BigInt(sell) / 100n;
  const remaining = held - requested;
  const format = (value: bigint) => formatExplorerQty(value.toString(), decimals) + ' ' + formatTokenSymbol(mint);
  const controls = [
    { label: 'Tokens bought', value: buy, quantity: held, change: setBuy, color: 'var(--fm-alt)' },
    { label: 'Tokens to sell', value: sell, quantity: requested, change: setSell,
      color: remaining < 0n ? 'var(--fm-conflict)' : 'var(--fm-accent-ink-lime)' },
  ];
  return (
    <section aria-label="Practice sizing a sale" className="mt-8 border-t border-fm-divider pt-6">
      <h3 className="text-xl font-bold">Can you cover the whole order?</h3>
      <p className="text-sm text-fm-muted mt-2">Try different quantities. Here, 100% is {format(full)}.
        This exercise counts only tokens from the purchase. It ignores fees, prices and other holdings.</p>
      {controls.map(({label, quantity, value, change, color}) => (
        <label key={label} className="block mt-5 text-sm font-semibold">
          <span className="flex flex-wrap justify-between gap-2">{label}<span className="tabular-nums">{value}% · {format(quantity)}</span></span>
          <input className="block w-full h-11 cursor-pointer" type="range" min={5} max={100} step={5}
            aria-label={label} aria-valuetext={format(quantity)} style={{accentColor: color}}
            value={value} onChange={event => change(event.target.valueAsNumber)}/>
        </label>
      ))}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <output className="font-semibold" aria-live="polite">{remaining < 0n ? `Short by ${format(-remaining)}`
          : remaining === 0n ? 'Exact match. You can sell every token.' : `${format(remaining)} left after the sale`}</output>
        <button type="button" onClick={() => setSell(buy)} className="min-h-11 px-4 border border-fm-divider bg-fm-elevated rounded-lg text-sm font-semibold">
          Match sale to purchase
        </button>
      </div>
    </section>
  );
}
