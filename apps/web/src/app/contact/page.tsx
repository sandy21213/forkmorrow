import { StaticPublicPage } from '@/components/StaticPublicPage';

export default function ContactPage() {
  return (
    <StaticPublicPage
      title="Contact & Feedback"
      subtitle="Reach the Forkmorrow engineering team."
      sections={[
        {
          heading: 'Hackathon & Technical Inquiries',
          body: 'For technical questions, protocol adapter requests, or security disclosures, open an issue in the Forkmorrow repository or inspect /status for live service telemetry.',
        },
      ]}
    />
  );
}
