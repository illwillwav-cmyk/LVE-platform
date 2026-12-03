import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // site search reads PDFs on the server with pdfjs-dist's Node build (lib/file-text.mjs); bundled, it can't read them.
  // The build warns that lib/takeoff's browser worker URL can't be external: harmless, that file runs in the browser.
  serverExternalPackages: ["pdfjs-dist"],
  // cacheComponents (and partialPrefetching, which needs it) left off: its interaction with cookie login is unresearched.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(self)" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Service-Worker-Allowed", value: "/" },
          { key: "Cache-Control", value: "no-cache" },
        ],
      },
    ];
  },
};

export default nextConfig;
