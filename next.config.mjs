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

  // The community page used to live at /games.
  async redirects() {
    return [
      {
        source: "/games",
        destination: "/community",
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