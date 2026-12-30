import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

// Identifies this build to clients so they can tell when a newer deployment
// is live (see lib/new-version.ts). On Vercel every deployment gets its own ID,
// so redeploys with changed env vars also prompt a refresh; elsewhere each
// build gets a unique timestamp.
const appVersion =
  process.env.VERCEL_DEPLOYMENT_ID ?? `build-${Date.now().toString(36)}`;

// Sentry and PostHog report only from Vercel deployments, tagged "production"
// or "preview". Local builds and e2e runs (which talk to the dev Convex
// deployment) leave this empty, so they never report (see lib/sentry.ts).
// `vercel dev` and `vercel env pull` set VERCEL_ENV=development locally,
// so match the deployed values explicitly.
const vercelEnv = process.env.VERCEL_ENV;
const deployedEnvironment =
  vercelEnv === "production" || vercelEnv === "preview" ? vercelEnv : "";

// Uploaded profile pictures live in Convex's file storage. The image route may
// only resize files from there. A local backend has a private address, which
// Next refuses to fetch from unless told otherwise.
const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
const images: NextConfig["images"] = convexUrl
  ? {
      remotePatterns: [new URL("/api/storage/**", convexUrl)],
      dangerouslyAllowLocalIP: /^(127\.0\.0\.1|localhost)$/.test(
        new URL(convexUrl).hostname,
      ),
    }
  : undefined;

const nextConfig: NextConfig = {
  images,
  // PostHog calls endpoints with trailing slashes (/ingest/e/); redirecting
  // them would cost a round trip and can drop events sent while unloading.
  skipTrailingSlashRedirect: true,
  // CI's e2e job skips the build's type check; the check job runs tsc.
  typescript: { ignoreBuildErrors: process.env.SKIP_BUILD_TYPECHECK === "1" },
  experimental: {
    // Tailwind's CSS is small (~12 KB compressed), so shipping it inside the
    // HTML beats a render-blocking stylesheet request on first load.
    inlineCss: true,
  },
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion,
    NEXT_PUBLIC_SENTRY_ENVIRONMENT: deployedEnvironment,
    NEXT_PUBLIC_POSTHOG_ENVIRONMENT: deployedEnvironment,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // No page may be framed, so another site can't overlay a room and
          // trick a Host into clicking End room or Approve. X-Frame-Options
          // covers browsers that predate frame-ancestors.
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Room URLs carry the join code; send only the origin off-site.
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  // For all available options, see:
  // https://www.npmjs.com/package/@sentry/webpack-plugin#options

  org: "contextus-2w",

  project: "contextus",

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // For all available options, see:
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,

  webpack: {
    // Enables automatic instrumentation of Vercel Cron Monitors. (Does not yet work with App Router route handlers.)
    // See the following for more information:
    // https://docs.sentry.io/product/crons/
    // https://vercel.com/docs/cron-jobs
    automaticVercelMonitors: true,
  },
});
