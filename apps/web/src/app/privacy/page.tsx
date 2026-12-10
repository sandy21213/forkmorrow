import { StaticPublicPage } from '@/components/StaticPublicPage';

export default function PrivacyPage() {
  return (
    <StaticPublicPage
      title="Privacy Policy (Draft)"
      subtitle="Private by default. Non-custodial. Explicit consent for any onchain commitment."
      sections={[
        {
          heading: 'Data Handling & Private Defaults',
          body: 'Simulations, universes, and Future Capsules are private by default. Shared challenge links hide wallet addresses and balances unless explicitly enabled. We never request or store seed phrases or private keys.',
        },
        {
          heading: 'Onchain Commitments',
          body: 'Optional Future Capsule commitments use a salted SHA-256 hash so private reasoning cannot be guessed from the hash. Onchain Memo commitments are immutable once broadcast.',
        },
      ]}
    />
  );
}
