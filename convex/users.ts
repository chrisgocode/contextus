import { getAuthSessionId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUserId, requireRegisteredUser, requireUser } from "./access";
import {
  assertUsernameAvailable,
  ensureUserHasUsername,
  findUserByUsername,
  normalizeUsernameInput,
} from "./lib/usernames";
import { track } from "./analytics";
import { guestPromptDecision } from "./lib/guestEngagement";
import { appError } from "./lib/errors";
import {
  addDays,
  canonicalTimeZone,
  dayKeyIn,
  DEFAULT_TIME_ZONE,
} from "./lib/localTime";
import { MAX_NAME_LENGTH } from "./lib/nameLimits";
import { playerFromUser } from "./lib/player";

const ACTIVITY_DAYS = 365;
// The furthest any time zone is ahead of UTC.
const MAX_UTC_OFFSET_MS = 14 * 60 * 60 * 1000;
const DEFAULT_BACKFILL_BATCH_SIZE = 50;
const MAX_BACKFILL_BATCH_SIZE = 100;
// Every room member downloads each avatar, so keep them small and raster-only
// (SVG can carry script).
const MAX_AVATAR_BYTES = 1024 * 1024;
const AVATAR_CONTENT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

export const getUser = query({
  args: { userId: v.optional(v.id("users")) },
  handler: async (ctx, { userId }) => {
    const currentUserId = await getCurrentUserId(ctx);
    if (currentUserId === null) return null;
    const requestedUserId = userId ?? currentUserId;
    const user = await ctx.db.get("users", requestedUserId);
    if (user === null) return null;
    const player = await playerFromUser(ctx, user._id, user);

    return {
      _id: user._id,
      player,
      name: user.name ?? null,
      email: requestedUserId === currentUserId ? (user.email ?? null) : null,
      username: user.username ?? null,
      displayUsername: user.displayUsername ?? null,
      image: player.image,
      isAnonymous: user.isAnonymous === true,
      isCurrentUser: requestedUserId === currentUserId,
    };
  },
});

// The session in the caller's access token once it no longer signs them in,
// so the client can treat them as signed out. Their token outlives a deleted
// session by up to an hour.
export const staleSession = query({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) => {
    const sessionId = await getAuthSessionId(ctx);
    if (sessionId === null) return null;
    return (await getCurrentUserId(ctx)) === null ? sessionId : null;
  },
});

export const getByUsername = query({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const user = await findUserByUsername(ctx, username);
    if (user === null) return null;

    const currentUserId = await getCurrentUserId(ctx);
    const isCurrentUser = currentUserId === user._id;
    const player = await playerFromUser(ctx, user._id, user);

    return {
      _id: user._id,
      player,
      name: user.name ?? null,
      username: user.username ?? null,
      displayUsername: user.displayUsername ?? null,
      image: player.image,
      isAnonymous: user.isAnonymous === true,
      isCurrentUser,
      email: isCurrentUser ? (user.email ?? null) : null,
    };
  },
});

export const getGuestAccountPrompt = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getCurrentUserId(ctx);
    if (userId === null) return null;
    const user = await ctx.db.get("users", userId);
    const decision = guestPromptDecision(user);
    if (decision.phase !== "due") return null;
    return {
      completedGames: decision.milestone,
      messageIndex: decision.messageIndex,
    };
  },
});

export const dismissGuestAccountPrompt = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUser(ctx);
    const user = await ctx.db.get("users", userId);
    const decision = guestPromptDecision(user);
    if (decision.phase === "due") {
      await ctx.db.patch("users", userId, {
        guestPromptedGames: decision.milestone,
      });
    }
    return null;
  },
});

// Records the caller's IANA time zone. Unknown zones are ignored.
export const setTimeZone = mutation({
  args: { timeZone: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);
    const timeZone = canonicalTimeZone(args.timeZone);
    if (timeZone === null) return null;
    const user = await ctx.db.get("users", userId);
    if (user !== null && user.timeZone !== timeZone) {
      await ctx.db.patch("users", userId, { timeZone });
    }
    return null;
  },
});

export const setAppearOffline = mutation({
  args: { appearOffline: v.boolean() },
  handler: async (ctx, { appearOffline }) => {
    const userId = await requireRegisteredUser(ctx);
    await ctx.db.patch("users", userId, { appearOffline });
    await track(ctx, userId, {
      name: "appear_offline_changed",
      properties: { appear_offline: appearOffline },
    });
    return null;
  },
});

export const generateProfileImageUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireRegisteredUser(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const updateProfile = mutation({
  args: {
    name: v.string(),
    username: v.string(),
    avatarStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const currentUserId = await requireRegisteredUser(ctx);
    const name = args.name.trim();
    if (name.length === 0) {
      throw new ConvexError("Name is required.");
    }
    const user = await ctx.db.get("users", currentUserId);
    // The form sends the name with every save, so an account whose name is
    // already longer can still change its username or avatar.
    if (name.length > MAX_NAME_LENGTH && name !== user?.name?.trim()) {
      throw appError("nameTooLong");
    }

    const normalizedUsername = normalizeUsernameInput(args.username);
    await assertUsernameAvailable(
      ctx,
      normalizedUsername.username,
      currentUserId,
    );

    const previousAvatarId = user?.avatarStorageId;
    const avatarStorageId =
      args.avatarStorageId === previousAvatarId
        ? undefined
        : args.avatarStorageId;
    if (avatarStorageId !== undefined) {
      const storedFile = await ctx.db.system.get("_storage", avatarStorageId);
      // Storage doesn't record who uploaded a file, so the best ownership
      // check is that no other user already uses it as their avatar.
      const claimedBy = await ctx.db
        .query("users")
        .withIndex("by_avatarStorageId", (q) =>
          q.eq("avatarStorageId", avatarStorageId),
        )
        .first();
      if (storedFile === null || claimedBy !== null) {
        throw new ConvexError("Uploaded profile image was not found.");
      }
      if (storedFile.size > MAX_AVATAR_BYTES) {
        throw appError("profileImageTooLarge");
      }
      if (!AVATAR_CONTENT_TYPES.has(storedFile.contentType ?? "")) {
        throw appError("profileImageType");
      }
      if (previousAvatarId !== undefined) {
        // Users could share a file before the check above existed.
        const previousUsers = await ctx.db
          .query("users")
          .withIndex("by_avatarStorageId", (q) =>
            q.eq("avatarStorageId", previousAvatarId),
          )
          .take(2);
        if (previousUsers.every(({ _id }) => _id === currentUserId)) {
          await ctx.storage.delete(previousAvatarId);
        }
      }
    }

    await ctx.db.patch("users", currentUserId, {
      name,
      ...normalizedUsername,
      ...(avatarStorageId === undefined ? {} : { avatarStorageId }),
    });
    return null;
  },
});

export const backfillMissingUsernames = internalMutation({
  args: { batchSize: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const batchSize = Math.min(
      Math.max(args.batchSize ?? DEFAULT_BACKFILL_BATCH_SIZE, 1),
      MAX_BACKFILL_BATCH_SIZE,
    );
    const users = await ctx.db
      .query("users")
      .withIndex("by_username", (q) => q.eq("username", undefined))
      .take(batchSize);

    let updated = 0;
    for (const user of users) {
      const result = await ensureUserHasUsername(ctx, user._id);
      if (result !== null) updated++;
    }

    return {
      updated,
      hasMore: users.length === batchSize,
    };
  },
});

export const getActivityGraph = query({
  args: {
    userId: v.optional(v.id("users")),
    username: v.optional(v.string()),
  },
  handler: async (ctx, { userId, username }) => {
    const requestedUserId =
      username === undefined
        ? (userId ?? (await getCurrentUserId(ctx)))
        : (await findUserByUsername(ctx, username))?._id;
    if (requestedUserId === undefined || requestedUserId === null) {
      return null;
    }
    const user = await ctx.db.get("users", requestedUserId);
    if (user === null) return null;

    // Days are the player's own, like their Solve days (see ADR 0001).
    const dayKey = dayKeyIn(user.timeZone ?? DEFAULT_TIME_ZONE);
    const firstDay = addDays(dayKey(Date.now()), 1 - ACTIVITY_DAYS);

    // Newest first, so the cap drops the oldest days. The range starts early
    // enough for any time zone, and days before the first are skipped below.
    const rows = await ctx.db
      .query("userGameHistory")
      .withIndex("by_user_and_firstPlayedAt", (q) =>
        q
          .eq("userId", requestedUserId)
          .gte(
            "firstPlayedAt",
            Date.parse(`${firstDay}T00:00:00Z`) - MAX_UTC_OFFSET_MS,
          ),
      )
      .order("desc")
      .take(1000);

    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = dayKey(row.firstPlayedAt);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    const days = Array.from({ length: ACTIVITY_DAYS }, (_, i) => {
      const date = addDays(firstDay, i);
      const count = counts.get(date) ?? 0;
      return {
        date,
        count,
        level: Math.min(count, 4),
      };
    });

    return {
      days,
      totalCount: days.reduce((total, day) => total + day.count, 0),
    };
  },
});
