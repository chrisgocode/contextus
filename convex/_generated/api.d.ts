/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as achievements from "../achievements.js";
import type * as analytics from "../analytics.js";
import type * as auth from "../auth.js";
import type * as cleanup from "../cleanup.js";
import type * as contexto from "../contexto.js";
import type * as crons from "../crons.js";
import type * as e2eCleanup from "../e2eCleanup.js";
import type * as e2eWordOracle from "../e2eWordOracle.js";
import type * as friends from "../friends.js";
import type * as games from "../games.js";
import type * as giveup from "../giveup.js";
import type * as guesses from "../guesses.js";
import type * as guestMerge from "../guestMerge.js";
import type * as hints from "../hints.js";
import type * as http from "../http.js";
import type * as lib_accountLifecycle from "../lib/accountLifecycle.js";
import type * as lib_achievementDefinitions from "../lib/achievementDefinitions.js";
import type * as lib_achievementRules from "../lib/achievementRules.js";
import type * as lib_achievementTransitions from "../lib/achievementTransitions.js";
import type * as lib_achievements from "../lib/achievements.js";
import type * as lib_code from "../lib/code.js";
import type * as lib_dates from "../lib/dates.js";
import type * as lib_distanceColor from "../lib/distanceColor.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_friendStatus from "../lib/friendStatus.js";
import type * as lib_friendship from "../lib/friendship.js";
import type * as lib_gameTransitions from "../lib/gameTransitions.js";
import type * as lib_guessLog from "../lib/guessLog.js";
import type * as lib_guessTotals from "../lib/guessTotals.js";
import type * as lib_guestEngagement from "../lib/guestEngagement.js";
import type * as lib_guestLifecycle from "../lib/guestLifecycle.js";
import type * as lib_guestMerge from "../lib/guestMerge.js";
import type * as lib_guestMergeRows from "../lib/guestMergeRows.js";
import type * as lib_hint from "../lib/hint.js";
import type * as lib_inviteLimits from "../lib/inviteLimits.js";
import type * as lib_invites from "../lib/invites.js";
import type * as lib_localTime from "../lib/localTime.js";
import type * as lib_pendingRequests from "../lib/pendingRequests.js";
import type * as lib_player from "../lib/player.js";
import type * as lib_playerGameStats from "../lib/playerGameStats.js";
import type * as lib_playerHistory from "../lib/playerHistory.js";
import type * as lib_presence from "../lib/presence.js";
import type * as lib_presenceTiming from "../lib/presenceTiming.js";
import type * as lib_previewGoogle from "../lib/previewGoogle.js";
import type * as lib_previewOAuth from "../lib/previewOAuth.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_roomMembership from "../lib/roomMembership.js";
import type * as lib_usernames from "../lib/usernames.js";
import type * as lib_words from "../lib/words.js";
import type * as posthog from "../posthog.js";
import type * as presence from "../presence.js";
import type * as requests from "../requests.js";
import type * as rooms from "../rooms.js";
import type * as turns from "../turns.js";
import type * as users from "../users.js";
import type * as wordOracle from "../wordOracle.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  achievements: typeof achievements;
  analytics: typeof analytics;
  auth: typeof auth;
  cleanup: typeof cleanup;
  contexto: typeof contexto;
  crons: typeof crons;
  e2eCleanup: typeof e2eCleanup;
  e2eWordOracle: typeof e2eWordOracle;
  friends: typeof friends;
  games: typeof games;
  giveup: typeof giveup;
  guesses: typeof guesses;
  guestMerge: typeof guestMerge;
  hints: typeof hints;
  http: typeof http;
  "lib/accountLifecycle": typeof lib_accountLifecycle;
  "lib/achievementDefinitions": typeof lib_achievementDefinitions;
  "lib/achievementRules": typeof lib_achievementRules;
  "lib/achievementTransitions": typeof lib_achievementTransitions;
  "lib/achievements": typeof lib_achievements;
  "lib/code": typeof lib_code;
  "lib/dates": typeof lib_dates;
  "lib/distanceColor": typeof lib_distanceColor;
  "lib/errors": typeof lib_errors;
  "lib/friendStatus": typeof lib_friendStatus;
  "lib/friendship": typeof lib_friendship;
  "lib/gameTransitions": typeof lib_gameTransitions;
  "lib/guessLog": typeof lib_guessLog;
  "lib/guessTotals": typeof lib_guessTotals;
  "lib/guestEngagement": typeof lib_guestEngagement;
  "lib/guestLifecycle": typeof lib_guestLifecycle;
  "lib/guestMerge": typeof lib_guestMerge;
  "lib/guestMergeRows": typeof lib_guestMergeRows;
  "lib/hint": typeof lib_hint;
  "lib/inviteLimits": typeof lib_inviteLimits;
  "lib/invites": typeof lib_invites;
  "lib/localTime": typeof lib_localTime;
  "lib/pendingRequests": typeof lib_pendingRequests;
  "lib/player": typeof lib_player;
  "lib/playerGameStats": typeof lib_playerGameStats;
  "lib/playerHistory": typeof lib_playerHistory;
  "lib/presence": typeof lib_presence;
  "lib/presenceTiming": typeof lib_presenceTiming;
  "lib/previewGoogle": typeof lib_previewGoogle;
  "lib/previewOAuth": typeof lib_previewOAuth;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/roomMembership": typeof lib_roomMembership;
  "lib/usernames": typeof lib_usernames;
  "lib/words": typeof lib_words;
  posthog: typeof posthog;
  presence: typeof presence;
  requests: typeof requests;
  rooms: typeof rooms;
  turns: typeof turns;
  users: typeof users;
  wordOracle: typeof wordOracle;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  posthog: import("@posthog/convex/events-only/_generated/component.js").ComponentApi<"posthog">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
