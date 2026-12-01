import path from "node:path";
import type { NextConfig } from "next";

const repoRoot = path.join(__dirname, "../..");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Internal workspace packages ship TypeScript source.
  transpilePackages: ["@lab/schema", "@lab/events-wasm"],
  // Content lives at the repo root, outside this app.
  outputFileTracingRoot: repoRoot,
  outputFileTracingIncludes: {
    "/**": [
      "../../content/**/*",
      // The sample run on / and /harness/replay (lib/sample-run.ts). Link-preview bots get a
      // fresh render instead of the prerendered page, and that render reads this file.
      "../../packages/schema/fixtures/logs/valid/full_run.jsonl",
      // Fonts for the share images (lib/og.tsx), in case an image re-renders at runtime.
      "./node_modules/geist/dist/fonts/geist-sans/Geist-SemiBold.ttf",
      "./node_modules/geist/dist/fonts/geist-mono/GeistMono-Regular.ttf",
    ],
  },
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
