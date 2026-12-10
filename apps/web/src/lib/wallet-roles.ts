export type WalletViewState = 'DISCONNECTED' | 'CONNECTED' | 'VERIFIED' | 'WATCHING';
export type SignerState = 'DISCONNECTED' | 'CONNECTED' | 'VERIFIED';

export interface DeriveWalletRolesInput {
  authenticated: boolean;
  accountPrimaryAddress: string | null;
  linkedAddresses: Iterable<string>;
  connected: boolean;
  connectedSignerAddress: string | null;
  explicitViewedAddress: string | null;
  workspaceAddresses: string[];
}

export interface DerivedWalletRoles {
  accountPrimaryAddress: string | null;
  activeSignerAddress: string | null;
  viewedAddress: string | null;
  signerState: SignerState;
  signerVerified: boolean;
  viewedState: WalletViewState;
  isSecondarySignerConnected: boolean;
  linkingTargetAddress: string | null;
}

/**
 * Keeps the authenticated Forkmorrow account, the currently connected extension signer,
 * and the currently viewed wallet as strictly separate roles.
 * activeSignerAddress is NEVER derived from accountPrimaryAddress.
 */
export function deriveWalletRoles(input: DeriveWalletRolesInput): DerivedWalletRoles {
  const linkedSet = new Set(input.linkedAddresses);
  const accountPrimaryAddress = input.authenticated ? input.accountPrimaryAddress : null;
  if (accountPrimaryAddress) linkedSet.add(accountPrimaryAddress);

  // Active signer comes STRICTLY from the connected wallet adapter
  const activeSignerAddress =
    input.connected && input.connectedSignerAddress ? input.connectedSignerAddress : null;

  const signerVerified = Boolean(
    input.authenticated && activeSignerAddress && linkedSet.has(activeSignerAddress),
  );

  const signerState: SignerState = !activeSignerAddress
    ? 'DISCONNECTED'
    : signerVerified
      ? 'VERIFIED'
      : 'CONNECTED';

  let viewedAddress: string | null = null;
  if (input.explicitViewedAddress) {
    viewedAddress = input.explicitViewedAddress;
  } else if (accountPrimaryAddress) {
    viewedAddress = accountPrimaryAddress;
  } else if (input.workspaceAddresses[0]) {
    viewedAddress = input.workspaceAddresses[0];
  } else if (activeSignerAddress) {
    viewedAddress = activeSignerAddress;
  }

  let viewedState: WalletViewState = 'DISCONNECTED';
  if (viewedAddress) {
    if (input.authenticated && linkedSet.has(viewedAddress)) {
      viewedState = 'VERIFIED';
    } else if (activeSignerAddress && activeSignerAddress === viewedAddress) {
      viewedState = 'CONNECTED';
    } else {
      viewedState = 'WATCHING';
    }
  }

  const isSecondarySignerConnected = Boolean(
    input.authenticated &&
      activeSignerAddress &&
      accountPrimaryAddress &&
      activeSignerAddress !== accountPrimaryAddress,
  );

  return {
    accountPrimaryAddress,
    activeSignerAddress,
    viewedAddress,
    signerState,
    signerVerified,
    viewedState,
    isSecondarySignerConnected,
    linkingTargetAddress: activeSignerAddress,
  };
}
