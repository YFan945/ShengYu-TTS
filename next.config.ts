import type { NextConfig } from "next";
import pkg from "./package.json";

const nextConfig: NextConfig = {
  output: "standalone",
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
  },
  outputFileTracingExcludes: {
    "/*": [
      "./.env*", "./app-settings.json*", "./data/**", "./legacy-user-data-backup-*/**",
      "./mobile/**", "./output/**", "./dist-*/**", "./.desktop-runtime/**", "./.git/**",
      "./.android-*/**", "./.gradle-*/**",
    ],
  },
  serverExternalPackages: ["better-sqlite3"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
};

export default nextConfig;
