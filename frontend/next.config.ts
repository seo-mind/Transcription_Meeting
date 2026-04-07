import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: "200mb",
    },
    middlewareClientMaxBodySize: "200mb",
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/ws/:path*",
          destination: "http://localhost:8888/ws/:path*",
        },
      ],
      afterFiles: [
        {
          source: "/api/:path*",
          destination: "http://localhost:8888/api/:path*",
        },
      ],
      fallback: [],
    };
  },
};

export default nextConfig;
