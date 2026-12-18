import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite loads its WASM/data files from disk; bundling breaks those paths.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // drizzle migrations are read at runtime by the local PGlite database
  outputFileTracingIncludes: { "/*": ["./drizzle/**/*"] },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
