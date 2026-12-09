import type { NextConfig } from "next";

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self' https://checkout.stripe.com",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://www.google-analytics.com https://js.stripe.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://connect.facebook.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.r2.dev https://media.citizen.it https://*.stroilioro.com https://images.unsplash.com https://cdn.shopify.com https://*.cdninstagram.com https://*.fbcdn.net https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://*.doubleclick.net https://www.facebook.com https://www.google.com https://www.google.it https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.gstatic.com https://*.villeroy-boch.com https://*.unoaerre.it https://*.cuorematto.org https://*.davitedelucchi.com https://*.locman.it https://*.paulpicot.ch https://*.lladro.com https://*.nihama.it https://*.guess.eu https://*.glialberelli.it https://*.danaoro.it https://*.golay.com https://*.ducati.com https://*.gerba.it https://*.cammeoitaliano.it https://*.amengioielli.com https://*.bulova.com https://*.citizen.it https://*.citizenwatch.it https://www.baggiogioielli.it",
  "media-src 'self' https://*.r2.dev blob: data:",
  "connect-src 'self' https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://region1.google-analytics.com https://www.googletagmanager.com https://api.stripe.com https://checkout.stripe.com https://*.r2.dev https://www.google.com https://www.google.it https://stats.g.doubleclick.net https://www.facebook.com https://connect.facebook.net https://pagead2.googlesyndication.com",
  "frame-src 'self' https://www.googletagmanager.com https://js.stripe.com https://checkout.stripe.com https://td.doubleclick.net https://www.facebook.com",
  "upgrade-insecure-requests",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "cdn.shopify.com" },
      { protocol: "https", hostname: "www.baggiogioielli.it" },
      { protocol: "https", hostname: "www.stroilioro.com" },
      { protocol: "https", hostname: "stroilioro.com" },
      { protocol: "https", hostname: "**.stroilioro.com" },
      { protocol: "https", hostname: "**.bulova.com" },
      { protocol: "https", hostname: "media.citizen.it" },
      { protocol: "https", hostname: "**.citizen.it" },
      { protocol: "https", hostname: "**.citizenwatch.it" },
      { protocol: "https", hostname: "**.villeroy-boch.com" },
      { protocol: "https", hostname: "www.unoaerre.it" },
      { protocol: "https", hostname: "**.unoaerre.it" },
      { protocol: "https", hostname: "**.cuorematto.org" },
      { protocol: "https", hostname: "**.davitedelucchi.com" },
      { protocol: "https", hostname: "**.locman.it" },
      { protocol: "https", hostname: "**.paulpicot.ch" },
      { protocol: "https", hostname: "**.lladro.com" },
      { protocol: "https", hostname: "**.nihama.it" },
      { protocol: "https", hostname: "**.guess.eu" },
      { protocol: "https", hostname: "**.glialberelli.it" },
      { protocol: "https", hostname: "**.danaoro.it" },
      { protocol: "https", hostname: "**.golay.com" },
      { protocol: "https", hostname: "**.ducati.com" },
      { protocol: "https", hostname: "**.gerba.it" },
      { protocol: "https", hostname: "**.cammeoitaliano.it" },
      { protocol: "https", hostname: "**.amengioielli.com" },
      { protocol: "https", hostname: "**.cdninstagram.com" },
      { protocol: "https", hostname: "**.fbcdn.net" },
      { protocol: "https", hostname: "**.r2.dev" },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "Content-Security-Policy", value: CSP_DIRECTIVES },
        ],
      },
    ];
  },
};

export default nextConfig;
