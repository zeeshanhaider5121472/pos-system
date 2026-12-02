import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone", // self-contained server for the Electron desktop build
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    instantInsights: {
      // The (app) layout intentionally hides {children} until the offline
      // license check finishes, so every page is "dropped" from the
      // instant-navigation prerender validation. We opt out of that
      // dev-only validation app-wide.
      validationLevel: "manual-warning",
    },
  },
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
