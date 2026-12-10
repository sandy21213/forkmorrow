import { StaticPublicPage } from '@/components/StaticPublicPage';

export default function AboutPage() {
  return (
    <StaticPublicPage
      title="About Forkmorrow"
      subtitle="One wallet. Infinite realities. Built for the CoinGecko × Superteam Long Tail Hackathon."
      sections={[
        {
          heading: 'Mission',
          body: 'Every Solana wallet has a history. Forkmorrow transforms that history into a safe, educational, interactive multiverse where users can learn from past decisions without executing speculative real-money trades.',
        },
      ]}
    />
  );
}
