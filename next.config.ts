import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: { root: process.cwd() },
  outputFileTracingIncludes: {
    "/api/chms/backup": ["./backup-runtime/**/*"],
  },
};

export default nextConfig;
