import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";
const config: NextConfig = {
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  allowedDevOrigins: ["127.0.0.1"],
  experimental: {
    turbopackFileSystemCacheForDev: process.env.TWIGGY_TEST_RUN !== "1",
  },
  distDir: process.env.TWIGGY_TEST_RUN === "1" ? ".next-auth-test" : ".next",
  serverExternalPackages: ["argon2", "pg"],
};
export default config;
