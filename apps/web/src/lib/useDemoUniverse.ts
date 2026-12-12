import { useQuery } from '@tanstack/react-query';
import type { EvidenceLevelType } from '@forkmorrow/ui';

interface DemoEvent {
  id: string;
  eventIdentity?: string | null;
  sequenceIndex: number;
  slot: string;
  blockTime?: string | null;
  actionType: string;
  protocolSlug?: string | null;
  status: string;
  evidenceLevel: EvidenceLevelType;
  inputAssetsJson?: Record<string, string> | null;
  outputAssetsJson?: Record<string, string> | null;
  decimalsByMintJson?: Record<string, number> | null;
  feeLamports?: string;
  notes: string | null;
  valuationUsd: string | null;
}

interface DemoBranch {
  id: string;
  name: string;
  isBaseline: boolean;
  initialBalancesJson?: Record<string, string> | null;
  continuationPolicy: string;
  evidenceLevel: EvidenceLevelType;
  events: DemoEvent[];
}

interface DemoResponse {
  universe: {
    id: string;
    name: string;
    description: string;
    wallet: { address: string };
    decimalsByMint?: Record<string, number>;
    branches: DemoBranch[];
  };
}

// Only the shared, read-only example is cached. Private forks use their own API.
const cacheKey = 'forkmorrow.publicExample.v1';
const lifetime = 60_000;

async function loadExample(): Promise<DemoResponse> {
  try {
    const cached = JSON.parse(sessionStorage.getItem(cacheKey) ?? 'null');
    if (cached?.expires > Date.now() && cached.data?.universe?.branches?.length) {
      return cached.data;
    }
  } catch {
    // Storage may be disabled or contain an older response.
  }
  const res = await fetch('/api/v1/demo/universe');
  if (!res.ok) throw new Error('Failed to load demo universe');
  const data: DemoResponse = await res.json();
  if (!data.universe?.branches?.some(branch => branch.isBaseline && branch.events?.length)) {
    throw new Error('Demo history is incomplete');
  }
  try {
    sessionStorage.setItem(cacheKey, JSON.stringify({ data, expires: Date.now() + lifetime }));
  } catch {
    // React Query can still reuse the in-memory response.
  }
  return data;
}

export function useDemoUniverse() {
  return useQuery({ queryKey: ['demo-universe'], queryFn: loadExample, retry: 1 });
}
