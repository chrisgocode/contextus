import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // Import assets as URLs, not data URIs. next/image preloads `priority`
  // images by querying for a link with the src, and jsdom rejects selectors
  // over 2048 characters, which an inlined trophy SVG exceeds.
  build: { assetsInlineLimit: 0 },
  test: {
    // Test files share workers instead of paying environment and dependency
    // setup per file, so every file must leave global state as it found it.
    isolate: false,
    // Each worker loads its own copy of the environment and dependencies, so
    // past four they add CPU and memory but save no time. Machines with five
    // or fewer cores, such as CI runners, keep Vitest's default.
    maxWorkers: availableParallelism() > 5 ? 4 : undefined,
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    projects: [
      {
        extends: true,
        test: {
          name: "convex",
          environment: "edge-runtime",
          // Convex Auth logs every `auth:store` call at INFO.
          env: { AUTH_LOG_LEVEL: "ERROR" },
          server: { deps: { inline: ["convex-test"] } },
          include: ["convex/tests/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "scripts",
          environment: "node",
          include: ["scripts/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "ui",
          environment: "jsdom",
          setupFiles: ["tests/ui/setup.ts"],
          include: ["tests/ui/**/*.test.{ts,tsx}"],
          // Pre-bundle barrel packages that otherwise load thousands of modules.
          deps: {
            optimizer: {
              client: {
                enabled: true,
                include: [
                  "react-day-picker",
                  "date-fns",
                  "@hugeicons/core-free-icons",
                ],
              },
            },
          },
        },
      },
    ],
    // Collected only with `--coverage`, which `bun run test` passes. The
    // thresholds cover the whole suite, so a run of a few files would fail them.
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov", "json-summary"],
      include: ["app/**/*.{ts,tsx}", "convex/**/*.ts"],
      exclude: ["convex/_generated/**", "convex/**/*.test.ts"],
      thresholds: {
        "app/**": { lines: 80 },
        "convex/**": { lines: 90, branches: 80 },
      },
    },
  },
});
