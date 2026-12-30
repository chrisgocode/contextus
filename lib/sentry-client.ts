import type * as SentrySdk from "@sentry/nextjs";
import { sentryDsn, sentryEnabled, sentryEnvironment } from "./sentry";

type Sentry = typeof SentrySdk;

type Initialization =
  | { status: "idle" }
  | { status: "loading" | "ready"; promise: Promise<Sentry> };

let initialization: Initialization = { status: "idle" };

/**
 * Imports and initializes the Sentry browser SDK once, on first use.
 *
 * The SDK is ~80 KB compressed, so it stays out of the initial bundle:
 * instrumentation-client.ts calls this once the page is idle, and
 * captureException calls it if an error comes first.
 */
export function loadSentry(): Promise<Sentry> {
  if (initialization.status !== "idle") return initialization.promise;
  const promise = importAndInit().then(
    (Sentry) => {
      initialization = { status: "ready", promise };
      return Sentry;
    },
    (error: unknown) => {
      // Let the next call retry, e.g. once the network is back.
      initialization = { status: "idle" };
      throw error;
    },
  );
  initialization = { status: "loading", promise };
  return promise;
}

function importAndInit(): Promise<Sentry> {
  return import("@sentry/nextjs").then((Sentry) => {
    Sentry.init({
      dsn: sentryDsn,
      // Send events through our own origin so ad blockers don't drop them
      // (see app/monitoring/route.ts).
      tunnel: "/monitoring",
      enabled: sentryEnabled,
      environment: sentryEnvironment,

      // Replay is added after init (see below) so rrweb stays out of the
      // bundle.
      integrations: [
        // Replaces the SDK's default instance. Every visible tab polls this
        // URL each minute (see lib/new-version.ts), and a span for each poll
        // would mean another post to /monitoring.
        Sentry.browserTracingIntegration({
          shouldCreateSpanForRequest: (url) =>
            url.split("?")[0] !== "/api/version",
        }),
      ],

      // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
      tracesSampleRate: 0.1,

      // Define how likely Replay events are sampled.
      // This sets the sample rate to be 10%. You may want this to be 100% while
      // in development and sample at a lower rate in production
      replaysSessionSampleRate: 0.1,

      // Define how likely Replay events are sampled when an error occurs.
      replaysOnErrorSampleRate: 1.0,

      // Send user PII (IP address, request headers, and so on) like
      // `sendDefaultPii: true`, except cookies: those are the Convex Auth
      // session tokens, and Sentry doesn't need them.
      // https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/
      dataCollection: { userInfo: true, cookies: false },
    });

    // Fetch Replay from the Sentry CDN instead of bundling it for every
    // visitor. The sample rates above apply once it's added.
    void Promise.resolve()
      .then(() => Sentry.lazyLoadIntegration("replayIntegration"))
      .then((replayIntegration) => Sentry.addIntegration(replayIntegration()))
      .catch(() => {
        // Replay is best-effort; ad blockers may block the CDN script.
      });

    return Sentry;
  });
}

export function captureException(
  error: unknown,
  hint?: Parameters<Sentry["captureException"]>[1],
): void {
  // Nothing reports outside Vercel, so don't download the SDK either.
  if (!sentryEnabled) return;
  loadSentry()
    .then((Sentry) => Sentry.captureException(error, hint))
    .catch(() => {
      // The SDK chunk failed to load (offline, blocked); nothing to report to.
    });
}
