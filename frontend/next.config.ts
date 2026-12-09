import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    // On Vercel, top-level vercel.json Services routing sends /api/* to the backend service.
    // Locally (via run.py / next dev), proxy /api/* to the local FastAPI server.
    if (process.env.VERCEL || process.env.NODE_ENV !== "development") {
      return [];
    }
    return [
      {
        source: "/api/:path*",
        destination: "http://127.0.0.1:8000/api/:path*",
      },
    ];
  },
};

export default nextConfig;
