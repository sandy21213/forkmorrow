'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { PublicNav } from '@/components/Shell';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';
import { ForkAtlasDiagram } from '@/components/ForkAtlasDiagram';
import type { BranchRecord } from '@/components/BranchingTimeline';
import {
  findFirstConsequence,
  GUIDED_DEMO_FALLBACK_BRANCHES,
  orderGuidedBranches,
  resolveBranchByDecisionKey,
  serializeGuidedExplorerParams,
  type ExplorerBranchRecord,
  type GuidedRealityKey,
} from '@/lib/reality-layout';
import { ArrowRight, Clock, Sparkles } from 'lucide-react';

export default function LandingPage() {
  const router = useRouter();
  const { data } = useQuery({
    queryKey: ['homepage-demo-universe'],
    queryFn: async () => {
      const res = await fetch('/api/v1/demo/universe');
      if (!res.ok) throw new Error('Demo unavailable');
      return res.json() as Promise<{
        universe: {
          id: string;
          decimalsByMint?: Record<string, number>;
          branches: BranchRecord[];
        };
      }>;
    },
    retry: 1,
  });

  const isLiveDemo = Boolean(data?.universe?.branches?.length);
  const branches = isLiveDemo
    ? (orderGuidedBranches(
        data!.universe.branches as unknown as ExplorerBranchRecord[]
      ) as unknown as BranchRecord[])
    : (GUIDED_DEMO_FALLBACK_BRANCHES as unknown as BranchRecord[]);
  const decimalsByMint = data?.universe?.decimalsByMint ?? {};

  // Fresh visit starts on the original purchase (Step #2: Mar 2, 2024)
  const [selectedDecision, setSelectedDecision] = useState<GuidedRealityKey>('ORIGINAL');
  const [selectedEventSeq, setSelectedEventSeq] = useState<number>(1);
  const [consequenceRevealed, setConsequenceRevealed] = useState<boolean>(false);

  const resolvedBranch = resolveBranchByDecisionKey(
    branches as unknown as ExplorerBranchRecord[],
    selectedDecision
  );
  const activeBranch = resolvedBranch.branch;
  const immediateParent =
    (branches as unknown as ExplorerBranchRecord[]).find(
      (b) => b.id === activeBranch?.parentBranchId
    ) ?? (branches[0] as unknown as ExplorerBranchRecord | undefined);
  const selectedBranchId = activeBranch?.id ?? branches[0]?.id ?? '';

  const activeConsequence = findFirstConsequence(
    activeBranch,
    immediateParent,
    decimalsByMint
  );
  const showChapterConsequence = Boolean(
    consequenceRevealed && activeBranch && !activeBranch.isBaseline && activeConsequence.found
  );

  const demoHref = `/demo?${serializeGuidedExplorerParams({
    reality: selectedDecision,
    event: selectedEventSeq,
    reveal: consequenceRevealed,
  })}`;
  const customEditorHref = `/demo?${serializeGuidedExplorerParams({
    reality: selectedDecision,
    event: 1,
    reveal: consequenceRevealed,
    openEditor: true,
  })}`;

  return (
    <div className="min-h-screen flex flex-col bg-fm-page text-fm-ink">
      <PublicNav />

      <main className="flex-1">
        {/* The Fork Atlas Spread */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 pt-8 pb-14 sm:pt-12 sm:pb-16 space-y-8">
          <ForkAtlasDiagram
            variant="spread"
            isGuidedBonkDemo={true}
            branches={branches as unknown as ExplorerBranchRecord[]}
            selectedBranchId={selectedBranchId}
            selectedEventSeq={selectedEventSeq}
            decimalsByMint={decimalsByMint}
            enableRevealGate={true}
            consequenceRevealed={consequenceRevealed}
            selectedDecision={selectedDecision}
            provenanceCaption={
              isLiveDemo
                ? 'Simulation using demo history.'
                : 'Interactive visual concept - illustrative, not live wallet data.'
            }
            onSelectDecision={(decision) => {
              setSelectedDecision(decision);
              setSelectedEventSeq(1);
              setConsequenceRevealed(false);
            }}
            onRevealConsequence={(seq) => {
              setConsequenceRevealed(true);
              setSelectedEventSeq(seq);
            }}
            onTryAnotherAmount={() => router.push(customEditorHref)}
            onSelectBranchAndEvent={(branchId, seq) => {
              const matched = resolveBranchByDecisionKey(
                branches as unknown as ExplorerBranchRecord[],
                branchId
              );
              if (matched.decisionKey) setSelectedDecision(matched.decisionKey);
              setSelectedEventSeq(seq);
            }}
            onContinueAction={() => router.push(demoHref)}
            continueLabel="Open full demo"
          />

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-fm-divider pt-5 text-sm">
            <div className="flex flex-wrap items-center gap-4">
              <Link
                href="/app/time-machine"
                className="inline-flex min-h-[40px] items-center gap-2 font-semibold text-fm-ink hover:underline"
              >
                <Clock className="w-4 h-4" />
                <span>Explore a wallet</span>
              </Link>
              <Link
                href="/app/replay"
                className="inline-flex min-h-[40px] items-center gap-2 font-semibold text-fm-muted hover:text-fm-ink"
              >
                <Sparkles className="w-4 h-4" />
                <span>Blind Replay</span>
              </Link>
            </div>
            <Link
              href={demoHref}
              className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-mono font-semibold text-fm-muted hover:text-fm-ink"
            >
              <span>Open full demo</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>

        {/* Recorded History Ledger */}
        <section className="border-t border-fm-divider bg-fm-panel py-14 sm:py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 grid gap-8 md:grid-cols-[0.4fr_1fr] items-start">
            <div className="text-sm font-semibold text-fm-muted">
              The recorded trade
            </div>
            <div className="space-y-5">
              <h2 className="font-serif text-2xl sm:text-4xl font-normal tracking-tight text-fm-ink">
                One recorded path: 10 SOL into 52M BONK, then sold four days later.
              </h2>
              <p className="text-base text-fm-muted max-w-2xl leading-relaxed">
                On March 2, 2024, this wallet swapped 10 SOL for 52M BONK on Jupiter, then sold all
                52M BONK on March 6 for 1,612 USDC on Raydium.
              </p>
              <div className="grid sm:grid-cols-3 gap-5 pt-2 tabular-nums">
                <div className="border-t border-fm-divider pt-3">
                  <div className="text-xs text-fm-muted">Opening balance</div>
                  <div className="text-lg font-mono font-bold text-fm-ink mt-1">15.00 SOL</div>
                </div>
                <div className="border-t border-fm-divider pt-3">
                  <div className="text-xs text-fm-muted">Mar 2 · Purchase</div>
                  <div className="text-lg font-mono font-bold text-fm-ink mt-1">10 SOL → 52M BONK</div>
                </div>
                <div className="border-t border-fm-divider pt-3">
                  <div className="text-xs text-fm-muted">Mar 6 · Later sale</div>
                  <div className="text-lg font-mono font-bold text-fm-ink mt-1">52M BONK → 1,612 USDC</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Later Event Chapter - strictly respects visitor reveal decision */}
        <section
          id="consequences-chapter"
          className="border-t border-fm-divider bg-fm-page py-14 sm:py-16"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 grid gap-8 md:grid-cols-[0.4fr_1fr] items-start">
            <div className="text-sm font-semibold text-fm-muted">
              The later sale
            </div>
            {showChapterConsequence ? (
              <div className="space-y-4">
                <h2 className="font-serif text-2xl sm:text-4xl font-normal tracking-tight text-fm-ink">
                  {activeConsequence.headline}
                </h2>
                <p className="text-base text-fm-ink max-w-2xl leading-relaxed">
                  {activeConsequence.explanation}
                </p>
                {activeConsequence.coverageNote && (
                  <p className="text-xs font-mono text-fm-muted">
                    {activeConsequence.coverageNote}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <h2 className="font-serif text-2xl sm:text-4xl font-normal tracking-tight text-fm-ink">
                  Could the later sale still go through?
                </h2>
                <p className="text-base text-fm-muted max-w-2xl leading-relaxed">
                  On March 6, 2024, the recorded wallet sold 52M BONK for 1,612 USDC on Raydium.
                  Depending on your chosen purchase size and replay policy, changing the earlier buy
                  can block, resize, or skip that later sale.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    document
                      .getElementById('reality-explorer')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BDFF69] px-4 py-2 text-sm font-bold text-[#080B10] hover:opacity-95"
                >
                  <span>Return to the purchase</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Your History */}
        <section className="border-t border-fm-divider bg-fm-panel py-14 sm:py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 grid gap-8 md:grid-cols-[0.4fr_1fr] items-start">
            <div className="text-sm font-semibold text-fm-muted">
              Your wallet
            </div>
            <div className="space-y-4">
              <h2 className="font-serif text-2xl sm:text-4xl font-normal tracking-tight text-fm-ink">
                Test your own Solana history without signing a transaction.
              </h2>
              <p className="text-base text-fm-muted max-w-2xl leading-relaxed">
                Watch any public address or connect a wallet in read-only mode. Forkmorrow resolves
                opening balances on the server and keeps your custom branches private.
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                <Link
                  href="/app/time-machine"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BDFF69] px-5 py-2.5 text-sm font-bold text-[#080B10] hover:opacity-95"
                >
                  <Clock className="w-4 h-4" />
                  <span>Explore a wallet</span>
                </Link>
                <Link
                  href="/app/multiverse"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-fm-divider bg-fm-elevated px-5 py-2.5 text-sm font-semibold text-fm-ink hover:border-fm-focus"
                >
                  <span>Open Multiverse</span>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-fm-divider bg-fm-page py-8 text-xs text-fm-muted">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 font-mono">
            <span>Forkmorrow · Read-only Solana counterfactual engine</span>
            <CoinGeckoAttribution variant="footer" />
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/demo" className="hover:text-fm-ink">Demo</Link>
            <Link href="/methodology" className="hover:text-fm-ink">Methodology</Link>
            <Link href="/supported-protocols" className="hover:text-fm-ink">Protocols</Link>
            <Link href="/privacy" className="hover:text-fm-ink">Privacy</Link>
            <Link href="/terms" className="hover:text-fm-ink">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
