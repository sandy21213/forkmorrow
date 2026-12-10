export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Forkmorrow API',
      version: '1.0.0',
      description:
        'Interactive Solana wallet historical reconstruction, CoinGecko valuation, counterfactual simulation, and timeline propagation API.',
    },
    servers: [{ url: '/api/v1' }],
    paths: {
      '/health': { get: { summary: 'Service liveness & provider capability status' } },
      '/ready': { get: { summary: 'Database readiness check' } },
      '/auth/challenge': { post: { summary: 'Create single-use Solana wallet ownership challenge' } },
      '/auth/verify': { post: { summary: 'Verify Ed25519 signature and create HTTP-only session' } },
      '/auth/session': { get: { summary: 'Inspect current authenticated user session' } },
      '/auth/logout': { post: { summary: 'Invalidate current session' } },
      '/wallets/discover': { post: { summary: 'Discover native SOL, SPL, Token-2022, and Stake accounts' } },
      '/wallets/reconstruct': { post: { summary: 'Run or enqueue deterministic historical reconstruction' } },
      '/wallets/{address}/history': { get: { summary: 'Get reconstructed transactions, checkpoints, and reconciliation' } },
      '/universes': {
        get: { summary: 'List universes' },
        post: { summary: 'Create a universe from wallet history' },
      },
      '/universes/{id}/fork': { post: { summary: 'Fork a universe branch and propagate dependent events' } },
      '/universes/{id}/compare': { get: { summary: 'Compare baseline and alternative branches' } },
      '/simulations/run': { post: { summary: 'Execute counterfactual simulation via SVM engine' } },
      '/coingecko/token/{mint}': { get: { summary: 'Lookup Solana token metadata & price by mint address' } },
      '/coingecko/token/{mint}/ohlcv': { get: { summary: 'Historical Solana token OHLCV with cutoff protection' } },
      '/replays/daily': { get: { summary: 'Get today’s Blind Replay scenario (without hidden outcome)' } },
      '/replays/{id}/attempt': { post: { summary: 'Submit Blind Replay decision and reveal outcome' } },
      '/ghost-wallets': { get: { summary: 'List Ghost Wallets' }, post: { summary: 'Create Ghost Wallet' } },
      '/capsules': { get: { summary: 'List Future Capsules' }, post: { summary: 'Create Future Capsule' } },
      '/billing/plans': { get: { summary: 'List configurable subscription plans' } },
      '/admin/overview': { get: { summary: 'Admin intelligence & CoinGecko quota monitoring (RBAC)' } },
    },
  };
}
