import type { NextConfig } from "next";

const config: NextConfig = {
  // The API already sends event streams in small pieces, which compression would hold back.
  compress: false,
  poweredByHeader: false,
  transpilePackages: ["@agentweave/ui"],
};

export default config;
