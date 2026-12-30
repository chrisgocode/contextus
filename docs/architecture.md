# Architecture

Contextus is a Next.js frontend backed by Convex. All game state lives in Convex, and clients subscribe to it with `useQuery`, so changes reach every player in a room without custom sockets. The Next.js app mostly renders UI. Game logic runs in Convex functions under `convex/`.

## Overview

```mermaid
flowchart LR
  Browser["Browser (Next.js app)"] -- "queries / mutations / actions" --> Convex
  Convex -- "live query updates" --> Browser
  Convex -- "HTTP from actions" --> Contexto["api.contexto.me"]
  Crons["Convex crons"] --> Convex
```

- **Queries** read state and push updates to subscribed clients.
- **Mutations** make atomic writes: joining rooms, starting games, recording guesses.
- **Actions** call the Contexto API. They never write to the database directly. They pass results to internal mutations, which apply them atomically.

## Module map

### Convex (`convex/`)

| File               | Responsibility                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| `schema.ts`        | All tables and indexes                                                                           |
| `auth.ts`          | Convex Auth with anonymous (guest) and Google providers, guest-to-account merge on sign-in       |
| `access.ts`        | Auth guards: `requireUser`, `requireRegisteredUser`, `requireMemberByGame`, `requireHostByRoom`… |
| `rooms.ts`         | Create, join, leave, end, play again, and list rooms                                             |
| `games.ts`         | Start a game, read active and finished games, record per-user history                            |
| `guesses.ts`       | `submit` action: the guess pipeline (below)                                                      |
| `turns.ts`         | `performTurn`: guesses, hints and give-ups. `_apply` is the only mutation that changes a game    |
| `wordOracle.ts`    | Distances, tips and answers for a puzzle, with cached distances and unknown words in front       |
| `contexto.ts`      | Plain functions calling Contexto's `game`, `tip`, and `giveup` endpoints                         |
| `e2eWordOracle.ts` | Deterministic stand-in for Contexto, used instead of it when `E2E_TEST=1`                        |
| `hints.ts`         | Host hint action and hint execution                                                              |
| `giveup.ts`        | Host give-up action and give-up execution                                                        |
| `requests.ts`      | Non-host hint and give-up requests: create, deny, approve                                        |
| `friends.ts`       | Friend requests, unfriending, Invites, Friend status and suggestions, friends panel overview     |
| `presence.ts`      | Who has the app or a room open: connect, renew, disconnect (below)                               |
| `achievements.ts`  | Profile achievement listing                                                                      |
| `users.ts`         | Profiles, usernames, avatar upload, activity graph, guest account prompt, Appear offline         |
| `cleanup.ts`       | Host migration, idle-room shutdown, expired-guest anonymization                                  |
| `crons.ts`         | Schedules the cleanup jobs                                                                       |
| `e2eCleanup.ts`    | Purges Playwright test accounts (internal; only usable when `E2E_TEST=1`)                        |

Pure logic lives in `convex/lib/` so it can be unit tested without a database. This includes the guess decision logic (`gameTransitions.ts`), achievement rules, hint targeting (`hint.ts`), room codes, and usernames.

### Next.js (`app/`)

| Route                                              | Purpose                                                                      |
| -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `/`                                                | Home: create or join a room, your rooms, recent groups, friends              |
| `/r/[code]`                                        | Room. State machine: lobby → in-progress → ended                             |
| `/user/[username]`                                 | Public profile: activity graph and achievements                              |
| `/how-to-play`                                     | Static rules page                                                            |
| `/word-games-with-friends`, `/games-like-contexto` | Search guides                                                                |
| `/join`                                            | Target of the home join form before the page hydrates; redirects to the room |
| `/privacy`                                         | Analytics and error-reporting notice                                         |
| `/signin`                                          | Google sign-in                                                               |
| `/api/version`                                     | Current build ID. `NewVersionNotifier` uses it to prompt a refresh           |

A page load of `/r/[code]` carries the Room in its HTML, so it is on screen before the JavaScript has loaded. The route's layout reads it from Convex without holding up the first byte (`load-server-room.ts`): the join prompt for a signed-out visitor, or the Room, its Game and the guess log for a member. The page shows that until its live queries first answer, and never again after (`useUntilLive`). If they haven't answered after ten seconds, it goes back to the skeleton rather than pass off an old Room as a live one. Everyone else, and any page load where Convex is slow or fails, gets the skeleton and waits for the live queries, and so do client-side navigations.

## Data model

| Table                                                                 | Holds                                                                            |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `users` + `auth*`                                                     | Accounts (Convex Auth). Guests have `isAnonymous: true` and a `guestExpiresAt`   |
| `guestMerges`                                                         | Progress of a guest-to-account merge, deleted with the guest                     |
| `rooms`                                                               | Room code, host, `active` / `ended`                                              |
| `roomMembers`                                                         | Who has joined which room                                                        |
| `roomActivity`                                                        | Last activity time per room (split out to limit write contention on `rooms`)     |
| `games`                                                               | One Contexto puzzle played in a room: `in_progress` / `won` / `given_up`         |
| `gameGuesses`                                                         | Every accepted guess or hint: lemma, distance, who, source, and running totals   |
| `wordDistances`                                                       | Global cache of `(contextoGameId, lemma) → distance`, shared by all rooms        |
| `unknownWords`                                                        | Words Contexto rejected for a puzzle, kept for a week so they aren't asked again |
| `pendingRequests`                                                     | Hint and give-up requests from non-hosts                                         |
| `userGameHistory`                                                     | Per-user first play, first attempt, and first solve for each Contexto puzzle     |
| `gamePlayerStats`                                                     | Per-user, per-game stats used by achievements                                    |
| `userAchievements`, `userAchievementProgress`, `userAchievementStats` | Unlocked achievements, progress counters, and lifetime guess color totals        |
| `friendships`                                                         | One row per pair of users: a pending Friend request or a friendship              |
| `presenceSessions`, `presenceLeases`                                  | Open tabs by place (a room, or the app), and when each tab's lease runs out      |
| `invites`                                                             | Open Invites, one per Room and recipient, deleted when they end                  |
| `userSolveDays`                                                       | Local calendar days on which each user was credited with a solve (streaks)       |

## Guess pipeline

`guesses.submit` is an action because it may need to call Contexto:

1. **Normalize** the input word.
2. **`_lookUp`** reads the game and looks up `wordDistances` for this puzzle. A cache hit skips the network call and goes straight to step 4.
3. **On a cache miss**, `_admitGuess` checks that the caller can play and charges the guess rate limit, and then `contexto.ts` calls the API. The answer is cached before the guess is applied, including that a word is unknown. If Contexto maps the input to a different lemma (for example, a plural to its singular), the mapping is cached so the next lookup of that input also hits.
4. **`_apply`** runs as one mutation. It authorizes the caller, checks the game is still in progress, rejects duplicates (one guess per lemma per game), writes the guess, detects a win, updates room activity and history, and evaluates achievements.
5. The action returns the rank, the win flag, and any newly unlocked achievements. The client shows these as toasts.

Hints and give-ups go through the same `_apply` mutation, so every path that changes game state enforces the same rules.

### The guess log

Convex bills every byte a function reads, so nothing on the guess path may read the whole game.

- Each `gameGuesses` row carries running `totals` (count, best distance, colors), so the newest row answers any question about the game so far. A finished game keeps a copy in `games.totals`.
- Browsers subscribe to `guesses.latest`, which returns only the newest row, and append it to the log they already hold. `guesses.since` loads the log on arrival and fills any gap. `useGuessLog` (`app/(app)/r/[code]/_components/guess-log.ts`) does this.
- A word that is already a lemma in that log is answered in the browser (`loggedLemma`), so the server never sees it and records no event for it.
- Rows are append-only while a game is played. The exception is a guest merge, which rewrites who guessed and bumps `games.logRevision` so browsers load the log again.
- `guesses.latest` doesn't check membership. Its result is then the same for everyone in the room, so Convex runs it once per guess instead of once per player.

### Hints

The target distance is 299 if the team hasn't guessed within that range yet. Otherwise it is half the team's best distance. `performHint` (`turns.ts`) asks the word oracle for the word at that distance and records it as a guess with `source: "hint"`. If the team already has the second-best word, the hint moves outward one rank at a time until it finds a word nobody has guessed yet.

### Requests

The host calls `hints.hostHint` / `giveup.hostGiveup` directly. Other players call `requests.create`, and the host sees the request in the pending sidebar. `approve` runs the same hint or give-up action with the request ID. The request is closed inside the same mutation that applies the result, so two approvals can't both go through.

## Presence

A tab opens a session when it loads the app and another when it enters a room, renews each every 2.5 minutes, and closes them on the way out (`usePresenceLease`). A tab that dies without closing goes offline when its lease lapses, after 6 minutes. The timings are in `convex/lib/presenceTiming.ts`.

Sessions and leases are separate tables so that a renewal changes nothing a query subscribes to: `presence.online` and Friend status rerun only when someone comes or goes.

## Auth and guests

- Anyone who opens the app without an account signs in anonymously and becomes a guest. Guests can be members of at most three active rooms.
- Guest accounts expire after 30 days (1 hour when `E2E_TEST=1`). An expired guest is anonymized to "Former Guest": private rows are deleted, and rows in shared rooms are kept (see `docs/adr/0002-expired-guest-retention.md`).
- When a guest signs in with Google, their rooms, guesses, requests, wins, history, and achievements move to the Google account in scheduled batches (`lib/guestMerge.ts`, tracked by a `guestMerges` row). The leftover guest user is deleted when the last batch finishes.
- `lib/accountLifecycle.ts` declares, for every table that references `users`, what guest merge, guest expiry, and E2E purge do to its rows. The merge runs one batch phase per table in that order. Per-row merge logic lives in `lib/guestMergeRows.ts`.
- Every registered user gets a generated username (see `lib/usernames.ts`). Users can change it on their profile.

## Profiles

A page load of `/user/[username]` carries the profile in its HTML, read as the viewer may see it (`load-server-profile.ts`). It is on screen before the JavaScript has loaded, and the page shows it until its live queries first answer. When Convex is slow or fails, and for client-side navigations, the skeleton waits for the live queries instead.

## Background jobs

Defined in `crons.ts`:

| Job                   | Interval | What it does                                                                                                                                                                                            |
| --------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| room cleanup          | 5 min    | For each active room: if the host is offline and another member is online, the longest-present online member becomes host. If no one is online and the room has been idle for 30 minutes, the room ends |
| expired guest cleanup | 24 h     | Anonymizes expired guests in batches of 50: deletes their owned rows and auth data, then renames them to "Former Guest" so past games stay intact                                                       |
| unknown word cleanup  | 24 h     | Deletes `unknownWords` rows older than a week, in batches                                                                                                                                               |

## Observability

Sentry is configured for the client, server, and edge runtimes (`instrumentation*.ts`, `sentry.*.config.ts`). Browser events go through the `/monitoring` tunnel (`app/monitoring/route.ts`) so ad blockers don't drop them; it forwards only envelopes for our DSN, without the session cookies. Server and edge events omit request cookies (`dataCollection: { cookies: false }`).

PostHog records browser pageviews (`instrumentation-client.ts`) and identifies each player by Convex user ID with an `is_guest` flag, resetting on sign-out (`components/PostHogIdentity.tsx`). Like Sentry, it loads once the page is idle and only on production and preview Vercel deployments, and its events go through the `/ingest` proxy route (`app/ingest/[...path]/route.ts`), which forwards only the headers PostHog needs so session cookies never leave the app. Events carry a `deployment_environment` property so previews can be filtered out.

Convex functions record server-side domain events through `track` (`convex/analytics.ts`), which schedules sends via the `@posthog/convex` component so analytics never blocks or fails a mutation. It is a no-op unless `POSTHOG_ENVIRONMENT` is `production` or `preview`.
