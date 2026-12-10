import { describe, it, expect } from 'vitest';
import type { RawSolanaTransaction } from '@forkmorrow/solana';
import { ProtocolAdapterRegistry, SOL_MINT } from '@forkmorrow/protocol-adapters';

const WALLET = 'Wa11etTest111111111111111111111111111111111';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

function makeTx(overrides: Partial<RawSolanaTransaction>): RawSolanaTransaction {
  return {
    signature: 'sig1',
    slot: 250_000_000,
    txIndex: 0,
    blockTime: 1709290000,
    succeeded: true,
    err: null,
    feeLamports: '5000',
    computeUnitsConsumed: 25000,
    version: 0,
    accountKeys: [
      { pubkey: WALLET, signer: true, writable: true },
      { pubkey: '11111111111111111111111111111111', signer: false, writable: false },
    ],
    preBalances: ['10000000000', '1'],
    postBalances: ['9999995000', '1'],
    preTokenBalances: [],
    postTokenBalances: [],
    instructions: [{ programIdIndex: 1, accounts: [0], data: '' }],
    innerInstructions: [],
    logMessages: [],
    sourceProvider: 'golden-fixture',
    ...overrides,
  };
}

describe('14 Historical Golden Fixtures', () => {
  const registry = new ProtocolAdapterRegistry();

  it('1. Native SOL transfer outflow', () => {
    const tx = makeTx({
      preBalances: ['10000000000', '1'],
      postBalances: ['8999995000', '1'],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.actionType).toBe('EXTERNAL_OUTFLOW');
    expect(decoded[0]?.deltas[0]?.deltaBase).toBe('-1000000000');
  });

  it('2. Incoming SPL token transfer', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', signer: false, writable: false },
      ],
      preTokenBalances: [],
      postTokenBalances: [
        { accountIndex: 2, mint: USDC, owner: WALLET, uiTokenAmount: { amount: '50000000', decimals: 6 } },
      ],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.protocolSlug).toBe('spl-token');
    expect(decoded[0]?.deltas[0]?.deltaBase).toBe('50000000');
  });

  it('3. Associated Token Account (ATA) creation', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', signer: false, writable: false },
      ],
      preBalances: ['5000000000', '1'],
      postBalances: ['4997955720', '1'], // rent exempt 2,039,280 + 5000 fee
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.protocolSlug).toBe('spl-token');
  });

  it('4. Token account closure (rent reclaimed)', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', signer: false, writable: false },
      ],
      preBalances: ['5000000000', '1'],
      postBalances: ['5002034280', '1'],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.actionType).toBe('EXTERNAL_INFLOW');
    expect(decoded[0]?.deltas[0]?.deltaBase).toBe('2039280');
  });

  it('5. Wrapped SOL (WSOL) wrap', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', signer: false, writable: false },
      ],
      preBalances: ['5000000000', '1'],
      postBalances: ['3999995000', '1'],
      postTokenBalances: [
        { accountIndex: 2, mint: SOL_MINT, owner: WALLET, uiTokenAmount: { amount: '1000000000', decimals: 9 } },
      ],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.protocolSlug).toBe('spl-token');
  });

  it('6. Jupiter v6 routed swap (SOL -> BONK)', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', signer: false, writable: false },
      ],
      preBalances: ['15000000000', '1'],
      postBalances: ['4999975000', '1'],
      feeLamports: '25000',
      postTokenBalances: [
        { accountIndex: 2, mint: BONK, owner: WALLET, uiTokenAmount: { amount: '5200000000000', decimals: 5 } },
      ],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.actionType).toBe('JUPITER_SWAP');
    expect(decoded[0]?.deltas.length).toBe(2);
  });

  it('7. Raydium swap (BONK -> USDC)', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', signer: false, writable: false },
      ],
      preTokenBalances: [
        { accountIndex: 2, mint: BONK, owner: WALLET, uiTokenAmount: { amount: '5200000000000', decimals: 5 } },
      ],
      postTokenBalances: [
        { accountIndex: 2, mint: BONK, owner: WALLET, uiTokenAmount: { amount: '0', decimals: 5 } },
        { accountIndex: 3, mint: USDC, owner: WALLET, uiTokenAmount: { amount: '1612000000', decimals: 6 } },
      ],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.actionType).toBe('RAYDIUM_SWAP');
  });

  it('8. Orca Whirlpool swap', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', signer: false, writable: false },
      ],
      preBalances: ['5000000000', '1'],
      postBalances: ['3999995000', '1'],
      postTokenBalances: [
        { accountIndex: 2, mint: USDC, owner: WALLET, uiTokenAmount: { amount: '130000000', decimals: 6 } },
      ],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.actionType).toBe('ORCA_SWAP');
  });

  it('9. Meteora DLMM swap', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', signer: false, writable: false },
      ],
      preBalances: ['5000000000', '1'],
      postBalances: ['3999995000', '1'],
      postTokenBalances: [
        { accountIndex: 2, mint: USDC, owner: WALLET, uiTokenAmount: { amount: '129000000', decimals: 6 } },
      ],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.actionType).toBe('METEORA_SWAP');
  });

  it('10. Token-2022 transfer with transfer fee', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', signer: false, writable: false },
      ],
      preTokenBalances: [
        { accountIndex: 2, mint: 'T22Mint111111111111111111111111111111111111', owner: WALLET, uiTokenAmount: { amount: '1000000', decimals: 6 } },
      ],
      postTokenBalances: [
        { accountIndex: 2, mint: 'T22Mint111111111111111111111111111111111111', owner: WALLET, uiTokenAmount: { amount: '0', decimals: 6 } },
      ],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.protocolSlug).toBe('token-2022');
  });

  it('11. Failed transaction (fee paid, zero asset transfer)', () => {
    const tx = makeTx({
      succeeded: false,
      err: { InstructionError: [0, { Custom: 6001 }] },
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', signer: false, writable: false },
      ],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.actionType).toBe('FAILED_TRANSACTION');
    expect(decoded[0]?.deltas.length).toBe(0);
  });

  it('12. Native Stake delegation', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'Stake11111111111111111111111111111111111111', signer: false, writable: false },
      ],
      preBalances: ['10000000000', '1'],
      postBalances: ['4999995000', '1'],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.protocolSlug).toBe('stake-program');
  });

  it('13. Raydium LP deposit', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', signer: false, writable: false },
      ],
      preBalances: ['5000000000', '1'],
      postBalances: ['3999995000', '1'],
      postTokenBalances: [
        { accountIndex: 2, mint: 'LPToken11111111111111111111111111111111111', owner: WALLET, uiTokenAmount: { amount: '1000', decimals: 6 } },
      ],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.protocolSlug).toBe('raydium-amm');
  });

  it('14. Unknown program preserves observable evidence without fabricating state', () => {
    const tx = makeTx({
      accountKeys: [
        { pubkey: WALLET, signer: true, writable: true },
        { pubkey: 'UnkPrg1111111111111111111111111111111111111', signer: false, writable: false },
      ],
    });
    const decoded = registry.decodeTransaction(tx, WALLET);
    expect(decoded[0]?.protocolSlug).toBe('unknown-program');
    expect(decoded[0]?.isSupportedForCounterfactual).toBe(false);
  });
});
