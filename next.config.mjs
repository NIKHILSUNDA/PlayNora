/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  poweredByHeader: false,

  images: {
    // Venue photos uploaded by admins live in Vercel Blob.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.public.blob.vercel-storage.com",
        pathname: "/**",
      },
      // Allow legacy localhost images only during development.
      ...(process.env.NODE_ENV === "development"
        ? [
            {
              protocol: "http",
              hostname: "localhost",
              port: "8080",
              pathname: "/uploads/**",
            },
          ]
        : []),
    ],
  },

  async redirects() {
    return [
      // The sign-up form moved to /login (mode=signup). Declared here, not only in the page, so crawlers receive a real
      // HTTP 308 (permanent) instead of a streamed redirect. Request query params such as ?next= are carried over.
      { source: "/signup", destination: "/login?mode=signup", permanent: true },
      // One host only: www.playnora.co.in -> playnora.co.in (single hop, same path). http -> https is handled by Vercel.
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.playnora.co.in" }],
        destination: "https://playnora.co.in/:path*",
        permanent: true,
      },
    ];
  },

  async headers() {
    return [
      {
        // Admin pages: never cached, never framed.
        source: "/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ];
  },
};