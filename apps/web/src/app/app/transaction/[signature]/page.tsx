'use client';

import { useParams } from 'next/navigation';
import Link from 'next/link';

export default function TransactionDetailPage() {
  const { signature } = useParams<{ signature: string }>();
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">Transaction Evidence</h1>
      <div className="rounded-xl border border-white/10 bg-graphite p-5 space-y-2">
        <div className="text-xs text-slateMuted">Solana Signature</div>
        <div className="font-mono text-xs break-all text-mint">{signature}</div>
        <div className="pt-3 flex gap-3">
          <a
            href={`https://solscan.io/tx/${signature}`}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-aurora hover:underline"
          >
            Verify on Solscan ↗
          </a>
          <Link href="/app/time-machine" className="text-xs text-slateMuted hover:text-porcelain">
            Back to Time Machine
          </Link>
        </div>
      </div>
    </div>
  );
}
