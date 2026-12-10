import { Connection, PublicKey } from '@solana/web3.js';
import type {
  DiscoveredTokenAccount,
  DiscoveredWalletAccounts,
  ProviderCapabilities,
  RawSolanaTransaction,
  SolanaArchivalProvider,
  SolanaNetwork,
  TransactionPageOptions,
  TransactionPageResult,
} from '../types.js';

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const STAKE_PROGRAM_ID = new PublicKey('Stake11111111111111111111111111111111111111');

export class StandardRpcArchivalProvider implements SolanaArchivalProvider {
  readonly name = 'solana-standard-rpc';
  private connection: Connection;
  private network: SolanaNetwork;

  constructor(rpcUrl: string, network: SolanaNetwork = 'mainnet-beta') {
    this.connection = new Connection(rpcUrl, { commitment: 'finalized' });
    this.network = network;
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    let latestSlot: number | null = null;
    try {
      latestSlot = await this.connection.getSlot('finalized');
    } catch {
      // ignore if offline
    }
    return {
      providerName: this.name,
      supportsFullHistoryPagination: true,
      supportsAtaDiscovery: true,
      supportsHistoricalAccountState: false,
      supportsHistoricalProgramBinaries: false,
      supportsHistoricalExecution: false,
      earliestAvailableSlot: null,
      latestAvailableSlot: latestSlot,
      notes: [
        'Uses getSignaturesForAddress + getTransaction(maxSupportedTransactionVersion: 0).',
        'Public mainnet RPC nodes may rate-limit deep historical backfills.',
      ],
    };
  }

  async discoverWalletAccounts(walletAddress: string): Promise<DiscoveredWalletAccounts> {
    const owner = new PublicKey(walletAddress);
    const [lamports, splAccounts, token2022Accounts, stakeAccounts] = await Promise.all([
      this.connection.getBalance(owner, 'finalized'),
      this.connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }),
      this.connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }),
      Promise.race([
        this.connection
          .getProgramAccounts(STAKE_PROGRAM_ID, {
            filters: [{ memcmp: { offset: 12, bytes: owner.toBase58() } }],
            dataSlice: { offset: 0, length: 0 },
          })
          .catch(() => []),
        new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 2000)),
      ]),
    ]);

    const mapParsed = (
      items: typeof splAccounts.value,
      programId: string
    ): DiscoveredTokenAccount[] =>
      items.map((item) => {
        const info = item.account.data.parsed?.info;
        return {
          address: item.pubkey.toBase58(),
          mint: String(info?.mint ?? ''),
          owner: String(info?.owner ?? walletAddress),
          programId,
          amountBase: String(info?.tokenAmount?.amount ?? '0'),
          decimals: Number(info?.tokenAmount?.decimals ?? 0),
          isClosed: false,
        };
      });

    return {
      walletAddress,
      network: this.network,
      solLamports: String(lamports),
      tokenAccounts: [
        ...mapParsed(splAccounts.value, TOKEN_PROGRAM_ID.toBase58()),
        ...mapParsed(token2022Accounts.value, TOKEN_2022_PROGRAM_ID.toBase58()),
      ],
      stakeAccounts: stakeAccounts.map((s) => s.pubkey.toBase58()),
      discoveredAt: new Date().toISOString(),
    };
  }

  async fetchTransactions(
    walletAddress: string,
    options: TransactionPageOptions = {}
  ): Promise<TransactionPageResult> {
    const pubkey = new PublicKey(walletAddress);
    const limit = Math.min(options.limit ?? 25, 100);
    const timeoutMs = options.timeoutMs ?? 8000;
    const withTimeout = async <T>(promise: Promise<T>, label: string): Promise<T> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          promise,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const signatures = await withTimeout(
      this.connection.getSignaturesForAddress(pubkey, {
        limit,
        before: options.beforeSignature ?? options.cursorToken,
      }),
      'getSignaturesForAddress'
    );

    if (signatures.length === 0) {
      return { transactions: [], hasMore: false, sourceProvider: this.name };
    }

    const sigList = signatures.map((s) => s.signature);
    const parsedTxs: Array<Awaited<ReturnType<Connection['getTransaction']>>> = [];

    // Paced fetching in small chunks with backoff to prevent 429 Too Many Requests on standard RPCs
    const chunkSize = 3;
    for (let start = 0; start < sigList.length; start += chunkSize) {
      const chunk = sigList.slice(start, start + chunkSize);
      const chunkResults = await Promise.all(
        chunk.map(async (sig) => {
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              return await withTimeout(
                this.connection.getTransaction(sig, {
                  maxSupportedTransactionVersion: 0,
                  commitment: 'finalized',
                }),
                'getTransaction'
              );
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              if (msg.includes('429') && attempt < 2) {
                await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
                continue;
              }
              throw err;
            }
          }
          return null;
        })
      );
      parsedTxs.push(...chunkResults);
      if (start + chunkSize < sigList.length) {
        await new Promise((r) => setTimeout(r, 200));
      }
    }

    const transactions: RawSolanaTransaction[] = [];
    for (let i = 0; i < parsedTxs.length; i++) {
      const tx = parsedTxs[i];
      const sigInfo = signatures[i];
      if (!tx || !sigInfo) continue;
      transactions.push(normalizeWeb3Transaction(sigInfo.signature, tx, i, this.name));
    }

    if (options.sortOrder === 'asc') {
      transactions.sort((a, b) => a.slot - b.slot || a.txIndex - b.txIndex);
    }

    const lastSig = signatures[signatures.length - 1]?.signature;
    return {
      transactions,
      nextCursor: lastSig,
      hasMore: signatures.length === limit,
      sourceProvider: this.name,
    };
  }

  async fetchTransactionBySignature(signature: string): Promise<RawSolanaTransaction | null> {
    const tx = await this.connection.getTransaction(signature, {
      maxSupportedTransactionVersion: 0,
      commitment: 'finalized',
    });
    if (!tx) return null;
    return normalizeWeb3Transaction(signature, tx, 0, this.name);
  }
}

export function normalizeWeb3Transaction(
  signature: string,
  tx: NonNullable<Awaited<ReturnType<Connection['getTransaction']>>>,
  fallbackTxIndex: number,
  sourceProvider: string
): RawSolanaTransaction {
  const message = tx.transaction.message;
  const staticKeys = message.staticAccountKeys.map((k) => k.toBase58());
  const loadedWritable = tx.meta?.loadedAddresses?.writable?.map((k) => k.toBase58()) ?? [];
  const loadedReadonly = tx.meta?.loadedAddresses?.readonly?.map((k) => k.toBase58()) ?? [];
  const allKeys = [...staticKeys, ...loadedWritable, ...loadedReadonly];

  const accountKeys = allKeys.map((pubkey, idx) => ({
    pubkey,
    signer: idx < message.header.numRequiredSignatures,
    writable:
      idx < message.header.numRequiredSignatures - message.header.numReadonlySignedAccounts ||
      (idx >= message.header.numRequiredSignatures &&
        idx < staticKeys.length - message.header.numReadonlyUnsignedAccounts) ||
      (idx >= staticKeys.length && idx < staticKeys.length + loadedWritable.length),
  }));

  const instructions = message.compiledInstructions.map((ix) => ({
    programIdIndex: ix.programIdIndex,
    accounts: Array.from(ix.accountKeyIndexes),
    data: typeof ix.data === 'string' ? ix.data : Buffer.from(ix.data).toString('base64'),
  }));

  const innerInstructions = (tx.meta?.innerInstructions ?? []).map((inner) => ({
    index: inner.index,
    instructions: inner.instructions.map((ix) => ({
      programIdIndex: ix.programIdIndex,
      accounts: Array.from(ix.accounts),
      data: ix.data,
    })),
  }));

  return {
    signature,
    slot: tx.slot,
    txIndex: fallbackTxIndex,
    blockTime: tx.blockTime ?? null,
    succeeded: tx.meta?.err === null,
    err: tx.meta?.err ?? null,
    feeLamports: String(tx.meta?.fee ?? 0),
    computeUnitsConsumed: tx.meta?.computeUnitsConsumed ?? null,
    version: tx.version === 0 ? 0 : 'legacy',
    accountKeys,
    loadedAddresses:
      loadedWritable.length > 0 || loadedReadonly.length > 0
        ? { writable: loadedWritable, readonly: loadedReadonly }
        : undefined,
    preBalances: (tx.meta?.preBalances ?? []).map(String),
    postBalances: (tx.meta?.postBalances ?? []).map(String),
    preTokenBalances: (tx.meta?.preTokenBalances ?? []).map((b) => ({
      accountIndex: b.accountIndex,
      mint: b.mint,
      owner: b.owner,
      programId: b.programId,
      uiTokenAmount: {
        amount: b.uiTokenAmount.amount,
        decimals: b.uiTokenAmount.decimals,
        uiAmountString: b.uiTokenAmount.uiAmountString,
      },
    })),
    postTokenBalances: (tx.meta?.postTokenBalances ?? []).map((b) => ({
      accountIndex: b.accountIndex,
      mint: b.mint,
      owner: b.owner,
      programId: b.programId,
      uiTokenAmount: {
        amount: b.uiTokenAmount.amount,
        decimals: b.uiTokenAmount.decimals,
        uiAmountString: b.uiTokenAmount.uiAmountString,
      },
    })),
    instructions,
    innerInstructions,
    logMessages: tx.meta?.logMessages ?? [],
    sourceProvider,
  };
}
