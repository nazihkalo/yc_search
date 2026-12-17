import path from "node:path";
import type { NextConfig } from "next";

// Shares lib/ and node_modules with the YC Search app one level up.
const root = path.join(__dirname, "../..");
const nextConfig: NextConfig = { turbopack: { root }, outputFileTracingRoot: root };
export default nextConfig;
