import { StandardRpcArchivalProvider } from './standard-rpc.js';
import type {
  DiscoveredWalletAccounts,
  ProviderCapabilities,
  RawSolanaTransaction,
  SolanaArchivalProvider,
  SolanaNetwork,
  TransactionPageOptions,
  TransactionPageResult,
} from '../types.js';

/**
 * Helius Archival Provider using `getTransactionsForAddress` (gTFA) JSON-RPC.
 * Falls back to StandardRpcArchivalProvider for account discovery and single-tx lookup.
 */
export class HeliusArchivalProvider implements SolanaArchivalProvider {
  readonly name = 'helius-gtfa';
  private readonly rpcUrl: string;
  private readonly fallback: StandardRpcArchivalProvider;

  constructor(apiKey: string, network: SolanaNetwork = 'mainnet-beta') {
    const base =
      network === 'devnet'
        ? 'https://devnet.helius-rpc.com'
        : 'https://mainnet.helius-rpc.com';
    this.rpcUrl = `${base}/?api-key=${apiKey}`;
    this.fallback = new StandardRpcArchivalProvider(this.rpcUrl, network);
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    const baseCaps = await this.fallback.getCapabilities();
    return {
      ...baseCaps,
      providerName: this.name,
      supportsFullHistoryPagination: true,
      supportsAtaDiscovery: true,
      notes: [
        'Uses Helius getTransactionsForAddress (gTFA) with chronological asc sorting and cursor pagination.',
        'Automatically includes Associated Token Account (ATA) balance changes.',
      ],
    };
  }

  async discoverWalletAccounts(walletAddress: string): Promise<DiscoveredWalletAccounts> {
    return this.fallback.discoverWalletAccounts(walletAddress);
  }

  async fetchTransactions(
    walletAddress: string,
    options: TransactionPageOptions = {}
  ): Promise<TransactionPageResult> {
    const body = {
      jsonrpc: '2.0',
      id: 'forkmorrow-gtfa',
      method: 'getTransactionsForAddress',
      params: [
        walletAddress,
        {
          transactionDetails: 'full',
          limit: Math.min(options.limit ?? 50, 100),
          sortOrder: options.sortOrder ?? 'asc',
          ...(options.cursorToken ? { paginationToken: options.cursorToken } : {}),
          ...(options.minSlot !== undefined || options.maxSlot !== undefined
            ? {
                filters: {
                  slot: {
                    ...(options.minSlot !== undefined ? { gte: options.minSlot } : {}),
                    ...(options.maxSlot !== undefined ? { lte: options.maxSlot } : {}),
                  },
                },
              }
            : {}),
        },
      ],
    };

    const res = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });

    if (!res.ok) {
      throw new Error(`Helius gTFA HTTP ${res.status}: ${await res.text()}`);
    }

    const json = (await res.json()) as {
      result?: {
        data?: Array<Record<string, unknown>>;
        paginationToken?: string;
      };
      error?: { message?: string };
    };

    if (json.error) {
      // Graceful fallback to standard RPC if gTFA is unavailable on the plan.
      // Never leak a Helius paginationToken into StandardRpcArchivalProvider.
      return this.fallback.fetchTransactions(walletAddress, {
        ...options,
        cursorToken: undefined,
      });
    }

    const items = json.result?.data ?? [];
    const transactions: RawSolanaTransaction[] = items.map((item, idx) => {
      const txObj = (item.transaction ?? {}) as Record<string, unknown>;
      const meta = (item.meta ?? {}) as Record<string, unknown>;
      const message = (txObj.message ?? {}) as Record<string, unknown>;
      const signatures = (txObj.signatures as string[] | undefined) ?? [];
      const accountKeysRaw = (message.accountKeys as Array<Record<string, unknown> | string> | undefined) ?? [];

      return {
        signature: String(item.signature ?? signatures[0] ?? ''),
        slot: Number(item.slot ?? 0),
        txIndex: Number(item.transactionIndex ?? idx),
        blockTime: item.blockTime !== undefined ? Number(item.blockTime) : null,
        succeeded: meta.err === null || meta.err === undefined,
        err: meta.err ?? null,
        feeLamports: String(meta.fee ?? 0),
        computeUnitsConsumed:
          meta.computeUnitsConsumed !== undefined ? Number(meta.computeUnitsConsumed) : null,
        version: item.version === 0 ? 0 : 'legacy',
        accountKeys: accountKeysRaw.map((k) =>
          typeof k === 'string'
            ? { pubkey: k, signer: false, writable: false }
            : {
                pubkey: String(k.pubkey ?? ''),
                signer: Boolean(k.signer),
                writable: Boolean(k.writable),
              }
        ),
        preBalances: ((meta.preBalances as Array<number | string>) ?? []).map(String),
        postBalances: ((meta.postBalances as Array<number | string>) ?? []).map(String),
        preTokenBalances: ((meta.preTokenBalances as RawSolanaTransaction['preTokenBalances']) ?? []),
        postTokenBalances: ((meta.postTokenBalances as RawSolanaTransaction['postTokenBalances']) ?? []),
        instructions: ((message.instructions as RawSolanaTransaction['instructions']) ?? []),
        innerInstructions: ((meta.innerInstructions as RawSolanaTransaction['innerInstructions']) ?? []),
        logMessages: ((meta.logMessages as string[]) ?? []),
        sourceProvider: this.name,
      };
    });

    return {
      transactions,
      nextCursor: json.result?.paginationToken,
      hasMore: Boolean(json.result?.paginationToken),
      sourceProvider: this.name,
    };
  }

  async fetchTransactionBySignature(signature: string): Promise<RawSolanaTransaction | null> {
    return this.fallback.fetchTransactionBySignature(signature);
  }
}
