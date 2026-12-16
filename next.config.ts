import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The PDF export routes run headless Chromium (app/api/export/pdf, and the AEO Opportunity Model's own). Both packages
  // must stay out of the bundle, and Chromium's compressed binary must be traced into those two functions.
  serverExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'],
  outputFileTracingIncludes: {
    '/api/export/pdf': ['./node_modules/@sparticuz/chromium/bin/**'],
    '/api/export/aeo-opportunity-model/pdf': ['./node_modules/@sparticuz/chromium/bin/**'],
  },
  experimental: {
    // Report pages are dynamic (they read auth()/cookies()/searchParams), so by
    // default (staleTimes.dynamic = 0) every navigation — even back to a section
    // you just viewed — re-renders the full RSC on the server. Keep visited
    // sections in the client Router Cache for 3 minutes so revisiting within
    // that window is an instant client-side render with no server round-trip.
    // Safe here: the underlying data is cached hourly, so a few-minutes-old
    // render on instant back-nav is fine.
    staleTimes: {
      dynamic: 180,
    },
    // The Social Listening upload action takes a Talkwalker export of up to 2 MB, checked by the action itself
    // (lib/organic-social/social-listening/export-parse.ts, MAX_EXPORT_BYTES). The default 1 MB body limit would refuse
    // it in the framework first, so the cap is 3 MB. It is app wide; no other action sends bodies this large.
    serverActions: {
      bodySizeLimit: '3mb',
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com', // Google profile photos
      },
    ],
  },
};

export default nextConfig;
