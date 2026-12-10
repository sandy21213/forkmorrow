import { StaticPublicPage } from '@/components/StaticPublicPage';

export default function ExplorePage() {
  return (
    <StaticPublicPage
      title="Explore Public Universes & Scenarios"
      subtitle="Curated Solana historical timelines and long-tail token replays."
      sections={[
        {
          heading: 'SOL → BONK → USDC Causal Dependency Demo',
          body: 'Open /demo to fork a real Solana swap sequence and observe how Strict Replay and Proportional Replay handle downstream broken dependencies.',
        },
        {
          heading: 'Blind Replay Archive',
          body: 'Visit /app/replay to test your decision-making on historical Solana market scenarios without hindsight bias.',
        },
      ]}
    />
  );
}
