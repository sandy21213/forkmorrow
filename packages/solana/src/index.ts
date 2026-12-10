export * from './types.js';
export * from './providers/standard-rpc.js';
export * from './providers/helius.js';
export * from './providers/historical-state.js';

import { HeliusArchivalProvider } from './providers/helius.js';
import { StandardRpcArchivalProvider } from './providers/standard-rpc.js';
import {
  ConfigurableHistoricalStateProvider,
  UnavailableHistoricalStateProvider,
} from './providers/historical-state.js';
import type {
  HistoricalStateProvider,
  SolanaArchivalProvider,
  SolanaNetwork,
} from './types.js';

export function createSolanaProviders(env: {
  heliusApiKey?: string;
  solanaRpcUrl?: string;
  solanaArchivalRpcUrl?: string;
  historicalStateProviderUrl?: string;
  historicalStateProviderKey?: string;
  network?: SolanaNetwork;
}): {
  archival: SolanaArchivalProvider;
  fallbackArchival: SolanaArchivalProvider;
  historicalState: HistoricalStateProvider;
} {
  const network = env.network ?? 'mainnet-beta';
  const defaultRpc =
    network === 'devnet'
      ? 'https://api.devnet.solana.com'
      : 'https://api.mainnet-beta.solana.com';
  const rpcUrl = env.solanaArchivalRpcUrl || env.solanaRpcUrl || defaultRpc;

  const fallbackArchival = new StandardRpcArchivalProvider(rpcUrl, network);
  const archival = env.heliusApiKey
    ? new HeliusArchivalProvider(env.heliusApiKey, network)
    : fallbackArchival;

  const historicalState = env.historicalStateProviderUrl
    ? new ConfigurableHistoricalStateProvider({
        name: 'configured-historical-state-provider',
        endpointUrl: env.historicalStateProviderUrl,
        apiKey: env.historicalStateProviderKey,
      })
    : new UnavailableHistoricalStateProvider();

  return { archival, fallbackArchival, historicalState };
}
