import type { NextConfig } from "next";

// Pages reached with a private member token in the URL: keep the token out of
// Referer headers, caches, search engines and other sites' frames.
const tokenPageHeaders = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Cache-Control", value: "no-store" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/m/:path*", headers: tokenPageHeaders },
      { source: "/renew/:path*", headers: tokenPageHeaders },
    ];
  },
};

export default nextConfig;
