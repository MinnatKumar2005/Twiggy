import type { NextConfig } from "next";
const config: NextConfig = {
  distDir: process.env.TWIGGY_TEST_RUN === "1" ? ".next-auth-test" : ".next",
  serverExternalPackages: ["argon2", "pg"],
};
export default config;
