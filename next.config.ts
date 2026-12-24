import { resolve } from "node:path";
import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH?.replace(/\/+$/, "") || "";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: basePath || undefined,
  assetPrefix: basePath ? `${basePath}/` : undefined,
  images: {
    unoptimized: true,
  },
  webpack(config, { dev, isServer }) {
    if (!process.env.NEXT_PUBLIC_FIREBASE_API_KEY) {
      const off = resolve("src/lib/firebase-off.ts");
      for (const part of ["app", "auth", "firestore"]) config.resolve.alias[`firebase/${part}$`] = off;
    }
    // Builds with and without Firebase never reuse each other's files, or it would be missing from both
    if (config.cache && typeof config.cache === "object") {
      config.cache.version = `${config.cache.version}|firebase:${Boolean(process.env.NEXT_PUBLIC_FIREBASE_API_KEY)}`;
    }
    // The guide's data and drawings seldom change. In a file of their own, a new version doesn't fetch them again
    const split = config.optimization.splitChunks;
    if (!dev && !isServer && split) {
      split.cacheGroups = {
        ...split.cacheGroups,
        guide: {
          test: /[\\/](data[\\/][\w-]+\.json|src[\\/]lib[\\/]place-art\.ts)$/,
          name: "guide",
          chunks: "initial",
          enforce: true,
          priority: 60,
        },
      };
    }
    return config;
  },
};

export default nextConfig;
