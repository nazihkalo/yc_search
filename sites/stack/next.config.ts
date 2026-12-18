import path from "node:path";
import type { NextConfig } from "next";

// Shares lib/ and node_modules with the YC Search app one level up.
const root = path.join(__dirname, "../..");
const nextConfig: NextConfig = {
  turbopack: { root },
  outputFileTracingRoot: root,
  // One address per page: www answers only to send visitors to the bare domain.
  async redirects() {
    return [{ source: "/:path*", has: [{ type: "host", value: "www.whatcompaniesuse.com" }], destination: "https://whatcompaniesuse.com/:path*", permanent: true }];
  },
};
export default nextConfig;
