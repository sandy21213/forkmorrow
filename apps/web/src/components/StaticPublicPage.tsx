import { PublicNav } from '@/components/Shell';

export function StaticPublicPage({
  title,
  subtitle,
  sections,
}: {
  title: string;
  subtitle: string;
  sections: Array<{ heading: string; body: string }>;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-obsidian text-porcelain">
      <PublicNav />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-12 sm:px-6 space-y-8">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-sm text-slateMuted">{subtitle}</p>
        </div>
        <div className="space-y-6">
          {sections.map((s) => (
            <section key={s.heading} className="rounded-xl border border-white/10 bg-graphite p-6 space-y-2">
              <h2 className="text-lg font-semibold">{s.heading}</h2>
              <p className="text-sm text-slateMuted leading-relaxed">{s.body}</p>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
