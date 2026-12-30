import type { NextConfig } from "next";

const config: NextConfig = {
  // Plain files: the site has no server, and so nothing to keep secret or pay for.
  output: "export",
  transpilePackages: ["@agentweave/ui"],
};

export default config;
