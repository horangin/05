import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mongoose"],
  // A stray package-lock.json exists in the home directory; pin the workspace root to this project.
  turbopack: { root: __dirname },
};

export default nextConfig;
