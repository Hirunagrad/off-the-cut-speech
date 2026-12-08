import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Recordings are sent to the analysis action as base64. Server Actions
      // accept 1 MB by default, which a 60-second iPhone recording can exceed.
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
