import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  // 10 MB image + multipart overhead; the API enforces the exact 10 MB per-image limit.
  experimental: { proxyClientMaxBodySize: '11mb' },
  // Baked at build time; the API is only reachable on the internal network.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${process.env.API_INTERNAL_URL ?? 'http://localhost:3001'}/:path*` }];
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      ],
    }];
  },
};

export default nextConfig;
