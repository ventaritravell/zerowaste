import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite loads its WASM/data files from disk; bundling breaks those paths.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // drizzle migrations are read at runtime by the local PGlite database
  outputFileTracingIncludes: { "/*": ["./drizzle/**/*"] },
  cacheComponents: true,
  // Cross-origin isolation lets the bin camera's detector use every CPU core (WASM threads need
  // SharedArrayBuffer). On every page, because moving to /bin inside the app keeps the first page's
  // isolation. "credentialless" still loads outside images and links; Safari ignores it and stays
  // on one core.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
    ];
  },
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
