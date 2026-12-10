import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  transpilePackages: ['@forkmorrow/ui'],
  serverExternalPackages: ['@prisma/client', 'prisma'],
  outputFileTracingIncludes: {
    '/api/v1/[[...route]]': ['../../node_modules/.pnpm/@prisma+client*/node_modules/.prisma/client/**/*'],
    '/health': ['../../node_modules/.pnpm/@prisma+client*/node_modules/.prisma/client/**/*'],
    '/ready': ['../../node_modules/.pnpm/@prisma+client*/node_modules/.prisma/client/**/*'],
  },
  async rewrites() {
    // On Vercel (or when API_URL is unset), Next.js route handlers serve /api/v1/*, /health, and /ready directly.
    if (process.env.VERCEL || !process.env.API_URL) {
      return [];
    }
    const apiUrl = process.env.API_URL;
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiUrl}/api/v1/:path*`,
      },
      {
        source: '/health',
        destination: `${apiUrl}/health`,
      },
      {
        source: '/ready',
        destination: `${apiUrl}/ready`,
      },
    ];
  },
};

export default nextConfig;
