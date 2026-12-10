import { createHash } from 'node:crypto';
import type {
  HistoricalAccountInfo,
  HistoricalStateProvider,
  ProviderCapabilities,
} from '../types.js';

export class ConfigurableHistoricalStateProvider implements HistoricalStateProvider {
  readonly name: string;
  private readonly endpointUrl: string;
  private readonly apiKey?: string;

  constructor(options: { name: string; endpointUrl: string; apiKey?: string }) {
    this.name = options.name;
    this.endpointUrl = options.endpointUrl;
    this.apiKey = options.apiKey;
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    return {
      providerName: this.name,
      supportsFullHistoryPagination: false,
      supportsAtaDiscovery: false,
      supportsHistoricalAccountState: Boolean(this.endpointUrl),
      supportsHistoricalProgramBinaries: false,
      supportsHistoricalExecution: false,
      earliestAvailableSlot: null,
      latestAvailableSlot: null,
      notes: [
        'Queries historical getAccountInfo with slot parameter where supported by Alchemy Account Archive / SVS Rewind / archival RPC.',
      ],
    };
  }

  async getAccountAtSlot(address: string, slot: number): Promise<HistoricalAccountInfo | null> {
    if (!this.endpointUrl) return null;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`;
    }

    const res = await fetch(this.endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'forkmorrow-hist-account',
        method: 'getAccountInfo',
        params: [address, { encoding: 'base64', minContextSlot: slot }],
      }),
    });

    if (!res.ok) return null;
    const json = (await res.json()) as {
      result?: {
        value?: {
          lamports: number;
          owner: string;
          executable: boolean;
          data: [string, string];
        } | null;
      };
    };

    const val = json.result?.value;
    if (!val) return null;

    const dataBase64 = Array.isArray(val.data) ? val.data[0] ?? null : null;
    const dataHash = createHash('sha256')
      .update(dataBase64 ?? '')
      .digest('hex');

    return {
      address,
      slot,
      ownerProgram: val.owner,
      lamports: String(val.lamports),
      executable: val.executable,
      dataBase64,
      dataHash,
      sourceProvider: this.name,
    };
  }
}

export class UnavailableHistoricalStateProvider implements HistoricalStateProvider {
  readonly name = 'unavailable-historical-state';

  async getCapabilities(): Promise<ProviderCapabilities> {
    return {
      providerName: this.name,
      supportsFullHistoryPagination: false,
      supportsAtaDiscovery: false,
      supportsHistoricalAccountState: false,
      supportsHistoricalProgramBinaries: false,
      supportsHistoricalExecution: false,
      earliestAvailableSlot: null,
      latestAvailableSlot: null,
      notes: [
        'No HISTORICAL_STATE_PROVIDER_URL configured. Exact historical account snapshots and ELF program binaries are unavailable; counterfactuals will use MARKET_BASED_SIMULATION.',
      ],
    };
  }

  async getAccountAtSlot(): Promise<HistoricalAccountInfo | null> {
    return null;
  }
}
