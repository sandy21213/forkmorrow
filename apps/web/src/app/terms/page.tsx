import { StaticPublicPage } from '@/components/StaticPublicPage';

export default function TermsPage() {
  return (
    <StaticPublicPage
      title="Terms of Service & Simulation Limitations (Draft)"
      subtitle="Educational counterfactual simulation - not financial advice."
      sections={[
        {
          heading: 'No Investment Advice',
          body: 'Forkmorrow provides historical reconstruction and hypothetical counterfactual simulations for educational purposes only. Hypothetical outcomes do not guarantee future performance and are not individualized investment recommendations.',
        },
      ]}
    />
  );
}
