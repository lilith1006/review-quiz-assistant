import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['coze-coding-dev-sdk'],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*',
        pathname: '/**',
      },
    ],
  },
};

export default nextConfig;