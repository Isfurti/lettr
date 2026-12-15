import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

// Basic security headers on every page. Microphone stays allowed for this
// site only (interview practice can listen to spoken answers).
const securityHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self), payment=(self \"https://api.razorpay.com\")" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  // The parts of a Content-Security-Policy that cannot break the site: nobody
  // can inject a <base> tag to redirect relative links, and only Lettr's own
  // pages can frame Lettr. A script-src policy is not here: Next.js pages use
  // inline scripts, so it needs per-request nonces (a separate piece of work).
  // object-src is left out on purpose: the letter preview shows a PDF in an iframe.
  { key: "Content-Security-Policy", value: "base-uri 'self'; frame-ancestors 'self'" },
];

const nextConfig: NextConfig = {
  // The comparison pages were removed; send old links to pricing.
  async redirects() {
    return [
      { source: "/compare", destination: "/pricing", permanent: true },
      { source: "/compare/:path*", destination: "/pricing", permanent: true },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Profiles are for signed-in members only. This stays a header AND a robots meta tag, and /p/ is not in robots.txt,
      // because a crawler that cannot fetch a page never sees its noindex.
      { source: "/p/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }] },
    ];
  },
  // pdf-parse (via pdfjs-dist) dynamically loads a worker file at runtime.
  // Next.js's bundler mangles that dynamic import path, so we tell it to
  // leave this package alone and let Node resolve it normally from
  // node_modules instead of bundling it.
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "@napi-rs/canvas"],
  // PDF export loads the same web fonts the live preview uses (lib/pdf-fonts.ts)
  // straight from node_modules at runtime. They're read with fs, so the bundler
  // can't see them - list them here so they ship with the routes that render PDFs.
  outputFileTracingIncludes: {
    // PDF uploads: pdfjs needs @napi-rs/canvas (a native module) and its worker
    // file, both loaded in ways the tracer can't follow (see lib/extract-text.ts).
    // Without these, every PDF upload on Vercel failed with "DOMMatrix is not defined".
    "/api/check-resume": ["./node_modules/@napi-rs/canvas/**", "./node_modules/@napi-rs/canvas-linux-x64-gnu/**", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    "/api/resumes/import": ["./node_modules/@napi-rs/canvas/**", "./node_modules/@napi-rs/canvas-linux-x64-gnu/**", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    "/api/resumes/pdf": ["./node_modules/@fontsource/*/files/*-latin-{400,600,700}-{normal,italic}.woff", "./node_modules/@fontsource/*/files/*-latin-ext-{400,700}-{normal,italic}.woff"],
    "/api/resumes/drive-export": ["./node_modules/@fontsource/*/files/*-latin-{400,600,700}-{normal,italic}.woff", "./node_modules/@fontsource/*/files/*-latin-ext-{400,700}-{normal,italic}.woff"],
    "/api/resumes/fit": ["./node_modules/@fontsource/*/files/*-latin-{400,600,700}-{normal,italic}.woff", "./node_modules/@fontsource/*/files/*-latin-ext-{400,700}-{normal,italic}.woff"],
    "/api/member-profile/resume": ["./node_modules/@fontsource/*/files/*-latin-{400,600,700}-{normal,italic}.woff", "./node_modules/@fontsource/*/files/*-latin-ext-{400,700}-{normal,italic}.woff"],
    "/api/invoices/[id]/pdf": ["./node_modules/@fontsource/*/files/*-latin-{400,600,700}-{normal,italic}.woff", "./node_modules/@fontsource/*/files/*-latin-ext-{400,700}-{normal,italic}.woff", "./public/brand/noonscope-logo.png"],
    "/api/admin/invoices/sample": ["./node_modules/@fontsource/*/files/*-latin-{400,600,700}-{normal,italic}.woff", "./node_modules/@fontsource/*/files/*-latin-ext-{400,700}-{normal,italic}.woff", "./public/brand/noonscope-logo.png"],
    "/api/admin/invoices/export": ["./node_modules/@fontsource/*/files/*-latin-{400,600,700}-{normal,italic}.woff", "./node_modules/@fontsource/*/files/*-latin-ext-{400,700}-{normal,italic}.woff", "./public/brand/noonscope-logo.png"],
  },
  // ...and keep the rest of those font packages (browser-only .woff2/.css) out of the server bundle.
  outputFileTracingExcludes: {
    "/api/resumes/pdf": ["./node_modules/@fontsource/**/*.{woff2,css}"],
    "/api/resumes/drive-export": ["./node_modules/@fontsource/**/*.{woff2,css}"],
    "/api/resumes/fit": ["./node_modules/@fontsource/**/*.{woff2,css}"],
    "/api/member-profile/resume": ["./node_modules/@fontsource/**/*.{woff2,css}"],
    "/api/invoices/[id]/pdf": ["./node_modules/@fontsource/**/*.{woff2,css}"],
    "/api/admin/invoices/sample": ["./node_modules/@fontsource/**/*.{woff2,css}"],
    "/api/admin/invoices/export": ["./node_modules/@fontsource/**/*.{woff2,css}"],
  },
};

// withSentryConfig is a no-op wrapper if SENTRY_DSN isn't set - safe to
// leave in place even before Sentry is configured.
export default withSentryConfig(nextConfig, {
  silent: true,
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
});
