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
  webpack(config) {
    if (!process.env.NEXT_PUBLIC_FIREBASE_API_KEY) {
      const off = resolve("src/lib/firebase-off.ts");
      for (const part of ["app", "auth", "firestore"]) config.resolve.alias[`firebase/${part}$`] = off;
    }
    return config;
  },
};

export default nextConfig;
