import Link from 'next/link';

export default function ChallengesPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Friend &amp; Community Challenges</h1>
      <p className="text-sm text-slateMuted">
        Open any Blind Replay scenario and click &ldquo;Challenge Friend&rdquo; to generate a
        privacy-preserving link that hides wallet balances.
      </p>
      <Link href="/app/replay" className="inline-block rounded-xl border-2 border-[#101018] bg-[#FF579E] px-4 py-2 text-sm font-extrabold text-[#101018] shadow-[3px_3px_0_0_#101018]">
        Browse Scenarios
      </Link>
    </div>
  );
}
