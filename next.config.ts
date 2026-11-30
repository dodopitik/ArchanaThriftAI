import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import { assertStagingEnvironment } from "./lib/staging-environment";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["172.24.0.1"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },
};

export default function config(phase: string): NextConfig {
  if (phase === PHASE_DEVELOPMENT_SERVER || process.env.VERCEL_ENV !== "production") {
    assertStagingEnvironment(process.env);
  }
  return nextConfig;
}
