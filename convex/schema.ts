import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { guessTotals } from "./lib/guessTotals";

const playerGameStats = {
  realGuessCount: v.number(),
  bestDistance: v.number(),
  lastDistance: v.number(),
  noBacktrackingSoFar: v.boolean(),
  updatedAt: v.number(),
};

export default defineSchema({
  users: defineTable({
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    username: v.optional(v.string()),
    displayUsername: v.optional(v.string()),
    avatarStorageId: v.optional(v.id("_storage")),
    guestCompletedGames: v.optional(v.number()),
    guestPromptedGames: v.optional(v.number()),
    guestExpiresAt: v.optional(v.number()),
    guestCleanupStarted: v.optional(v.boolean()),
    // IANA time zone reported by the client, for local-time achievements.
    timeZone: v.optional(v.string()),
    appearOffline: v.optional(v.boolean()),
  })
    .index("email", ["email"])
    .index("phone", ["phone"])
    .index("by_username", ["username"])
    .index("by_avatarStorageId", ["avatarStorageId"])
    .index("by_is_anonymous_and_guest_expires_at", [
      "isAnonymous",
      "guestExpiresAt",
    ]),

  authSessions: defineTable({
    userId: v.id("users"),
    expirationTime: v.number(),
  }).index("userId", ["userId"]),

  authAccounts: defineTable({
    userId: v.id("users"),
    provider: v.string(),
    providerAccountId: v.string(),
    secret: v.optional(v.string()),
    emailVerified: v.optional(v.string()),
    phoneVerified: v.optional(v.string()),
  })
    .index("userIdAndProvider", ["userId", "provider"])
    .index("providerAndAccountId", ["provider", "providerAccountId"]),

  authRefreshTokens: defineTable({
    sessionId: v.id("authSessions"),
    expirationTime: v.number(),
    firstUsedTime: v.optional(v.number()),
    parentRefreshTokenId: v.optional(v.id("authRefreshTokens")),
  })
    // Required by @convex-dev/auth, which queries this index by name.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("sessionId", ["sessionId"])
    .index("sessionIdAndParentRefreshTokenId", [
      "sessionId",
      "parentRefreshTokenId",
    ]),

  authVerificationCodes: defineTable({
    accountId: v.id("authAccounts"),
    provider: v.string(),
    code: v.string(),
    expirationTime: v.number(),
    verifier: v.optional(v.string()),
    emailVerified: v.optional(v.string()),
    phoneVerified: v.optional(v.string()),
  })
    .index("accountId", ["accountId"])
    .index("code", ["code"]),

  authVerifiers: defineTable({
    sessionId: v.optional(v.id("authSessions")),
    signature: v.optional(v.string()),
  }).index("signature", ["signature"]),

  authRateLimits: defineTable({
    identifier: v.string(),
    lastAttemptTime: v.number(),
    attemptsLeft: v.number(),
  }).index("identifier", ["identifier"]),

  // In-flight guest-to-account merge. Rows are moved in bounded batches
  // outside the sign-in transaction; the row is deleted once the guest is.
  guestMerges: defineTable({
    guestUserId: v.id("users"),
    targetUserId: v.id("users"),
    phase: v.union(
      v.literal("hostedRooms"),
      v.literal("memberships"),
      v.literal("guesses"),
      v.literal("requests"),
      v.literal("wins"),
      v.literal("history"),
      v.literal("achievements"),
      v.literal("achievementProgress"),
      v.literal("solveDays"),
      v.literal("gamePlayerStats"),
      v.literal("streak"),
      v.literal("finalize"),
    ),
    // Puzzles both sides solved, so combined uniqueSolves counts them once.
    overlappingSolves: v.number(),
    // Longest-streak scan over the account's solve days, resumed after
    // `streakLastDay`.
    streakLastDay: v.optional(v.string()),
    streakRun: v.number(),
    streakBest: v.number(),
  })
    .index("by_guest_user", ["guestUserId"])
    .index("by_target_user", ["targetUserId"]),

  rooms: defineTable({
    code: v.string(),
    hostUserId: v.id("users"),
    status: v.union(v.literal("active"), v.literal("ended")),
  })
    .index("by_code", ["code"])
    .index("by_status", ["status"])
    .index("by_host_user", ["hostUserId"]),

  roomActivity: defineTable({
    roomId: v.id("rooms"),
    // Guesses only move this forward every few minutes; see
    // `noteGuessActivity`.
    lastActivityAt: v.number(),
  }).index("by_room", ["roomId"]),

  roomMembers: defineTable({
    roomId: v.id("rooms"),
    userId: v.id("users"),
    joinedAt: v.number(),
    active: v.optional(v.boolean()),
  })
    .index("by_room_user", ["roomId", "userId"])
    // Not redundant: listRecentGroups needs memberships in creation order,
    // which by_user_and_active would reorder by `active` first.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_user", ["userId"])
    .index("by_user_and_active", ["userId", "active"]),

  games: defineTable({
    roomId: v.id("rooms"),
    contextoGameId: v.number(),
    status: v.union(
      v.literal("in_progress"),
      v.literal("won"),
      v.literal("given_up"),
    ),
    winnerUserId: v.optional(v.id("users")),
    // No longer written: the guess log carries the count. Still on Games from
    // before it did.
    realGuessCount: v.optional(v.number()),
    // The guess log's final totals, set when the Game ends. Absent on Games
    // that ended before totals existed. Nothing here changes per Guess, so
    // open subscriptions to the Game don't rerun for each one.
    totals: v.optional(guessTotals),
    // Bumped when a merge rewrites who made earlier Guesses, so clients holding
    // a copy of the log load it again.
    logRevision: v.optional(v.number()),
    answerLemma: v.optional(v.string()),
    startedAt: v.number(),
    endedAt: v.optional(v.number()),
  })
    .index("by_room_status", ["roomId", "status"])
    .index("by_room_started", ["roomId", "startedAt"])
    .index("by_winner_user", ["winnerUserId"]),

  // An append-only log; `lib/guessLog.ts` owns appending to it.
  gameGuesses: defineTable({
    gameId: v.id("games"),
    userId: v.id("users"),
    lemma: v.string(),
    distance: v.number(),
    source: v.union(v.literal("guess"), v.literal("hint")),
    createdAt: v.number(),
    // Absent on rows from before totals existed.
    totals: v.optional(guessTotals),
  })
    .index("by_game_lemma", ["gameId", "lemma"])
    .index("by_game_created", ["gameId", "createdAt"])
    .index("by_user", ["userId"]),

  wordDistances: defineTable({
    contextoGameId: v.number(),
    lemma: v.string(),
    distance: v.number(),
    // Set when `lemma` is a raw input Contexto maps to a different lemma.
    // Absent means `lemma` is its own canonical lemma.
    canonicalLemma: v.optional(v.string()),
  }).index("by_game_lemma", ["contextoGameId", "lemma"]),

  // Words Contexto doesn't know for a puzzle, so repeats never reach it again.
  unknownWords: defineTable({
    contextoGameId: v.number(),
    word: v.string(),
    // Contexto's message for the word, shown to the player as-is.
    error: v.string(),
  }).index("by_contextoGameId_and_word", ["contextoGameId", "word"]),

  pendingRequests: defineTable({
    roomId: v.id("rooms"),
    gameId: v.id("games"),
    requesterUserId: v.id("users"),
    type: v.union(v.literal("hint"), v.literal("giveup")),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("denied"),
      // Nobody answered before `expiresAt`.
      v.literal("expired"),
    ),
    createdAt: v.number(),
    // Optional only for requests handled before requests expired.
    expiresAt: v.optional(v.number()),
    // When the Host last started approving it. Expiry waits for that.
    approvalStartedAt: v.optional(v.number()),
    // The Hint an approved hint request produced, so the requester sees it.
    hint: v.optional(v.object({ lemma: v.string(), distance: v.number() })),
  })
    .index("by_game_status", ["gameId", "status"])
    .index("by_game_type_status", ["gameId", "type", "status"])
    .index("by_room_status", ["roomId", "status"])
    // Sorts a requester's requests of one type by `_creationTime`, so
    // latestMine can take the newest whatever its status.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_requester_game_type", ["requesterUserId", "gameId", "type"])
    .index("by_requester_game_type_status", [
      "requesterUserId",
      "gameId",
      "type",
      "status",
    ]),

  userGameHistory: defineTable({
    userId: v.id("users"),
    contextoGameId: v.number(),
    firstPlayedAt: v.number(),
    firstAttemptAt: v.optional(v.number()),
    firstAttemptDistance: v.optional(v.number()),
    firstAttemptGameId: v.optional(v.id("games")),
    firstSolvedAt: v.optional(v.number()),
    firstSolvedGameId: v.optional(v.id("games")),
  })
    .index("by_user_game", ["userId", "contextoGameId"])
    .index("by_user_and_firstPlayedAt", ["userId", "firstPlayedAt"]),

  userAchievements: defineTable({
    userId: v.id("users"),
    achievementId: v.string(),
    unlockedAt: v.number(),
  }).index("by_user_achievement", ["userId", "achievementId"]),

  userAchievementProgress: defineTable({
    userId: v.id("users"),
    achievementId: v.string(),
    current: v.number(),
    target: v.number(),
    hidden: v.boolean(),
    updatedAt: v.number(),
  }).index("by_user_achievement", ["userId", "achievementId"]),

  userAchievementStats: defineTable({
    userId: v.id("users"),
    redGuesses: v.number(),
    yellowGuesses: v.number(),
    greenGuesses: v.number(),
    uniqueSolves: v.number(),
    // Running stats for the Game the user last guessed in. While set, they are
    // newer than that Game's `gamePlayerStats` row; see
    // `lib/playerGameStats.ts`.
    currentGame: v.optional(
      v.object({ gameId: v.id("games"), ...playerGameStats }),
    ),
  }).index("by_user", ["userId"]),

  // One row per local calendar day on which the user was credited with a
  // solve. Streak achievements count consecutive days.
  userSolveDays: defineTable({
    userId: v.id("users"),
    dayKey: v.string(),
  }).index("by_user_and_dayKey", ["userId", "dayKey"]),

  // One row per unordered pair of users: `firstUserId` sorts before
  // `secondUserId`. A declined request stays pending with `declined` set, so
  // the requester still sees it and the recipient no longer does.
  friendships: defineTable({
    firstUserId: v.id("users"),
    secondUserId: v.id("users"),
    requesterUserId: v.id("users"),
    status: v.union(v.literal("pending"), v.literal("friends")),
    declined: v.boolean(),
  })
    .index("by_firstUserId_and_secondUserId", ["firstUserId", "secondUserId"])
    .index("by_firstUserId_and_status_and_declined", [
      "firstUserId",
      "status",
      "declined",
    ])
    .index("by_secondUserId_and_status_and_declined", [
      "secondUserId",
      "status",
      "declined",
    ])
    .index("by_requesterUserId_and_status", ["requesterUserId", "status"]),

  invites: defineTable({
    roomId: v.id("rooms"),
    recipientUserId: v.id("users"),
    // Whoever invited them most recently.
    senderUserId: v.id("users"),
    expiresAt: v.number(),
  })
    .index("by_roomId_and_recipientUserId", ["roomId", "recipientUserId"])
    .index("by_recipientUserId", ["recipientUserId"])
    .index("by_senderUserId_and_recipientUserId", [
      "senderUserId",
      "recipientUserId",
    ]),

  gamePlayerStats: defineTable({
    gameId: v.id("games"),
    userId: v.id("users"),
    ...playerGameStats,
  })
    .index("by_game_user", ["gameId", "userId"])
    .index("by_user", ["userId"]),

  // One row per open tab per place, only while it is online. Rows change when
  // someone comes or goes, never on renewal, so queries that read them stay
  // cached in between. `lib/presence.ts` owns both tables.
  presenceSessions: defineTable({
    userId: v.id("users"),
    // A Room's page, or Contextus being open at all.
    place: v.union(v.literal("app"), v.id("rooms")),
  })
    .index("by_place_and_userId", ["place", "userId"])
    .index("by_userId", ["userId"]),

  // When a session lapses unless its tab renews it. No indexes: tabs hold the
  // id, and each renewal rewrites the row.
  presenceLeases: defineTable({
    sessionId: v.id("presenceSessions"),
    expiresAt: v.number(),
  }),
});
