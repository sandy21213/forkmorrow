'use client';

interface CoinGeckoAttributionProps {
  label?: string;
  variant?: 'inline' | 'badge' | 'footer';
  className?: string;
}

/**
 * CoinGecko API data attribution following https://brand.coingecko.com/resources/attribution-guide.
 * Uses legible sans-serif typography (>= 11px), flat colors, and a direct link to CoinGecko.
 */
export function CoinGeckoAttribution({
  label,
  variant = 'inline',
  className = '',
}: CoinGeckoAttributionProps) {
  const prefix =
    label ?? (variant === 'footer' ? 'Market data powered by' : 'Price data provided by');

  const baseClass =
    variant === 'badge'
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-fm-divider bg-fm-elevated px-2.5 py-1 text-[11px] font-sans text-fm-muted'
      : variant === 'footer'
        ? 'inline-flex items-center gap-1 text-xs font-sans text-fm-muted'
        : 'inline-flex items-center gap-1 text-[11px] font-sans text-fm-muted';

  return (
    <span className={`${baseClass} ${className}`.trim()}>
      <span>{prefix}</span>
      <a
        href="https://www.coingecko.com/en/api"
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold text-fm-ink underline underline-offset-2 hover:text-fm-accent-ink"
      >
        CoinGecko
      </a>
    </span>
  );
}
