# Development

See the [README](../README.md#quick-start) for first-time setup.

## Local setup details

`bun run dev` first runs `predev`, which does two things:

1. `convex init` links the project to a Convex deployment. On first run it prompts you to log in.
2. `setup.mjs --once` runs `npx @convex-dev/auth` a single time to generate the Convex Auth signing keys (`JWT_PRIVATE_KEY`, `JWKS`, `SITE_URL`). It then writes `SETUP_SCRIPT_RAN=1` to `.env.local` so it doesn't run again.

After that, `convex dev` watches `convex/` and pushes functions to your dev deployment, and `next dev` serves the app.

To enable Google sign-in locally, create an OAuth client in Google Cloud Console. Use `<your CONVEX_SITE_URL>/api/auth/callback/google` as the redirect URI, then set the credentials:

```bash
npx convex env set AUTH_GOOGLE_ID <client-id>
npx convex env set AUTH_GOOGLE_SECRET <client-secret>
```

Guest play works without Google credentials.

## Testing

### Unit and Convex tests

```bash
bun run test          # one shot, with coverage
bun run test:watch    # watch mode
```

Tests use [Vitest](https://vitest.dev) with [`convex-test`](https://docs.convex.dev/testing/convex-test), which runs Convex functions against an in-memory backend in the `@edge-runtime/vm` environment. Pure logic in `convex/lib/` gets plain unit tests.

The Contexto API is never called in tests. Use `mockContextoFetch` from `convex/testHelpers.test.ts` to stub guess, tip, and give-up responses.

Changes to the Convex API surface (new or changed queries, mutations, and actions) should be written test-first.

### End-to-end tests

Playwright tests live in `e2e/`. They run against a real Convex dev deployment and a Next.js server on port 3100.

One-time setup:

```bash
npx convex env set E2E_TEST 1   # enables password auth + E2E account cleanup
bunx playwright install chromium
```

Then add these to `.env.local`:

```bash
E2E_BASE_URL=http://localhost:3100
E2E_ACCOUNT_NAMESPACE=local
E2E_PASSWORD=<any password>
```

The Google sign-in spec also needs `E2E_GOOGLE_ISSUER`, and is skipped without it. It only works against a local backend (`CONVEX_AGENT_MODE=anonymous npx convex dev`), because the backend must reach the mock issuer on `localhost`. Add `E2E_GOOGLE_ISSUER=http://localhost:8765` to `.env.local`, then run `node scripts/setup-e2e-convex-env.mjs`. It reads `.env.local` and sets the issuer on the backend along with the other e2e variables. It refuses to run unless `CONVEX_DEPLOYMENT` is a `local:` or `anonymous:` deployment (or `CONVEX_SELF_HOSTED_URL` is on `127.0.0.1`), and it ignores `CONVEX_DEPLOY_KEY`, so it can't reach production.

Run:

```bash
bun run test:e2e       # headless
bun run test:e2e:ui    # Playwright UI mode
```

Playwright starts `bun run dev:e2e` if nothing is already running on the base URL (in CI it serves a production build with `bun run start:e2e`). Each test gets fresh registered accounts: the `createRegisteredUser` fixture purges its accounts through the internal `e2eCleanup.purgeAccount`, called over HTTP with the admin key of a local backend, or else with `npx convex run` and never with a deploy key (it refuses unless the deployment it runs on is the one at `NEXT_PUBLIC_CONVEX_URL`), before sign-up and again in teardown, and global setup and teardown purge every account slot in case a run crashed. A test can create up to four registered users; set `E2E_REGISTERED_USERS_PER_TEST` to raise that. Fixture teardown also ends every room each browser context hosts, so a failing test can't leave rooms active. In CI a test that passes only on retry fails the run (`failOnFlakyTests`). Spec files are named `*.guest.spec.ts` or `*.registered.spec.ts` depending on which kind of user they test.

Find buttons, inputs, dialogs, and status regions with `getByRole` or `getByLabel`, which also checks that they are accessible. `getByPlaceholder` is acceptable for an input with no label. Find structural containers and repeated rows with `getByTestId` and an id from `lib/test-ids.ts`, which components also import to set `data-testid`, so removing an id a spec uses fails the type check. Ids for repeated rows are keyed on a stable domain value, such as a Guess's Lemma, never an array index. Expose state a spec checks, such as a highlighted Guess, as an ARIA or `data-` attribute instead of asserting on class names. Use `getByText` to assert content a user sees, not to anchor a search. Don't walk the DOM (`.locator("..")`) or use structural CSS selectors (child combinators, bare tag selectors) in specs; selecting `html` or `body` to check document-level attributes or styles is fine. Add a test id only when a spec needs one. Shared locators such as `roomMemberItems` and `guessRow` live in `e2e/fixtures.ts`.

With `E2E_GOOGLE_ISSUER` set, Playwright also starts `e2e/oidc-mock.mjs`, an [`oauth2-mock-server`](https://github.com/axa-group/oauth2-mock-server) issuer that stands in for Google. With `E2E_TEST=1`, `convex/auth.ts` points the Google provider at it, so the backend runs the real OAuth flow (discovery, PKCE, nonce and code exchange). Its sign-in page asks which account to use, and signs in as `<account>@example.com`. See `docs/research/google-oauth-e2e.md`.

With `E2E_TEST=1`, the backend scores words with `convex/e2eWordOracle.ts` instead of calling Contexto, and skips the `wordDistances` cache so fake and real scores never mix: `wordN` is at distance N, `word0` is the answer, hints return `wordN`, and other plain words get a stable distance of 1000 or more. Any deployment with `E2E_TEST=1`, including your dev deployment, plays with fake distances.

> **Do not set `E2E_TEST` on a production deployment.** It enables password sign-in, shortens guest lifetimes to one hour, and replaces Contexto with the fake word oracle.

#### In CI

The `e2e` job in `.github/workflows/ci.yml` needs no secrets. It creates a throwaway local Convex backend with `CONVEX_AGENT_MODE=anonymous npx convex init`, runs `scripts/setup-e2e-convex-env.mjs` to set `E2E_TEST`, `SITE_URL`, a fresh Convex Auth signing key, and the mock Google issuer, and only then starts `npx convex dev`, whose first push needs those variables. Convex starts in the background while the app builds, since the build only needs the backend's fixed local URL. The build reuses a cached `.next/cache` and skips its type check (`SKIP_BUILD_TYPECHECK=1`), because the `check` job already runs `tsc`. Playwright's headless Chromium uses the runner's preinstalled system libraries, so the job has no apt step. When the job fails, the Playwright report, traces, and Convex log are uploaded as the `playwright-report` artifact.

## Code quality

| Check      | Command                | Runs in        |
| ---------- | ---------------------- | -------------- |
| Lint       | `bun run lint`         | pre-commit, CI |
| Formatting | `bun run format:check` | pre-commit, CI |
| Types      | `bun run typecheck`    | CI             |
| Tests      | `bun run test`         | CI             |

Linting uses [oxlint](https://oxc.rs/docs/guide/usage/linter) (`.oxlintrc.json`) and formatting uses [oxfmt](https://oxc.rs/docs/guide/usage/formatter) (`.oxfmtrc.json`). Run `bun run format` to fix formatting. oxlint loads `@convex-dev/eslint-plugin` as a JS plugin for files under `convex/`. Before changing Convex code, read `convex/_generated/ai/guidelines.md`.

## CI

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`. It installs dependencies with Bun and runs lint, format check, typecheck, and tests.

The Playwright specs are split across two runners (`e2e-shard`), each with its own backend and its own `playwright-report-<shard>` artifact on failure. The required `e2e` check passes only when both shards do, so the number of shards can change without editing the ruleset.

## Deployment

Merging to `main` does not deploy. [release-please](https://github.com/googleapis/release-please) (`.github/workflows/release-please.yml`) keeps a `chore(main): release X.Y.Z` PR open that collects every merged commit into `CHANGELOG.md` and bumps the version in `package.json`. To ship, merge the release PR: it tags `vX.Y.Z`, publishes a GitHub Release, and runs `.github/workflows/deploy.yml` on the tag. The deploy job uses the `Production` environment, so it waits until a required reviewer approves it in the Actions tab. Deploy runs `convex deploy`, then `vercel deploy --prod`, so the new frontend never goes live against old functions. To redeploy or roll back, run the Deploy workflow from `main` with an earlier tag. It only accepts `vX.Y.Z` tags on `main`. See [ADR 0003](adr/0003-batched-releases.md).

Commit types decide the version bump: `fix` bumps the patch and `feat` the minor, and before 1.0 a breaking change bumps the minor too. Only `feat`, `fix`, `perf`, `revert`, `deps`, and `build` commits appear in the changelog. Dependabot commits as `deps: …`, which lists its bumps under Dependencies; use `build` for other build and tooling changes.

Repository secrets: `CONVEX_DEPLOY_KEY` (production deploy key), `VERCEL_TOKEN`, and `RELEASE_PLEASE_TOKEN`, a fine-grained PAT with read and write access to contents and pull requests on this repo. release-please needs a PAT because a PR opened with `GITHUB_TOKEN` doesn't trigger CI, and the release PR needs its required checks. Repository variables: `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`, from `.vercel/project.json` after `vercel link`.

**Convex:** set `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, and the Convex Auth keys on the production deployment in the Convex dashboard.

**Frontend:** Vercel. `vercel.json` turns off Git deployments for every branch, so the Deploy workflow is the only way anything reaches Vercel. A preview skipped by Vercel's Ignored Build Step would still count toward the Hobby plan's 100 deployments a day, so PR previews are deployed from Actions too (see below). Set `NEXT_PUBLIC_CONVEX_URL` to the production Convex URL in Vercel's environment variables, for Production only. Each Vercel deployment ID becomes the app version, and open tabs are prompted to refresh when a new one goes live.

**Sentry:** source maps upload during `next build` when a Sentry auth token is available in the build environment.

**PostHog:** set `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` in Vercel's environment variables for production and preview. On the production Convex deployment, set `POSTHOG_PROJECT_TOKEN` to the project token and `POSTHOG_ENVIRONMENT` to `production`; `convex deploy` fails without `POSTHOG_PROJECT_TOKEN`, so dev and e2e deployments use the value `disabled`.

### PR previews

Add the `preview` label to a pull request to deploy it. `.github/workflows/preview.yml` runs when the label is added and on every push while it is on, and does nothing for unlabelled PRs, other labels, closed or merged PRs, or PRs from forks. It:

1. Deploys the PR's functions to a Convex preview backend named `pr-<number>`. The backend is reused across pushes, so test accounts survive a push.
2. Deploys a Vercel preview built against that backend, and points the PR's fixed URL, `https://contextus-pr-<number>.vercel.app`, at it.
3. Sets `SITE_URL` (that fixed URL) and `PREVIEW_OAUTH_STATE` on the Convex preview.
4. Posts the fixed URL in one PR comment, which it edits on later runs.

Use the fixed URL, not a deployment's own URL. Sign-in returns to `SITE_URL`, and the auth cookies only go back to the host that set them, so signing in on any other host fails.

The job runs the PR's code with deploy secrets, so read the diff before labelling.

Google sign-in works on a preview, with a separate Google OAuth client. Google can only redirect to a registered URI, so the preview sends it to production's `/api/preview-oauth/callback/google` (`convex/http.ts`), which redirects on to the preview backend named in the signed OAuth `state`. CI signs that state with `scripts/sign-preview-state.mjs`. The preview-side overrides are in `convex/lib/previewGoogle.ts`. See [ADR 0004](adr/0004-label-gated-previews.md).

Previews are real deployments: Contexto scores words, Guests last 30 days, and both the browser and Convex report to PostHog tagged `preview`.

Removing the `preview` label, or closing or merging the PR, deletes the Convex backend with its data and every Vercel deployment made for the PR, along with its fixed URL. Adding the label again deploys to a new, empty backend. If a close didn't run the workflow, run **Preview** by hand from the Actions tab with the PR number. Convex also deletes a preview backend 5 days after it is created, even on an open PR; the next push creates a new one.

Configuration, all set once by hand:

| Where                                 | Name                                                     | Notes                                                                                |
| ------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| GitHub secrets                        | `CONVEX_PREVIEW_DEPLOY_KEY`                              | A Convex preview deploy key                                                          |
| GitHub secrets, production Convex env | `PREVIEW_OAUTH_STATE_SECRET`                             | The same value in both. Never in the preview defaults                                |
| Convex default env vars (Preview)     | `PREVIEW_OAUTH_CALLBACK_URL`                             | `https://<production>.convex.site/api/preview-oauth/callback/google`                 |
| Convex default env vars (Preview)     | `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`                   | The preview OAuth client, whose only redirect URI is the URL above                   |
| Convex default env vars (Preview)     | `JWT_PRIVATE_KEY`, `JWKS`                                | A pair generated for previews, not production's                                      |
| Convex default env vars (Preview)     | `POSTHOG_PROJECT_TOKEN`, `POSTHOG_ENVIRONMENT`           | The project token and `preview`                                                      |
| Vercel env vars (Preview)             | `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `SENTRY_AUTH_TOKEN` | `NEXT_PUBLIC_CONVEX_URL` has no Preview value, so a preview can't reach production's |

`PREVIEW_OAUTH_CALLBACK_URL` and `PREVIEW_OAUTH_STATE` must never be set on the production deployment: real sign-ins would be sent through the forwarder.

## Contributing

- **Issues:** use [GitHub Issues](https://github.com/chrisgocode/contextus/issues). Triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.
- **Commits:** follow [Conventional Commits](https://www.conventionalcommits.org) (`feat`, `fix`, `docs`, `test`, `refactor`, `chore`, …). Subjects can be at most 88 characters. The Husky `commit-msg` hook enforces both.
- **Pull requests:** fill in the [PR template](../.github/pull_request_template.md). Include test commands you ran, screenshots for UI changes, and notes on any schema or env var changes.
- **Schema changes:** Convex validates existing data against the new schema on deploy. Breaking changes need a migration.
- **Domain docs:** architecture decisions go in `docs/adr/`.
