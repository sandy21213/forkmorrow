export type SolanaNetwork = 'mainnet-beta' | 'devnet';

export interface ProviderCapabilities {
  providerName: string;
  supportsFullHistoryPagination: boolean;
  supportsAtaDiscovery: boolean;
  supportsHistoricalAccountState: boolean;
  supportsHistoricalProgramBinaries: boolean;
  supportsHistoricalExecution: boolean;
  earliestAvailableSlot: number | null;
  latestAvailableSlot: number | null;
  notes: string[];
}

export interface TokenBalanceSnapshot {
  accountIndex: number;
  mint: string;
  owner?: string;
  programId?: string;
  uiTokenAmount: {
    amount: string; // integer base units
    decimals: number;
    uiAmountString?: string;
  };
}

export interface RawCompiledInstruction {
  programIdIndex: number;
  accounts: number[];
  data: string; // base58
}

export interface RawInnerInstruction {
  index: number;
  instructions: RawCompiledInstruction[];
}

export interface RawSolanaTransaction {
  signature: string;
  slot: number;
  txIndex: number;
  blockTime: number | null;
  succeeded: boolean;
  err: unknown;
  feeLamports: string; // bigint string
  computeUnitsConsumed: number | null;
  version: 'legacy' | 0;
  accountKeys: Array<{
    pubkey: string;
    signer: boolean;
    writable: boolean;
  }>;
  loadedAddresses?: {
    writable: string[];
    readonly: string[];
  };
  preBalances: string[]; // lamports
  postBalances: string[]; // lamports
  preTokenBalances: TokenBalanceSnapshot[];
  postTokenBalances: TokenBalanceSnapshot[];
  instructions: RawCompiledInstruction[];
  innerInstructions: RawInnerInstruction[];
  logMessages: string[];
  sourceProvider: string;
}

export interface DiscoveredTokenAccount {
  address: string;
  mint: string;
  owner: string;
  programId: string;
  amountBase: string;
  decimals: number;
  isClosed: boolean;
}

export interface DiscoveredWalletAccounts {
  walletAddress: string;
  network: SolanaNetwork;
  solLamports: string;
  tokenAccounts: DiscoveredTokenAccount[];
  stakeAccounts: string[];
  discoveredAt: string;
}

export interface TransactionPageOptions {
  limit?: number;
  cursorToken?: string;
  beforeSignature?: string;
  sortOrder?: 'asc' | 'desc';
  minSlot?: number;
  maxSlot?: number;
  timeoutMs?: number;
}

export interface TransactionPageResult {
  transactions: RawSolanaTransaction[];
  nextCursor?: string;
  hasMore: boolean;
  sourceProvider: string;
}

export interface SolanaArchivalProvider {
  readonly name: string;
  getCapabilities(): Promise<ProviderCapabilities>;
  discoverWalletAccounts(walletAddress: string): Promise<DiscoveredWalletAccounts>;
  fetchTransactions(
    walletAddress: string,
    options?: TransactionPageOptions
  ): Promise<TransactionPageResult>;
  fetchTransactionBySignature(signature: string): Promise<RawSolanaTransaction | null>;
}

export interface HistoricalAccountInfo {
  address: string;
  slot: number;
  ownerProgram: string;
  lamports: string;
  executable: boolean;
  dataBase64: string | null;
  dataHash: string;
  sourceProvider: string;
}

export interface HistoricalStateProvider {
  readonly name: string;
  getCapabilities(): Promise<ProviderCapabilities>;
  getAccountAtSlot(address: string, slot: number): Promise<HistoricalAccountInfo | null>;
}
