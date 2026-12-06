import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@grand-market/shared'],
  images: {
    unoptimized: false,
  },
};

export default nextConfig;
