import Link from 'next/link';

export default function OnboardingPage() {
  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold">Welcome to Forkmorrow</h1>
      <p className="text-sm text-slateMuted">
        Choose how you want to begin exploring Solana wallet realities:
      </p>
      <div className="grid gap-4">
        <Link href="/app/time-machine" className="rounded-xl border border-mint/40 bg-graphite p-5 hover:bg-mint/5">
          <div className="font-semibold">Explore a Public Wallet Address</div>
          <div className="text-xs text-slateMuted mt-1">No wallet signature required.</div>
        </Link>
        <Link href="/demo" className="rounded-xl border border-aurora/40 bg-graphite p-5 hover:bg-aurora/5">
          <div className="font-semibold">Launch Curated Mainnet Demo</div>
          <div className="text-xs text-slateMuted mt-1">Fork a real SOL → BONK → USDC chain immediately.</div>
        </Link>
      </div>
    </div>
  );
}
