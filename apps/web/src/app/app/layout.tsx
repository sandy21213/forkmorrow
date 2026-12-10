import { ConsumerShell } from '@/components/Shell';

export default function ConsumerAppLayout({ children }: { children: React.ReactNode }) {
  return <ConsumerShell>{children}</ConsumerShell>;
}
