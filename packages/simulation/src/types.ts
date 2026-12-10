export type EvidenceLevel =
  | 'VERIFIED_HISTORICAL_STATE'
  | 'HISTORICALLY_EXECUTED_SIMULATION'
  | 'MARKET_BASED_SIMULATION'
  | 'ILLUSTRATIVE_DEMO';

export type ContinuationPolicy =
  | 'STRICT_REPLAY'
  | 'PROPORTIONAL_REPLAY'
  | 'INTENT_BASED_REPLAY'
  | 'HOLD_AFTER_FORK'
  | 'MANUAL_TIMELINE';

export interface TimelineActionEvent {
  id: string;
  eventIdentity?: string;
  sequenceIndex: number;
  slot: number;
  blockTime: number | null; // unix seconds
  signature?: string;
  succeeded?: boolean;
  feePayer?: string;
  actionType: string;
  protocolSlug: string;
  isExternalFlow: boolean;
  inputs: Record<string, string>; // mint -> BigInt base units
  outputs: Record<string, string>; // mint -> BigInt base units
  feeLamports: string;
  decimalsByMint: Record<string, number>;
  pricesUsdByMint?: Record<string, string>;
  poolContext?: {
    reserveInBase: string;
    reserveOutBase: string;
    feeBps: number;
  };
  notes?: string;
}

export interface ForkModification {
  targetEventId: string;
  targetEventIdentity?: string;
  targetSequenceIndex?: number;
  targetSignature?: string;
  modificationType: 'SKIP' | 'SCALE_INPUT' | 'REPLACE_SWAP' | 'REPLACE_HOLD' | 'CUSTOM_EVENT';
  scaleRatio?: number;
  customInputAmountBase?: string;
  percentageBasis?: 'ORIGINAL_TRADE' | 'TOTAL_HOLDINGS';
  percentageValue?: string;
  delayToSlot?: number;
  delayToBlockTime?: number;
  stopAfterEvent?: boolean;
  replacementOutMint?: string;
  replacementOutDecimals?: number;
  replacementOutAmountBase?: string;
  replacementPriceUsd?: string;
  note?: string;
}

export type PausedConflictActionType =
  | 'SELL_AVAILABLE'
  | 'CUSTOM_AMOUNT'
  | 'SKIP_EVENT'
  | 'STOP_AND_COMPARE';

export interface PausedConflictActionOption {
  action: PausedConflictActionType;
  label: string;
  enabled: boolean;
  disabledReason?: string;
  suggestedAmountBase?: string;
}

export interface PausedConflictInfo {
  eventId: string;
  eventIdentity?: string;
  sequenceIndex: number;
  slot: number;
  actionType: string;
  missingMint: string;
  decimals: number;
  requiredBase: string;
  availableBase: string;
  availableAfterFeesBase: string;
  causingEventId: string | null;
  explanation: string;
  availableActions: PausedConflictActionOption[];
}

export interface DecisionPreviewInput {
  event: TimelineActionEvent;
  balancesBeforeEvent: Record<string, string>;
  amountInput?: string;
  percentageValue?: string;
  percentageBasis?: 'ORIGINAL_TRADE' | 'TOTAL_HOLDINGS';
  customInputAmountBase?: string;
  mode?: 'SKIP' | 'SCALE_50' | 'CUSTOM' | 'UNCHANGED';
  delayToBlockTime?: number;
  replacementOutMint?: string;
  holdingsVerified?: boolean;
  holdingsMissingReason?: string;
  hasInterveningEvents?: boolean;
  hasVerifiedDelayedQuote?: boolean;
  hasVerifiedAlternativeRoute?: boolean;
  requestKey?: string;
}

export interface DecisionPreviewResult {
  valid: boolean;
  errorMessage?: string;
  requestKey?: string;
  inputMint: string;
  inputDecimals: number;
  outputMint: string | null;
  outputDecimals: number;
  outputDecimalsKnown: boolean;
  originalInputBase: string;
  proposedInputBase: string;
  retainedBase: string;
  estimatedOutputBase: string;
  feeLamports: string;
  executionModel: 'UNCHANGED' | 'SKIPPED' | 'CONSTANT_PRODUCT_AMM' | 'PROPORTIONAL_MODEL';
  executionNote: string;
  basisEquationLabel: string;
  holdingsVerified: boolean;
  holdingsUnavailableReason?: string;
  sufficientFunds: boolean;
  capabilities: {
    canWaitBeforeActing: boolean;
    waitUnavailableReason?: string;
    canChooseDifferentAsset: boolean;
    assetUnavailableReason?: string;
  };
}

export interface PriceReferenceRecord {
  mintAddress: string;
  timestamp: number;
  cutoffTimestamp: number;
  priceUsd: string | null;
  valuationMethod: string;
  sourceEndpoint: string;
  isAvailable: boolean;
}

export interface SimulationInput {
  walletAddress: string;
  network?: string;
  parentBranchId?: string;
  initialBalances?: Record<string, string>;
  requireVerifiedStartingState?: boolean;
  startingStateVerified?: boolean;
  baselineEvents: TimelineActionEvent[];
  modifications: ForkModification[];
  continuationPolicy: ContinuationPolicy;
  tokenExistence?: Record<string, number>; // mint -> firstSeenUnix
  verifiedHistoricalExecution?: boolean;
  isIllustrative?: boolean;
  priceReferences?: PriceReferenceRecord[];
  engineVersion?: string;
  protocolModelVersion?: string;
}

export interface SimulatedTimelineEvent {
  id: string;
  eventIdentity?: string;
  sequenceIndex: number;
  slot: number;
  blockTime: number | null;
  originalSignature?: string;
  actionType: string;
  status: 'EXECUTED' | 'MODIFIED' | 'SCALED' | 'SKIPPED' | 'FAILED_DEPENDENCY' | 'FAILED_ONCHAIN' | 'UNKNOWN_STATUS' | 'HELD';
  evidenceLevel: EvidenceLevel;
  inputs: Record<string, string>;
  outputs: Record<string, string>;
  feeLamports: string;
  valuationUsd: string | null;
  isModified: boolean;
  notes: string;
}

export interface TimelineDependencyEdge {
  sourceEventId: string;
  targetEventId: string;
  dependencyType: 'BALANCE_REQUIRED' | 'POSITION_REQUIRED';
  mintAddress: string;
  isSatisfied: boolean;
  resolution: string;
}

export interface SimulationWarningItem {
  severity: 'INFO' | 'WARNING' | 'ERROR';
  code: string;
  message: string;
  affectedEventId?: string;
}

export interface SimulationManifestOutput {
  startingStateHash: string;
  resultingStateHash: string;
  continuationPolicy: ContinuationPolicy;
  executionMode: EvidenceLevel;
  engineVersion: string;
  protocolModelVersion: string;
  modifications: ForkModification[];
  priceReferences: PriceReferenceRecord[];
  assumptions: string[];
}

export interface UniverseComparisonMetrics {
  baselineBalances: Record<string, string>;
  alternativeBalances: Record<string, string>;
  externalInflowsBase: Record<string, string>;
  externalOutflowsBase: Record<string, string>;
  baselineFeesLamports: string;
  alternativeFeesLamports: string;
  baselineNetUsd: string | null;
  alternativeNetUsd: string | null;
  netDeltaUsd: string | null;
  skippedCount: number;
  failedDependencyCount: number;
  unvaluedMints: string[];
  firstChangedEventId: string | null;
  firstAffectedDownstreamEventId: string | null;
  firstAffectedReason: string | null;
  stoppedEarly?: boolean;
  stoppedEarlySequenceIndex?: number | null;
  executionModel?: string;
}

export interface SimulationOutput {
  evidenceLevel: EvidenceLevel;
  events: SimulatedTimelineEvent[];
  dependencies: TimelineDependencyEdge[];
  warnings: SimulationWarningItem[];
  finalBalances: Record<string, string>;
  manifest: SimulationManifestOutput;
  comparison: UniverseComparisonMetrics;
  pausedConflict?: PausedConflictInfo | null;
  stoppedEarlySequenceIndex?: number | null;
}
