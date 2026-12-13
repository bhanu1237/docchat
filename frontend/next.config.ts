import type { NextConfig } from "next";
import path from "node:path";

// The browser only ever talks to the Next.js origin; /api/* is proxied to Express.
// Same-origin means the httpOnly session cookie just works, with no CORS setup.
const backend = process.env.BACKEND_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  output: "standalone",
  // Monorepo: trace files from the repo root so the standalone build includes the shared workspace.
  outputFileTracingRoot: path.join(process.cwd(), ".."),
  transpilePackages: ["@app/shared"],
  experimental: {
    // Answers can take a while (LLM call + retries on rate limits). Next's proxy default is 30s,
    // after which the browser gets a bare 500 while the backend is still working.
    proxyTimeout: 120_000,
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
  async headers() {
    const securityHeaders = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "same-origin" },
    ];
    // HSTS tells browsers to use HTTPS only. docker compose serves plain HTTP on localhost, and
    // browsers ignore HSTS sent over HTTP, so it is opt-in for real HTTPS deployments.
    if (process.env.ENABLE_HSTS === "true") {
      securityHeaders.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
    }
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
