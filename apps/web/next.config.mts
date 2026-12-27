import { homedir } from "node:os";
import path from "node:path";
import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

// Validate env at build time.
await import("@kompose/env");

const workspaceRoot = path.resolve(import.meta.dirname, "../..");
const bunHome = process.env.BUN_INSTALL ?? path.join(homedir(), ".bun");
const bunCache =
  process.env.BUN_INSTALL_CACHE_DIR ?? path.join(bunHome, "install", "cache");

const nextConfig: NextConfig = {
  allowedDevOrigins: ["localhost:3000", "local.kompose.dev"],
  experimental: {
    // Bun's global store symlinks packages outside the workspace.
    turbopackAdditionalRoots: {
      bun: { path: path.join(bunCache, "links"), ignoreIfMissing: true },
    },
    turbopackRustReactCompiler: true,
  },
  reactCompiler: true,
  reactStrictMode: true,
  turbopack: {
    root: workspaceRoot,
  },
  typedRoutes: true,
};

export default createMDX()(nextConfig);
