import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/**/*.{ts,tsx}',
    '../../packages/ui/src/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        obsidian: '#080B10',
        bone: '#EDEDE4',
        acidLime: '#BDFF69',
        iris: '#8C80FF',
        solar: '#FF7657',
        graphite: '#1A2029',
        mutedSilver: '#89919E',
        borderFlat: '#2B3340',
        // Semantic theme-aware tokens backed by CSS variables
        'fm-page': 'var(--fm-page)',
        'fm-panel': 'var(--fm-panel)',
        'fm-elevated': 'var(--fm-elevated)',
        'fm-ink': 'var(--fm-ink)',
        'fm-muted': 'var(--fm-muted)',
        'fm-divider': 'var(--fm-divider)',
        'fm-focus': 'var(--fm-focus)',
        'fm-selected': 'var(--fm-selected)',
        'fm-recorded': 'var(--fm-recorded)',
        'fm-alt': 'var(--fm-alt)',
        'fm-conflict': 'var(--fm-conflict)',
        // Legacy aliases
        porcelain: '#EDEDE4',
        slateMuted: '#89919E',
        mint: '#BDFF69',
        aurora: '#8C80FF',
        magenta: '#FF7657',
        cyber: '#8C80FF',
        amberFlat: '#FF7657',
        dangerFlat: '#FF7657',
      },
      fontFamily: {
        sans: ['Geist', 'Inter', 'system-ui', 'sans-serif'],
        serif: ['Instrument Serif', 'Georgia', 'serif'],
        mono: ['IBM Plex Mono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
