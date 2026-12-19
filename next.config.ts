import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  outputFileTracingIncludes: {
    "/graph/[...path]": ["./graph/**/*.tar.gz", "./graph/digests.json"],
  },
  turbopack: {
    resolveAlias: { "node-fetch": { browser: "./src/lib/browser-native-fetch.ts" } },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },

};

export default nextConfig;
