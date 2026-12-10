import { describe, it, expect } from 'vitest';
import { resolveBalancesBeforeInstruction } from '@forkmorrow/reconstruction';
import {
  previewForkDecision,
  type TimelineActionEvent,
} from '@forkmorrow/simulation';
import type { RawSolanaTransaction } from '@forkmorrow/solana';
import { computeDecisionFingerprint } from '../../../apps/api/dist/index.js';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USER_WALLET = 'User1111111111111111111111111111111111111111';
const SPONSOR_WALLET = 'Sponsor1111111111111111111111111111111111111';

const SAMPLE_EVENT: TimelineActionEvent = {
  id: 'ev-10sol',
  eventIdentity: 'sigDemo:1:-1',
  sequenceIndex: 1,
  slot: 251245100,
  blockTime: 1710000000,
  signature: 'sigDemo',
  succeeded: true,
  actionType: 'JUPITER_SWAP',
  protocolSlug: 'jupiter-v6',
  isExternalFlow: false,
  inputs: { [SOL_MINT]: '10000000000' }, // 10 SOL
  outputs: { [BONK_MINT]: '5200000000000' }, // 52M BONK (5 decimals)
  feeLamports: '10000',
  decimalsByMint: { [SOL_MINT]: 9, [BONK_MINT]: 5 },
};

describe('Priority 1–5 Regressions: Stale Previews, Instruction Holdings, Multi-Guest Isolation & Capabilities', () => {
  it('P1: Preview binds requestKey, computes plain-language basisEquationLabel, and scopes fingerprints per owner', () => {
    const p25 = previewForkDecision({
      event: SAMPLE_EVENT,
      balancesBeforeEvent: { [SOL_MINT]: '20000000000' },
      percentageValue: '25',
      percentageBasis: 'ORIGINAL_TRADE',
      requestKey: 'req-orig-25',
    });
    expect(p25.valid).toBe(true);
    expect(p25.requestKey).toBe('req-orig-25');
    expect(p25.basisEquationLabel).toBe('25% of the original 10 SOL trade = 2.5 SOL');

    const pHold25 = previewForkDecision({
      event: SAMPLE_EVENT,
      balancesBeforeEvent: { [SOL_MINT]: '20000000000' },
      percentageValue: '25',
      percentageBasis: 'TOTAL_HOLDINGS',
      holdingsVerified: true,
      requestKey: 'req-hold-25',
    });
    expect(pHold25.valid).toBe(true);
    expect(pHold25.basisEquationLabel).toBe('25% of the 20 SOL you held then = 5 SOL');

    // Two different guests making the exact same choice in the demo get distinct operation keys
    const guestAFp = computeDecisionFingerprint({
      ownerScope: 'guest-session-A',
      walletAddress: USER_WALLET,
      network: 'mainnet-beta',
      eventIdentity: 'sigDemo:1:-1',
      normalizedAmountBase: '2000000000',
      continuationPolicy: 'MANUAL_TIMELINE',
    });
    const guestBFp = computeDecisionFingerprint({
      ownerScope: 'guest-session-B',
      walletAddress: USER_WALLET,
      network: 'mainnet-beta',
      eventIdentity: 'sigDemo:1:-1',
      normalizedAmountBase: '2000000000',
      continuationPolicy: 'MANUAL_TIMELINE',
    });
    expect(guestAFp).not.toBe(guestBFp);
  });

  it('P2: Sums multiple token accounts for one mint, handles 5-decimal tokens & sponsored fees, and rejects unverified holdings', () => {
    const tx: RawSolanaTransaction = {
      signature: 'MultiAcctSponsoredSig11111111111111111111111',
      slot: 265000100,
      txIndex: 0,
      blockTime: 1710020000,
      succeeded: true,
      err: null,
      feeLamports: '15000',
      computeUnitsConsumed: 30000,
      version: 0,
      sourceProvider: 'helius',
      accountKeys: [
        { pubkey: SPONSOR_WALLET, signer: true, writable: true }, // Sponsor pays fee!
        { pubkey: USER_WALLET, signer: true, writable: true },
        { pubkey: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', signer: false, writable: false },
      ],
      preBalances: ['5000000000', '2000000000', '0'],
      postBalances: ['4999985000', '2000000000', '0'],
      preTokenBalances: [
        {
          accountIndex: 1,
          mint: BONK_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '100000000', decimals: 5, uiAmountString: '1000' },
        },
        {
          accountIndex: 2,
          mint: BONK_MINT,
          owner: USER_WALLET,
          uiTokenAmount: { amount: '250000000', decimals: 5, uiAmountString: '2500' },
        },
      ],
      postTokenBalances: [],
      instructions: [{ programIdIndex: 2, accounts: [1], data: '' }],
      innerInstructions: [],
      logMessages: [],
    };

    const resolved = resolveBalancesBeforeInstruction({
      walletAddress: USER_WALLET,
      tx,
    });

    // Two BONK accounts (100M + 250M base units) summed cleanly
    expect(resolved.holdingsVerifiedByMint[BONK_MINT]).toBe(true);
    expect(resolved.balances[BONK_MINT]).toBe('350000000');
    expect(resolved.balances[SOL_MINT]).toBe('2000000000');
    // USDC not present -> unverified (never silently defaulted to 0 or trade amount)
    expect(resolved.holdingsVerifiedByMint[USDC_MINT]).toBeUndefined();

    // Alternate branch balances override cleanly
    const altBranch = resolveBalancesBeforeInstruction({
      walletAddress: USER_WALLET,
      tx,
      parentBranchBalancesBefore: { [BONK_MINT]: '99900000' },
    });
    expect(altBranch.holdingsVerifiedByMint[BONK_MINT]).toBe(true);
    expect(altBranch.balances[BONK_MINT]).toBe('99900000');

    // Preview rejects "% of holdings" when historical holdings are unverified
    const blockedPreview = previewForkDecision({
      event: SAMPLE_EVENT,
      balancesBeforeEvent: {},
      percentageValue: '25',
      percentageBasis: 'TOTAL_HOLDINGS',
      holdingsVerified: false,
      holdingsMissingReason: 'Historical SOL balance before this instruction is unavailable.',
    });
    expect(blockedPreview.valid).toBe(false);
    expect(blockedPreview.holdingsVerified).toBe(false);
    expect(blockedPreview.errorMessage).toContain('unavailable');
  });

  it('P5: Computes event-specific Wait and Different Asset capabilities honestly', () => {
    const unavailable = previewForkDecision({
      event: SAMPLE_EVENT,
      balancesBeforeEvent: { [SOL_MINT]: '15000000000' },
      amountInput: '2',
      hasInterveningEvents: false,
      hasVerifiedDelayedQuote: false,
      hasVerifiedAlternativeRoute: false,
    });
    expect(unavailable.capabilities.canWaitBeforeActing).toBe(false);
    expect(unavailable.capabilities.waitUnavailableReason).toContain('No later intervening trades');
    expect(unavailable.capabilities.canChooseDifferentAsset).toBe(false);
    expect(unavailable.capabilities.assetUnavailableReason).toContain('unavailable');

    const available = previewForkDecision({
      event: SAMPLE_EVENT,
      balancesBeforeEvent: { [SOL_MINT]: '15000000000' },
      amountInput: '2',
      hasInterveningEvents: true,
      hasVerifiedDelayedQuote: true,
      hasVerifiedAlternativeRoute: true,
    });
    expect(available.capabilities.canWaitBeforeActing).toBe(true);
    expect(available.capabilities.canChooseDifferentAsset).toBe(true);
  });
});
