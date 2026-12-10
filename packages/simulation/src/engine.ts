import { Decimal } from 'decimal.js';
import { computeStateHash } from '@forkmorrow/ledger';
import { quoteConstantProductSwap } from './amm.js';
import type {
  DecisionPreviewInput,
  DecisionPreviewResult,
  EvidenceLevel,
  ForkModification,
  PausedConflictInfo,
  SimulatedTimelineEvent,
  SimulationInput,
  SimulationOutput,
  SimulationWarningItem,
  TimelineActionEvent,
  TimelineDependencyEdge,
} from './types.js';

export function parseDecimalToBaseUnits(
  amountStr: string,
  decimals: number
): { ok: true; baseUnits: bigint } | { ok: false; error: string } {
  const trimmed = amountStr.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a token amount.' };
  }
  if (trimmed.startsWith('-')) {
    return { ok: false, error: 'Token amount cannot be negative.' };
  }
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return { ok: false, error: 'Enter a valid non-negative decimal number.' };
  }
  const parts = trimmed.split('.');
  const frac = parts[1] ?? '';
  if (frac.length > decimals) {
    return {
      ok: false,
      error: `Entered ${frac.length} decimal places, but this token only supports ${decimals} decimal places.`,
    };
  }
  const scale = new Decimal(10).pow(decimals);
  const raw = new Decimal(trimmed).mul(scale).toFixed(0);
  return { ok: true, baseUnits: BigInt(raw) };
}

export function formatBaseUnitsExact(baseUnits: bigint, decimals: number): string {
  const scale = new Decimal(10).pow(decimals);
  const str = new Decimal(baseUnits.toString()).div(scale).toFixed(decimals);
  return str.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}

const SOL_MINT = 'So11111111111111111111111111111111111111112';

export const VERIFIED_MAINNET_DECIMALS: Record<string, number> = {
  [SOL_MINT]: 9,
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 6, // USDC
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 6, // USDT
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 5, // BONK
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 6, // JUP
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: 6, // WIF
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: 6, // PYTH
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': 6, // RAY
};

const KNOWN_SYMBOLS: Record<string, string> = {
  [SOL_MINT]: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'BONK',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'JUP',
};

function formatHumanMintQty(base: bigint, mint: string, decimalsByMint: Record<string, number>): string {
  const sym = KNOWN_SYMBOLS[mint] ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
  const dec = decimalsByMint[mint] ?? (mint === SOL_MINT ? 9 : 6);
  const val = new Decimal(base.toString()).div(new Decimal(10).pow(dec)).toNumber();
  const qty =
    val >= 1_000_000
      ? `${Number((val / 1_000_000).toFixed(2))}M`
      : val >= 1_000
        ? val.toLocaleString('en-US', { maximumFractionDigits: 2 })
        : val.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return `${qty} ${sym}`;
}

function cloneBalances(b: Record<string, string>): Record<string, string> {
  return { ...b };
}

function addBalance(balances: Record<string, string>, mint: string, delta: bigint): void {
  const cur = BigInt(balances[mint] ?? '0');
  const next = cur + delta;
  if (next < 0n) {
    throw new Error(`Negative balance rejected for ${mint}: ${cur} + ${delta} = ${next}`);
  }
  if (next === 0n) {
    delete balances[mint];
  } else {
    balances[mint] = next.toString();
  }
}

function hasSufficientBalances(
  balances: Record<string, string>,
  requiredInputs: Record<string, string>,
  feeLamports: string
): { ok: boolean; missingMint?: string; have?: bigint; need?: bigint } {
  const fee = BigInt(feeLamports);
  for (const [mint, amtStr] of Object.entries(requiredInputs)) {
    const need = BigInt(amtStr) + (mint === SOL_MINT ? fee : 0n);
    const have = BigInt(balances[mint] ?? '0');
    if (have < need) {
      return { ok: false, missingMint: mint, have, need };
    }
  }
  if (fee > 0n && !(SOL_MINT in requiredInputs)) {
    const haveSol = BigInt(balances[SOL_MINT] ?? '0');
    if (haveSol < fee) {
      return { ok: false, missingMint: SOL_MINT, have: haveSol, need: fee };
    }
  }
  return { ok: true };
}

function computeValuationUsd(
  outputs: Record<string, string>,
  inputs: Record<string, string>,
  decimalsByMint: Record<string, number>,
  pricesUsdByMint?: Record<string, string>
): string | null {
  if (!pricesUsdByMint) return null;
  const target = Object.keys(outputs).length > 0 ? outputs : inputs;
  let total = new Decimal(0);
  let anyValued = false;

  for (const [mint, amt] of Object.entries(target)) {
    const price = pricesUsdByMint[mint];
    if (!price) continue;
    const dec = decimalsByMint[mint] ?? 9;
    const qty = new Decimal(amt).div(new Decimal(10).pow(dec));
    total = total.plus(qty.mul(new Decimal(price)));
    anyValued = true;
  }

  return anyValued ? total.toFixed(6) : null;
}

function computePortfolioUsd(
  balances: Record<string, string>,
  latestDecimals: Record<string, number>,
  latestPrices: Record<string, string>
): { netUsd: string | null; unvaluedMints: string[] } {
  let total = new Decimal(0);
  const unvaluedMints: string[] = [];
  let hasAnyBalance = false;

  for (const [mint, amtStr] of Object.entries(balances)) {
    const amt = BigInt(amtStr);
    if (amt <= 0n) continue;
    hasAnyBalance = true;
    const price = latestPrices[mint];
    if (!price) {
      unvaluedMints.push(mint);
      continue;
    }
    const dec = latestDecimals[mint] ?? 9;
    const qty = new Decimal(amt.toString()).div(new Decimal(10).pow(dec));
    total = total.plus(qty.mul(new Decimal(price)));
  }

  if (!hasAnyBalance) return { netUsd: '0.000000', unvaluedMints };
  if (unvaluedMints.length === Object.keys(balances).length) {
    return { netUsd: null, unvaluedMints };
  }
  return { netUsd: total.toFixed(6), unvaluedMints };
}

/**
 * Deterministic Counterfactual Execution & Timeline Propagation Engine.
 * - Never mutates `baselineEvents`
 * - Evidence level is assigned strictly from what actually ran
 * - Tracks first changed event & first affected downstream event
 */
export function runCounterfactualSimulation(input: SimulationInput): SimulationOutput {
  const engineVersion = input.engineVersion ?? '1.1.0';
  const protocolModelVersion = input.protocolModelVersion ?? '1.0.0';

  const evidenceLevel: EvidenceLevel = input.isIllustrative
    ? 'ILLUSTRATIVE_DEMO'
    : input.verifiedHistoricalExecution
      ? 'HISTORICALLY_EXECUTED_SIMULATION'
      : 'MARKET_BASED_SIMULATION';

  const sortedBase = [...input.baselineEvents].sort(
    (a, b) => a.sequenceIndex - b.sequenceIndex || a.slot - b.slot
  );

  // Support "Wait before acting" by reordering delayed events after intervening events up to delayToBlockTime/delayToSlot
  const modMap = new Map<string, ForkModification>();
  for (const m of input.modifications) {
    modMap.set(m.targetEventId, m);
  }

  let orderedBaseline = [...sortedBase];
  for (const m of input.modifications) {
    if (m.delayToBlockTime !== undefined || m.delayToSlot !== undefined) {
      const idx = orderedBaseline.findIndex((e) => e.id === m.targetEventId);
      if (idx >= 0) {
        const [moved] = orderedBaseline.splice(idx, 1);
        if (moved) {
          const targetSlot = m.delayToSlot ?? moved.slot;
          const targetTime = m.delayToBlockTime ?? moved.blockTime ?? 0;
          let insertAt = orderedBaseline.length;
          for (let i = 0; i < orderedBaseline.length; i++) {
            const cur = orderedBaseline[i]!;
            const afterTime =
              m.delayToBlockTime !== undefined
                ? (cur.blockTime ?? 0) > targetTime
                : cur.slot > targetSlot;
            if (afterTime) {
              insertAt = i;
              break;
            }
          }
          orderedBaseline.splice(insertAt, 0, {
            ...moved,
            slot: targetSlot,
            blockTime: m.delayToBlockTime ?? moved.blockTime,
          });
        }
      }
    }
  }

  const startBalances = cloneBalances(input.initialBalances ?? {});
  const startingStateHash = computeStateHash(startBalances);

  // Track baseline balances & fees for comparison
  const baselineBalances = cloneBalances(startBalances);
  const latestDecimals: Record<string, number> = { [SOL_MINT]: 9 };
  const latestPrices: Record<string, string> = {};
  const externalInflowsBase: Record<string, string> = {};
  const externalOutflowsBase: Record<string, string> = {};
  let baselineFeesLamports = 0n;

  for (const ev of sortedBase) {
    Object.assign(latestDecimals, ev.decimalsByMint);
    if (ev.pricesUsdByMint) Object.assign(latestPrices, ev.pricesUsdByMint);
    const isWalletFeePayer = ev.feePayer === undefined || ev.feePayer === input.walletAddress;
    const fee = isWalletFeePayer ? BigInt(ev.feeLamports) : 0n;
    baselineFeesLamports += fee;
    if (ev.succeeded !== false) {
      for (const [m, a] of Object.entries(ev.inputs)) {
        addBalance(baselineBalances, m, -BigInt(a));
        if (ev.isExternalFlow) {
          externalOutflowsBase[m] = (BigInt(externalOutflowsBase[m] ?? '0') + BigInt(a)).toString();
        }
      }
      for (const [m, a] of Object.entries(ev.outputs)) {
        addBalance(baselineBalances, m, BigInt(a));
        if (ev.isExternalFlow) {
          externalInflowsBase[m] = (BigInt(externalInflowsBase[m] ?? '0') + BigInt(a)).toString();
        }
      }
    }
    if (fee > 0n) {
      addBalance(baselineBalances, SOL_MINT, -fee);
    }
  }

  const altBalances = cloneBalances(startBalances);
  let altFeesLamports = 0n;
  const lastProducerByMint = new Map<string, string>();
  const simEvents: SimulatedTimelineEvent[] = [];
  const dependencies: TimelineDependencyEdge[] = [];
  const warnings: SimulationWarningItem[] = [];

  if (input.requireVerifiedStartingState && !input.startingStateVerified) {
    warnings.push({
      severity: 'WARNING',
      code: 'INCOMPLETE_STARTING_STATE',
      message:
        'Earlier transactions exist before this window; counterfactual results are scoped to the known starting balances.',
    });
  }

  let firstForkEncountered = false;
  let firstChangedEventId: string | null = null;
  let firstAffectedDownstreamEventId: string | null = null;
  let firstAffectedReason: string | null = null;
  let pausedConflict: PausedConflictInfo | null = null;
  let stoppedEarlySequenceIndex: number | null = null;
  let executionModelUsed = 'PROPORTIONAL_MODEL';
  let skippedCount = 0;
  let failedDependencyCount = 0;

  for (const ev of orderedBaseline) {
    const mod = modMap.get(ev.id);
    if (mod) {
      firstForkEncountered = true;
      if (!firstChangedEventId) firstChangedEventId = ev.id;
    }

    // Preserve failed onchain transactions: deduct fee once if fee payer, never apply token movements, never allow fork
    if (ev.succeeded === false) {
      const isWalletFeePayer = ev.feePayer === undefined || ev.feePayer === input.walletAddress;
      const fee = isWalletFeePayer ? BigInt(ev.feeLamports) : 0n;
      if (fee > 0n && BigInt(altBalances[SOL_MINT] ?? '0') >= fee) {
        addBalance(altBalances, SOL_MINT, -fee);
        altFeesLamports += fee;
      }
      simEvents.push({
        id: ev.id,
        eventIdentity: ev.eventIdentity,
        sequenceIndex: ev.sequenceIndex,
        slot: ev.slot,
        blockTime: ev.blockTime,
        originalSignature: ev.signature,
        actionType: ev.actionType,
        status: 'FAILED_ONCHAIN',
        evidenceLevel: input.isIllustrative ? 'ILLUSTRATIVE_DEMO' : 'VERIFIED_HISTORICAL_STATE',
        inputs: {},
        outputs: {},
        feeLamports: fee.toString(),
        valuationUsd: null,
        isModified: false,
        notes: ev.notes ?? 'Failed onchain transaction (fee deducted once to fee payer, no token movement).',
      });
      continue;
    }

    for (const inputMint of Object.keys(ev.inputs)) {
      const producerId = lastProducerByMint.get(inputMint);
      if (producerId) {
        dependencies.push({
          sourceEventId: producerId,
          targetEventId: ev.id,
          dependencyType: 'BALANCE_REQUIRED',
          mintAddress: inputMint,
          isSatisfied: true,
          resolution: 'PROCEED',
        });
      }
    }

    if (
      firstForkEncountered &&
      !mod &&
      !ev.isExternalFlow &&
      input.continuationPolicy === 'HOLD_AFTER_FORK'
    ) {
      skippedCount++;
      if (!firstAffectedDownstreamEventId) {
        firstAffectedDownstreamEventId = ev.id;
        firstAffectedReason = 'Paused under Hold After Fork policy—assets are held without executing later discretionary trades.';
      }
      simEvents.push({
        id: ev.id,
        eventIdentity: ev.eventIdentity,
        sequenceIndex: ev.sequenceIndex,
        slot: ev.slot,
        blockTime: ev.blockTime,
        originalSignature: ev.signature,
        actionType: ev.actionType,
        status: 'HELD',
        evidenceLevel,
        inputs: {},
        outputs: {},
        feeLamports: '0',
        valuationUsd: null,
        isModified: true,
        notes: 'Held position after fork under HOLD_AFTER_FORK policy.',
      });
      continue;
    }

    if (mod) {
      if (mod.stopAfterEvent) {
        stoppedEarlySequenceIndex = ev.sequenceIndex;
        break;
      }

      if (
        mod.modificationType === 'SKIP' ||
        mod.modificationType === 'REPLACE_HOLD' ||
        mod.customInputAmountBase === '0' ||
        mod.scaleRatio === 0
      ) {
        skippedCount++;
        simEvents.push({
          id: ev.id,
          eventIdentity: ev.eventIdentity,
          sequenceIndex: ev.sequenceIndex,
          slot: ev.slot,
          blockTime: ev.blockTime,
          originalSignature: ev.signature,
          actionType: ev.actionType,
          status: 'SKIPPED',
          evidenceLevel,
          inputs: {},
          outputs: {},
          feeLamports: '0',
          valuationUsd: null,
          isModified: true,
          notes: mod.note ?? `User skipped ${ev.actionType} at slot ${ev.slot}.`,
        });
        continue;
      }

      if (
        mod.modificationType === 'SCALE_INPUT' &&
        (mod.scaleRatio !== undefined || mod.customInputAmountBase !== undefined)
      ) {
        const scaledInputs: Record<string, string> = {};
        const scaledOutputs: Record<string, string> = {};
        const inputEntries = Object.entries(ev.inputs);

        let ratioDecimal = new Decimal(mod.scaleRatio ?? 1);
        let isUnchanged = false;

        if (mod.customInputAmountBase !== undefined && inputEntries.length > 0) {
          const customBase = BigInt(mod.customInputAmountBase);
          const [primaryMint, primaryOrigStr] = inputEntries[0]!;
          const primaryOrig = BigInt(primaryOrigStr);
          if (customBase === primaryOrig && inputEntries.length === 1) {
            isUnchanged = true;
          }
          ratioDecimal =
            primaryOrig > 0n
              ? new Decimal(customBase.toString()).div(new Decimal(primaryOrig.toString()))
              : new Decimal(0);
          scaledInputs[primaryMint] = customBase.toString();
          for (let i = 1; i < inputEntries.length; i++) {
            const [m, a] = inputEntries[i]!;
            scaledInputs[m] = new Decimal(a).mul(ratioDecimal).floor().toFixed(0);
          }
        } else {
          if (mod.scaleRatio === 1) isUnchanged = true;
          for (const [m, a] of inputEntries) {
            scaledInputs[m] = new Decimal(a).mul(ratioDecimal).floor().toFixed(0);
          }
        }

        const check = hasSufficientBalances(altBalances, scaledInputs, ev.feeLamports);
        if (!check.ok) {
          failedDependencyCount++;
          const haveHuman = check.missingMint
            ? formatHumanMintQty(check.have ?? 0n, check.missingMint, ev.decimalsByMint)
            : '0';
          const needHuman = check.missingMint
            ? formatHumanMintQty(check.need ?? 0n, check.missingMint, ev.decimalsByMint)
            : '0';
          const errMsg = `Insufficient ${check.missingMint ?? 'balance'} (have ${haveHuman}, need ${needHuman} including fees).`;
          warnings.push({
            severity: 'ERROR',
            code: 'INSUFFICIENT_BALANCE_FOR_SCALED_FORK',
            message: errMsg,
            affectedEventId: ev.id,
          });
          simEvents.push({
            id: ev.id,
            eventIdentity: ev.eventIdentity,
            sequenceIndex: ev.sequenceIndex,
            slot: ev.slot,
            blockTime: ev.blockTime,
            originalSignature: ev.signature,
            actionType: ev.actionType,
            status: 'FAILED_DEPENDENCY',
            evidenceLevel,
            inputs: {},
            outputs: {},
            feeLamports: '0',
            valuationUsd: null,
            isModified: true,
            notes: errMsg,
          });
          continue;
        }

        if (isUnchanged) {
          for (const [m, a] of Object.entries(ev.outputs)) {
            scaledOutputs[m] = a;
          }
          executionModelUsed = 'UNCHANGED_REPLAY';
        } else if (
          ev.poolContext &&
          Object.keys(scaledInputs).length === 1 &&
          Object.keys(ev.outputs).length === 1
        ) {
          const inAmt = BigInt(Object.values(scaledInputs)[0] ?? '0');
          const outMint = Object.keys(ev.outputs)[0]!;
          const quote = quoteConstantProductSwap({
            amountInBase: inAmt,
            reserveInBase: BigInt(ev.poolContext.reserveInBase),
            reserveOutBase: BigInt(ev.poolContext.reserveOutBase),
            feeBps: ev.poolContext.feeBps,
          });
          scaledOutputs[outMint] = quote.amountOutBase;
          executionModelUsed = 'CONSTANT_PRODUCT_AMM';
        } else {
          for (const [m, a] of Object.entries(ev.outputs)) {
            scaledOutputs[m] = new Decimal(a).mul(ratioDecimal).floor().toFixed(0);
          }
          executionModelUsed = 'PROPORTIONAL_MODEL';
          if (ratioDecimal.gt(1)) {
            warnings.push({
              severity: 'WARNING',
              code: 'LARGE_ORDER_LINEAR_ESTIMATE',
              message:
                'Order exceeds original trade size; output is estimated proportionally because historical pool reserve depth is unavailable.',
              affectedEventId: ev.id,
            });
          }
        }

        for (const [m, a] of Object.entries(scaledInputs)) addBalance(altBalances, m, -BigInt(a));
        if (BigInt(ev.feeLamports) > 0n) {
          addBalance(altBalances, SOL_MINT, -BigInt(ev.feeLamports));
          altFeesLamports += BigInt(ev.feeLamports);
        }
        for (const [m, a] of Object.entries(scaledOutputs)) {
          addBalance(altBalances, m, BigInt(a));
          lastProducerByMint.set(m, ev.id);
        }

        simEvents.push({
          id: ev.id,
          eventIdentity: ev.eventIdentity,
          sequenceIndex: ev.sequenceIndex,
          slot: ev.slot,
          blockTime: ev.blockTime,
          originalSignature: ev.signature,
          actionType: ev.actionType,
          status: isUnchanged ? 'EXECUTED' : 'SCALED',
          evidenceLevel,
          inputs: scaledInputs,
          outputs: scaledOutputs,
          feeLamports: ev.feeLamports,
          valuationUsd: computeValuationUsd(scaledOutputs, scaledInputs, ev.decimalsByMint, ev.pricesUsdByMint),
          isModified: !isUnchanged,
          notes:
            mod.note ??
            (isUnchanged
              ? `Replayed ${ev.actionType} unchanged (100%).`
              : `Scaled action to ${ratioDecimal.mul(100).toFixed(0)}% of original size.`),
        });
        continue;
      }

      if (mod.modificationType === 'REPLACE_SWAP' && mod.replacementOutMint && mod.replacementOutAmountBase) {
        const tokenFirstSeen = input.tokenExistence?.[mod.replacementOutMint];
        if (tokenFirstSeen && ev.blockTime && ev.blockTime < tokenFirstSeen) {
          failedDependencyCount++;
          warnings.push({
            severity: 'ERROR',
            code: 'TOKEN_DID_NOT_EXIST_AT_FORK_TIME',
            message: `Token ${mod.replacementOutMint} did not exist at ${new Date(ev.blockTime * 1000).toISOString()}.`,
            affectedEventId: ev.id,
          });
          simEvents.push({
            id: ev.id,
            eventIdentity: ev.eventIdentity,
            sequenceIndex: ev.sequenceIndex,
            slot: ev.slot,
            blockTime: ev.blockTime,
            originalSignature: ev.signature,
            actionType: ev.actionType,
            status: 'FAILED_DEPENDENCY',
            evidenceLevel,
            inputs: {},
            outputs: {},
            feeLamports: '0',
            valuationUsd: null,
            isModified: true,
            notes: `Rejected: replacement token did not exist at historical decision time.`,
          });
          continue;
        }

        const check = hasSufficientBalances(altBalances, ev.inputs, ev.feeLamports);
        if (!check.ok) {
          failedDependencyCount++;
          simEvents.push({
            id: ev.id,
            eventIdentity: ev.eventIdentity,
            sequenceIndex: ev.sequenceIndex,
            slot: ev.slot,
            blockTime: ev.blockTime,
            originalSignature: ev.signature,
            actionType: ev.actionType,
            status: 'FAILED_DEPENDENCY',
            evidenceLevel,
            inputs: {},
            outputs: {},
            feeLamports: '0',
            valuationUsd: null,
            isModified: true,
            notes: `Failed: insufficient ${check.missingMint}`,
          });
          continue;
        }

        for (const [m, a] of Object.entries(ev.inputs)) addBalance(altBalances, m, -BigInt(a));
        if (BigInt(ev.feeLamports) > 0n) {
          addBalance(altBalances, SOL_MINT, -BigInt(ev.feeLamports));
          altFeesLamports += BigInt(ev.feeLamports);
        }
        const repOutputs = { [mod.replacementOutMint]: mod.replacementOutAmountBase };
        addBalance(altBalances, mod.replacementOutMint, BigInt(mod.replacementOutAmountBase));
        lastProducerByMint.set(mod.replacementOutMint, ev.id);

        if (mod.replacementOutDecimals !== undefined) {
          latestDecimals[mod.replacementOutMint] = mod.replacementOutDecimals;
        }
        if (mod.replacementPriceUsd) {
          latestPrices[mod.replacementOutMint] = mod.replacementPriceUsd;
        }

        simEvents.push({
          id: ev.id,
          eventIdentity: ev.eventIdentity,
          sequenceIndex: ev.sequenceIndex,
          slot: ev.slot,
          blockTime: ev.blockTime,
          originalSignature: ev.signature,
          actionType: 'COUNTERFACTUAL_SWAP',
          status: 'MODIFIED',
          evidenceLevel,
          inputs: ev.inputs,
          outputs: repOutputs,
          feeLamports: ev.feeLamports,
          valuationUsd: computeValuationUsd(
            repOutputs,
            ev.inputs,
            { ...ev.decimalsByMint, [mod.replacementOutMint]: mod.replacementOutDecimals ?? 6 },
            mod.replacementPriceUsd
              ? { ...ev.pricesUsdByMint, [mod.replacementOutMint]: mod.replacementPriceUsd }
              : ev.pricesUsdByMint
          ),
          isModified: true,
          notes: mod.note ?? `Replaced swap output with ${mod.replacementOutMint}.`,
        });
        continue;
      }

      if (mod.modificationType === 'REPLACE_SWAP') {
        failedDependencyCount++;
        const msg = 'Historical liquidity and route evidence for this alternative asset are unavailable.';
        warnings.push({
          severity: 'WARNING',
          code: 'UNSUPPORTED_HISTORICAL_ROUTE',
          message: msg,
          affectedEventId: ev.id,
        });
        simEvents.push({
          id: ev.id,
          eventIdentity: ev.eventIdentity,
          sequenceIndex: ev.sequenceIndex,
          slot: ev.slot,
          blockTime: ev.blockTime,
          originalSignature: ev.signature,
          actionType: ev.actionType,
          status: 'FAILED_DEPENDENCY',
          evidenceLevel,
          inputs: {},
          outputs: {},
          feeLamports: '0',
          valuationUsd: null,
          isModified: true,
          notes: msg,
        });
        continue;
      }
    }

    const isPureInflow = ev.isExternalFlow && Object.keys(ev.inputs).length === 0;
    const check = isPureInflow
      ? { ok: true }
      : hasSufficientBalances(altBalances, ev.inputs, ev.feeLamports);

    if (!check.ok) {
      if (input.continuationPolicy === 'PROPORTIONAL_REPLAY' && check.missingMint) {
        const available = BigInt(altBalances[check.missingMint] ?? '0');
        const required = BigInt(ev.inputs[check.missingMint] ?? '0');
        if (available > 0n && required > 0n) {
          const ratio = new Decimal(available.toString()).div(new Decimal(required.toString()));
          const scaledInputs: Record<string, string> = {};
          const scaledOutputs: Record<string, string> = {};
          for (const [m, a] of Object.entries(ev.inputs)) {
            scaledInputs[m] =
              m === check.missingMint
                ? available.toString()
                : new Decimal(a).mul(ratio).floor().toFixed(0);
          }
          for (const [m, a] of Object.entries(ev.outputs)) {
            scaledOutputs[m] = new Decimal(a).mul(ratio).floor().toFixed(0);
          }

          const recheck = hasSufficientBalances(altBalances, scaledInputs, ev.feeLamports);
          if (recheck.ok) {
            for (const [m, a] of Object.entries(scaledInputs)) addBalance(altBalances, m, -BigInt(a));
            if (BigInt(ev.feeLamports) > 0n) {
              addBalance(altBalances, SOL_MINT, -BigInt(ev.feeLamports));
              altFeesLamports += BigInt(ev.feeLamports);
            }
            for (const [m, a] of Object.entries(scaledOutputs)) {
              addBalance(altBalances, m, BigInt(a));
              lastProducerByMint.set(m, ev.id);
            }

            for (const d of dependencies) {
              if (d.targetEventId === ev.id && d.mintAddress === check.missingMint) {
                d.isSatisfied = true;
                d.resolution = `PROPORTIONAL_SCALE_${ratio.mul(100).toFixed(1)}_PCT`;
              }
            }

            const haveHuman = formatHumanMintQty(available, check.missingMint, ev.decimalsByMint);
            const needHuman = formatHumanMintQty(required, check.missingMint, ev.decimalsByMint);
            const reasonMsg = `Your branch held ${haveHuman}. The trade needed ${needHuman}, so it was scaled to ${ratio.mul(100).toFixed(1)}%.`;
            if (!firstAffectedDownstreamEventId) {
              firstAffectedDownstreamEventId = ev.id;
              firstAffectedReason = reasonMsg;
            }

            warnings.push({
              severity: 'WARNING',
              code: 'EVENT_PROPORTIONALLY_SCALED',
              message: reasonMsg,
              affectedEventId: ev.id,
            });

            simEvents.push({
              id: ev.id,
              eventIdentity: ev.eventIdentity,
              sequenceIndex: ev.sequenceIndex,
              slot: ev.slot,
              blockTime: ev.blockTime,
              originalSignature: ev.signature,
              actionType: ev.actionType,
              status: 'SCALED',
              evidenceLevel,
              inputs: scaledInputs,
              outputs: scaledOutputs,
              feeLamports: ev.feeLamports,
              valuationUsd: computeValuationUsd(scaledOutputs, scaledInputs, ev.decimalsByMint, ev.pricesUsdByMint),
              isModified: true,
              notes: `Proportionally scaled (${ratio.mul(100).toFixed(1)}%) under PROPORTIONAL_REPLAY.`,
            });
            continue;
          }
        }
      }

      if (input.continuationPolicy === 'MANUAL_TIMELINE') {
        const missingMint = check.missingMint ?? SOL_MINT;
        const availableBase = BigInt(altBalances[missingMint] ?? '0');
        const feeBig = BigInt(ev.feeLamports);
        const solBal = BigInt(altBalances[SOL_MINT] ?? '0');
        const hasFeeSol = solBal >= feeBig;
        const availableAfterFeesBase =
          missingMint === SOL_MINT
            ? availableBase > feeBig
              ? availableBase - feeBig
              : 0n
            : availableBase;
        const requiredBase = BigInt(ev.inputs[missingMint] ?? check.need?.toString() ?? '0');
        const haveHuman = formatHumanMintQty(availableBase, missingMint, ev.decimalsByMint);
        const needHuman = formatHumanMintQty(requiredBase, missingMint, ev.decimalsByMint);
        const explanation = `This trade needed ${needHuman}. Your timeline holds ${haveHuman} because of your earlier decision.`;

        if (!firstAffectedDownstreamEventId) {
          firstAffectedDownstreamEventId = ev.id;
          firstAffectedReason = explanation;
        }

        for (const d of dependencies) {
          if (d.targetEventId === ev.id && d.mintAddress === missingMint) {
            d.isSatisfied = false;
            d.resolution = 'PAUSED_FOR_USER_DECISION';
          }
        }

        const canSellAvailable = availableAfterFeesBase > 0n && hasFeeSol;
        pausedConflict = {
          eventId: ev.id,
          eventIdentity: ev.eventIdentity,
          sequenceIndex: ev.sequenceIndex,
          slot: ev.slot,
          actionType: ev.actionType,
          missingMint,
          decimals: ev.decimalsByMint[missingMint] ?? (missingMint === SOL_MINT ? 9 : 6),
          requiredBase: requiredBase.toString(),
          availableBase: availableBase.toString(),
          availableAfterFeesBase: availableAfterFeesBase.toString(),
          causingEventId: firstChangedEventId,
          explanation,
          availableActions: [
            {
              action: 'SELL_AVAILABLE',
              label: `Sell the available ${formatHumanMintQty(availableAfterFeesBase, missingMint, ev.decimalsByMint)}`,
              enabled: canSellAvailable,
              disabledReason: !hasFeeSol
                ? 'Insufficient SOL to cover network fee.'
                : availableAfterFeesBase <= 0n
                  ? 'No available balance left after fees.'
                  : undefined,
              suggestedAmountBase: availableAfterFeesBase.toString(),
            },
            {
              action: 'CUSTOM_AMOUNT',
              label: 'Enter another amount',
              enabled: canSellAvailable,
              disabledReason: !hasFeeSol ? 'Insufficient SOL to cover network fee.' : undefined,
            },
            {
              action: 'SKIP_EVENT',
              label: 'Skip this trade',
              enabled: true,
            },
            {
              action: 'STOP_AND_COMPARE',
              label: 'Stop here and compare',
              enabled: true,
            },
          ],
        };

        failedDependencyCount++;
        warnings.push({
          severity: 'WARNING',
          code: 'MANUAL_DECISION_REQUIRED',
          message: explanation,
          affectedEventId: ev.id,
        });

        simEvents.push({
          id: ev.id,
          eventIdentity: ev.eventIdentity,
          sequenceIndex: ev.sequenceIndex,
          slot: ev.slot,
          blockTime: ev.blockTime,
          originalSignature: ev.signature,
          actionType: ev.actionType,
          status: 'FAILED_DEPENDENCY',
          evidenceLevel,
          inputs: {},
          outputs: {},
          feeLamports: '0',
          valuationUsd: null,
          isModified: true,
          notes: explanation,
        });
        break;
      }

      failedDependencyCount++;
      for (const d of dependencies) {
        if (d.targetEventId === ev.id && d.mintAddress === check.missingMint) {
          d.isSatisfied = false;
          d.resolution = 'SKIPPED_BROKEN_DEPENDENCY';
        }
      }
      const haveHuman = check.missingMint
        ? formatHumanMintQty(check.have ?? 0n, check.missingMint, ev.decimalsByMint)
        : '0';
      const needHuman = check.missingMint
        ? formatHumanMintQty(check.need ?? 0n, check.missingMint, ev.decimalsByMint)
        : '0';
      const reasonMsg = `Your branch held ${haveHuman}. The sale needed ${needHuman}.`;
      if (!firstAffectedDownstreamEventId) {
        firstAffectedDownstreamEventId = ev.id;
        firstAffectedReason = reasonMsg;
      }

      warnings.push({
        severity: 'WARNING',
        code: 'BROKEN_DEPENDENCY',
        message: reasonMsg,
        affectedEventId: ev.id,
      });

      simEvents.push({
        id: ev.id,
        eventIdentity: ev.eventIdentity,
        sequenceIndex: ev.sequenceIndex,
        slot: ev.slot,
        blockTime: ev.blockTime,
        originalSignature: ev.signature,
        actionType: ev.actionType,
        status: 'FAILED_DEPENDENCY',
        evidenceLevel,
        inputs: {},
        outputs: {},
        feeLamports: '0',
        valuationUsd: null,
        isModified: true,
        notes: reasonMsg,
      });
      continue;
    }

    for (const [m, a] of Object.entries(ev.inputs)) addBalance(altBalances, m, -BigInt(a));
    for (const [m, a] of Object.entries(ev.outputs)) {
      addBalance(altBalances, m, BigInt(a));
      lastProducerByMint.set(m, ev.id);
    }
    if (BigInt(ev.feeLamports) > 0n) {
      addBalance(altBalances, SOL_MINT, -BigInt(ev.feeLamports));
      altFeesLamports += BigInt(ev.feeLamports);
    }

    simEvents.push({
      id: ev.id,
      eventIdentity: ev.eventIdentity,
      sequenceIndex: ev.sequenceIndex,
      slot: ev.slot,
      blockTime: ev.blockTime,
      originalSignature: ev.signature,
      actionType: ev.actionType,
      status: 'EXECUTED',
      evidenceLevel: input.isIllustrative
        ? 'ILLUSTRATIVE_DEMO'
        : firstForkEncountered
          ? evidenceLevel
          : 'VERIFIED_HISTORICAL_STATE',
      inputs: ev.inputs,
      outputs: ev.outputs,
      feeLamports: ev.feeLamports,
      valuationUsd: computeValuationUsd(ev.outputs, ev.inputs, ev.decimalsByMint, ev.pricesUsdByMint),
      isModified: false,
      notes: ev.notes ?? `Replayed ${ev.actionType}`,
    });
  }

  const resultingStateHash = computeStateHash(altBalances);
  const baseVal = computePortfolioUsd(baselineBalances, latestDecimals, latestPrices);
  const altVal = computePortfolioUsd(altBalances, latestDecimals, latestPrices);
  const netDeltaUsd =
    baseVal.netUsd !== null && altVal.netUsd !== null
      ? new Decimal(altVal.netUsd).minus(new Decimal(baseVal.netUsd)).toFixed(6)
      : null;

  const unvaluedMints = Array.from(new Set([...baseVal.unvaluedMints, ...altVal.unvaluedMints]));

  return {
    evidenceLevel,
    events: simEvents,
    dependencies,
    warnings,
    finalBalances: altBalances,
    manifest: {
      startingStateHash,
      resultingStateHash,
      continuationPolicy: input.continuationPolicy,
      executionMode: evidenceLevel,
      engineVersion,
      protocolModelVersion,
      modifications: input.modifications,
      priceReferences: input.priceReferences ?? [],
      assumptions: [
        'Exogenous market prices: observed historical prices are treated as unaffected by the wallet’s counterfactual size.',
        'External deposits and withdrawals are tracked separately from simulated trading outcomes.',
        input.isIllustrative
          ? 'Illustrative demo scenario using representative Solana swap math.'
          : input.verifiedHistoricalExecution
            ? 'Executed against verified historical account state snapshots.'
            : 'Market-based simulation using verified onchain balance deltas and timestamped CoinGecko historical references.',
      ],
    },
    comparison: {
      baselineBalances,
      alternativeBalances: altBalances,
      externalInflowsBase,
      externalOutflowsBase,
      baselineFeesLamports: baselineFeesLamports.toString(),
      alternativeFeesLamports: altFeesLamports.toString(),
      baselineNetUsd: baseVal.netUsd,
      alternativeNetUsd: altVal.netUsd,
      netDeltaUsd,
      skippedCount,
      failedDependencyCount,
      unvaluedMints,
      firstChangedEventId,
      firstAffectedDownstreamEventId,
      firstAffectedReason,
      stoppedEarly: stoppedEarlySequenceIndex !== null,
      stoppedEarlySequenceIndex,
      executionModel: executionModelUsed,
    },
    pausedConflict,
    stoppedEarlySequenceIndex,
  };
}

export function previewForkDecision(input: DecisionPreviewInput): DecisionPreviewResult {
  const inputEntries = Object.entries(input.event.inputs);
  const outputEntries = Object.entries(input.event.outputs);
  const inputMint = inputEntries[0]?.[0] ?? SOL_MINT;
  const origInBase = BigInt(inputEntries[0]?.[1] ?? '0');
  const resolvedInputDec =
    input.event.decimalsByMint[inputMint] ?? VERIFIED_MAINNET_DECIMALS[inputMint] ?? null;
  const inputDecimals = resolvedInputDec ?? 9;
  const outputMint = outputEntries[0]?.[0] ?? null;
  const origOutBase = BigInt(outputEntries[0]?.[1] ?? '0');
  const resolvedOutputDec = outputMint
    ? (input.event.decimalsByMint[outputMint] ?? VERIFIED_MAINNET_DECIMALS[outputMint] ?? null)
    : 6;
  const outputDecimalsKnown = outputMint === null || resolvedOutputDec !== null;
  const outputDecimals = resolvedOutputDec ?? 6;
  const feeLamports = BigInt(input.event.feeLamports || '0');
  const holdingsVerified =
    input.holdingsVerified !== undefined
      ? input.holdingsVerified
      : inputMint in input.balancesBeforeEvent;
  const holdingsUnavailableReason = !holdingsVerified
    ? input.holdingsMissingReason ??
      `Historical balance for ${KNOWN_SYMBOLS[inputMint] ?? inputMint.slice(0, 6)} before this instruction is unavailable.`
    : undefined;
  const availableMintBase = BigInt(input.balancesBeforeEvent[inputMint] ?? '0');
  const availableSolBase = BigInt(input.balancesBeforeEvent[SOL_MINT] ?? '0');

  const canWaitBeforeActing = Boolean(
    input.hasInterveningEvents && input.hasVerifiedDelayedQuote
  );
  const canChooseDifferentAsset = Boolean(input.hasVerifiedAlternativeRoute);
  const capabilities = {
    canWaitBeforeActing,
    waitUnavailableReason: canWaitBeforeActing
      ? undefined
      : !input.hasInterveningEvents
        ? 'No later intervening trades exist in this window to reorder against.'
        : 'Verified historical pool quotes at the delayed slot are unavailable.',
    canChooseDifferentAsset,
    assetUnavailableReason: canChooseDifferentAsset
      ? undefined
      : 'Historical liquidity and route evidence for alternative output tokens are unavailable for this event.',
  };

  let proposedBase = origInBase;
  let errorMessage: string | undefined;

  if (input.percentageBasis === 'TOTAL_HOLDINGS' && !holdingsVerified) {
    errorMessage = holdingsUnavailableReason;
  }

  if (input.mode === 'SKIP') {
    proposedBase = 0n;
  } else if (input.mode === 'SCALE_50') {
    proposedBase = BigInt(new Decimal(origInBase.toString()).mul('0.5').floor().toFixed(0));
  } else if (input.customInputAmountBase !== undefined) {
    proposedBase = BigInt(input.customInputAmountBase);
  } else if (input.amountInput !== undefined) {
    const parsed = parseDecimalToBaseUnits(input.amountInput, inputDecimals);
    if (!parsed.ok) {
      errorMessage = parsed.error;
    } else {
      proposedBase = parsed.baseUnits;
    }
  } else if (input.percentageValue !== undefined) {
    const pct = new Decimal(input.percentageValue || '0').div(100);
    const basisBase =
      input.percentageBasis === 'TOTAL_HOLDINGS' ? availableMintBase : origInBase;
    proposedBase = BigInt(new Decimal(basisBase.toString()).mul(pct).floor().toFixed(0));
  }

  const retainedBase =
    availableMintBase > proposedBase
      ? availableMintBase - proposedBase
      : !holdingsVerified && origInBase > proposedBase
        ? origInBase - proposedBase
        : 0n;

  const sym = KNOWN_SYMBOLS[inputMint] ?? `${inputMint.slice(0, 4)}…`;
  const origQtyStr = formatBaseUnitsExact(origInBase, inputDecimals);
  const propQtyStr = formatBaseUnitsExact(proposedBase, inputDecimals);
  const heldQtyStr = formatBaseUnitsExact(availableMintBase, inputDecimals);
  const pctDisplay =
    origInBase > 0n && input.percentageBasis !== 'TOTAL_HOLDINGS'
      ? new Decimal(proposedBase.toString()).div(new Decimal(origInBase.toString())).mul(100).toFixed(0)
      : input.percentageValue ?? '0';
  const basisEquationLabel =
    input.percentageBasis === 'TOTAL_HOLDINGS'
      ? `${pctDisplay}% of the ${heldQtyStr} ${sym} you held then = ${propQtyStr} ${sym}`
      : `${pctDisplay}% of the original ${origQtyStr} ${sym} trade = ${propQtyStr} ${sym}`;

  if (errorMessage) {
    return {
      valid: false,
      errorMessage,
      requestKey: input.requestKey,
      inputMint,
      inputDecimals,
      outputMint,
      outputDecimals,
      outputDecimalsKnown,
      originalInputBase: origInBase.toString(),
      proposedInputBase: '0',
      retainedBase: availableMintBase.toString(),
      estimatedOutputBase: '0',
      feeLamports: feeLamports.toString(),
      executionModel: 'PROPORTIONAL_MODEL',
      executionNote: errorMessage,
      basisEquationLabel,
      holdingsVerified,
      holdingsUnavailableReason,
      sufficientFunds: false,
      capabilities,
    };
  }

  if (proposedBase === 0n) {
    return {
      valid: true,
      requestKey: input.requestKey,
      inputMint,
      inputDecimals,
      outputMint,
      outputDecimals,
      outputDecimalsKnown,
      originalInputBase: origInBase.toString(),
      proposedInputBase: '0',
      retainedBase: availableMintBase.toString(),
      estimatedOutputBase: '0',
      feeLamports: '0',
      executionModel: 'SKIPPED',
      executionNote: 'Skipping this trade keeps 100% of your input balance and saves network fees.',
      basisEquationLabel: `0% of the original ${origQtyStr} ${sym} trade = 0 ${sym} (Skip)`,
      holdingsVerified,
      holdingsUnavailableReason,
      sufficientFunds: true,
      capabilities,
    };
  }

  const originalTradeAffordable =
    !holdingsVerified &&
    input.percentageBasis !== 'TOTAL_HOLDINGS' &&
    origInBase > 0n &&
    proposedBase <= origInBase;
  const requiredMintPlusFee = proposedBase + (inputMint === SOL_MINT ? feeLamports : 0n);
  const hasMint = originalTradeAffordable || availableMintBase >= requiredMintPlusFee;
  const hasFee = originalTradeAffordable || availableSolBase >= feeLamports;
  const sufficientFunds = hasMint && hasFee;

  let estimatedOutputBase = origOutBase;
  let executionModel: DecisionPreviewResult['executionModel'] = 'PROPORTIONAL_MODEL';
  let executionNote = 'Proportional modeling based on observed swap ratio.';

  if (proposedBase === origInBase) {
    executionModel = 'UNCHANGED';
    executionNote = 'Replays the original trade unchanged.';
  } else if (input.event.poolContext) {
    const quote = quoteConstantProductSwap({
      amountInBase: proposedBase,
      reserveInBase: BigInt(input.event.poolContext.reserveInBase),
      reserveOutBase: BigInt(input.event.poolContext.reserveOutBase),
      feeBps: input.event.poolContext.feeBps,
    });
    estimatedOutputBase = BigInt(quote.amountOutBase);
    executionModel = 'CONSTANT_PRODUCT_AMM';
    executionNote = `Constant-product AMM model (${input.event.poolContext.feeBps} bps fee) with price impact.`;
  } else if (origInBase > 0n) {
    const ratio = new Decimal(proposedBase.toString()).div(new Decimal(origInBase.toString()));
    estimatedOutputBase = BigInt(new Decimal(origOutBase.toString()).mul(ratio).floor().toFixed(0));
    executionModel = 'PROPORTIONAL_MODEL';
    executionNote =
      proposedBase > origInBase
        ? 'Proportional estimate (order exceeds original size; pool depth unavailable).'
        : 'Proportional modeling based on observed swap ratio.';
  }

  if (!sufficientFunds) {
    errorMessage = !hasMint
      ? `Insufficient ${formatHumanMintQty(availableMintBase, inputMint, input.event.decimalsByMint)} available for this amount${inputMint === SOL_MINT ? ' plus fees' : ''}.`
      : 'Insufficient SOL balance to cover the network fee.';
  }

  return {
    valid: sufficientFunds,
    errorMessage,
    requestKey: input.requestKey,
    inputMint,
    inputDecimals,
    outputMint,
    outputDecimals,
    outputDecimalsKnown,
    originalInputBase: origInBase.toString(),
    proposedInputBase: proposedBase.toString(),
    retainedBase: retainedBase.toString(),
    estimatedOutputBase: estimatedOutputBase.toString(),
    feeLamports: feeLamports.toString(),
    executionModel,
    executionNote,
    basisEquationLabel,
    holdingsVerified,
    holdingsUnavailableReason,
    sufficientFunds,
    capabilities,
  };
}
