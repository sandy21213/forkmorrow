import React from 'react';
import { FORKMORROW_TOKENS } from './tokens.js';

export type EvidenceLevelType = keyof typeof FORKMORROW_TOKENS.evidenceLabels;

export function ForkmorrowLogo({
  className = 'w-7 h-7',
  variant = 'dark',
}: {
  className?: string;
  variant?: 'dark' | 'light';
}) {
  const bg = variant === 'light' ? '#EDEDE4' : '#080B10';
  const strokeMain = variant === 'light' ? '#080B10' : '#EDEDE4';
  const border = variant === 'light' ? '#080B10' : '#2B3340';

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Forkmorrow logo"
    >
      <rect width="32" height="32" rx="7" fill={bg} stroke={border} strokeWidth="1.5" />
      {/* Continuous recorded line */}
      <path d="M5 16H14.5" stroke={strokeMain} strokeWidth="2.5" strokeLinecap="round" />
      {/* Acid Lime primary alternative branch */}
      <path
        d="M14.5 16C18 16 19.5 9 26.5 9"
        stroke="#BDFF69"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* Iris parallel reality branch */}
      <path
        d="M14.5 16C18 16 19.5 23 26.5 23"
        stroke="#8C80FF"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* Origin, Solar divergence node, and branch endpoints */}
      <circle cx="5.5" cy="16" r="2.1" fill={strokeMain} />
      <rect x="12.2" y="13.7" width="4.6" height="4.6" rx="1" transform="rotate(45 14.5 16)" fill="#FF7657" />
      <circle cx="26.5" cy="9" r="2.2" fill="#BDFF69" />
      <circle cx="26.5" cy="23" r="2.2" fill="#8C80FF" />
    </svg>
  );
}

export function EvidenceBadge({
  level,
  compact = false,
}: {
  level: EvidenceLevelType | string;
  compact?: boolean;
}) {
  const meta =
    FORKMORROW_TOKENS.evidenceLabels[level as EvidenceLevelType] ??
    FORKMORROW_TOKENS.evidenceLabels.MARKET_BASED_SIMULATION;
  const colorClasses =
    level === 'VERIFIED_HISTORICAL_STATE'
      ? 'border-[#BDFF69] bg-[#080B10] text-[#BDFF69]'
      : level === 'HISTORICALLY_EXECUTED_SIMULATION'
        ? 'border-[#8C80FF] bg-[#080B10] text-[#8C80FF]'
        : level === 'ILLUSTRATIVE_DEMO'
          ? 'border-[#FF7657] bg-[#080B10] text-[#FF7657]'
          : 'border-[#EDEDE4] bg-[#080B10] text-[#EDEDE4]';

  return (
    <span
      title={meta.description}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-mono font-semibold tracking-tight ${colorClasses}`}
    >
      <span aria-hidden="true">{meta.symbol}</span>
      <span>{compact ? meta.short : meta.label}</span>
    </span>
  );
}
