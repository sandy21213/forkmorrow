import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import bs58 from 'bs58';
import nacl from 'tweetnacl';

export interface ChallengePayload {
  nonce: string;
  address: string;
  domain: string;
  message: string;
  expiresAt: Date;
}

export function createWalletChallenge(
  address: string,
  domain: string,
  ttlMs = 5 * 60_000,
  uri = `https://${domain}`
): ChallengePayload {
  const nonce = randomBytes(16).toString('hex');
  const issuedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ttlMs);
  const message = [
    `${domain} wants you to sign in with your Solana account:`,
    address,
    '',
    'Sign in to Forkmorrow to verify wallet ownership (read-only, no funds moved).',
    '',
    `URI: ${uri}`,
    'Version: 1',
    'Chain ID: mainnet',
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
    `Expiration Time: ${expiresAt.toISOString()}`,
  ].join('\n');

  return { nonce, address, domain, message, expiresAt };
}

export function verifySolanaSignature(params: {
  address: string;
  message: string;
  signatureBase58: string;
}): boolean {
  try {
    const pubkeyBytes = bs58.decode(params.address);
    const sigBytes = bs58.decode(params.signatureBase58);
    if (pubkeyBytes.length !== 32 || sigBytes.length !== 64) return false;
    const messageBytes = new TextEncoder().encode(params.message);
    return nacl.sign.detached.verify(messageBytes, sigBytes, pubkeyBytes);
  } catch {
    return false;
  }
}

export function generateSessionToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashSessionToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function signCookieValue(value: string, secret: string): string {
  const sig = createHmac('sha256', secret).update(value).digest('base64url');
  return `${value}.${sig}`;
}

export function verifySignedCookieValue(signed: string, secret: string): string | null {
  const idx = signed.lastIndexOf('.');
  if (idx <= 0) return null;
  const value = signed.slice(0, idx);
  const sig = signed.slice(idx + 1);
  const expected = createHmac('sha256', secret).update(value).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return value;
}

export function isAdminWallet(walletAddress: string | null | undefined, adminListCsv?: string): boolean {
  if (!walletAddress || !adminListCsv) return false;
  const admins = adminListCsv
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return admins.includes(walletAddress);
}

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

export function deriveWalletRoles(input: DeriveWalletRolesInput) {
  const linkedSet = new Set(input.linkedAddresses);
  const accountPrimaryAddress = input.authenticated ? input.accountPrimaryAddress : null;
  if (accountPrimaryAddress) linkedSet.add(accountPrimaryAddress);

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
