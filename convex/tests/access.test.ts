import { describe, expect, test, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  requireHostByGame,
  requireHostByRoom,
  requireMemberByGame,
  tryMemberByGame,
  tryMemberByRoom,
} from "../access";
import { asUser, seedUser, setupTest } from "../testHelpers.test";

type Setup = {
  t: ReturnType<typeof setupTest>;
  host: Id<"users">;
  member: Id<"users">;
  outsider: Id<"users">;
  roomId: Id<"rooms">;
  gameId: Id<"games">;
};

async function seedRoomWithGame(): Promise<Setup> {
  const t = setupTest();
  const host = await seedUser(t, { name: "Host" });
  const member = await seedUser(t, { name: "Member" });
  const outsider = await seedUser(t, { name: "Outsider" });
  const { roomId, gameId } = await t.run(async (ctx) => {
    const now = Date.now();
    const roomId = await ctx.db.insert("rooms", {
      code: "ABC123",
      hostUserId: host,
      status: "active",
    });
    await ctx.db.insert("roomMembers", { roomId, userId: host, joinedAt: now });
    await ctx.db.insert("roomMembers", {
      roomId,
      userId: member,
      joinedAt: now,
    });
    const gameId = await ctx.db.insert("games", {
      roomId,
      contextoGameId: 42,
      status: "in_progress",
      startedAt: now,
    });
    return { roomId, gameId };
  });
  return { t, host, member, outsider, roomId, gameId };
}

describe("requireMemberByGame", () => {
  test("returns {userId, room, game} for member", async () => {
    const s = await seedRoomWithGame();
    const result = await asUser(s.t, s.member).run((ctx) =>
      requireMemberByGame(ctx, { gameId: s.gameId }),
    );
    expect(result.userId).toBe(s.member);
    expect(result.room._id).toBe(s.roomId);
    expect(result.game._id).toBe(s.gameId);
  });

  test("throws ConvexError when unauthenticated", async () => {
    const s = await seedRoomWithGame();
    await expect(
      s.t.run((ctx) => requireMemberByGame(ctx, { gameId: s.gameId })),
    ).rejects.toMatchObject({ data: { code: "notAuthenticated" } });
  });

  test("throws when not a member", async () => {
    const s = await seedRoomWithGame();
    await expect(
      asUser(s.t, s.outsider).run((ctx) =>
        requireMemberByGame(ctx, { gameId: s.gameId }),
      ),
    ).rejects.toMatchObject({ data: { code: "notMember" } });
  });

  test("throws when game does not exist", async () => {
    const s = await seedRoomWithGame();
    await s.t.run((ctx) => ctx.db.delete("games", s.gameId));
    await expect(
      asUser(s.t, s.member).run((ctx) =>
        requireMemberByGame(ctx, { gameId: s.gameId }),
      ),
    ).rejects.toMatchObject({ data: { code: "gameNotFound" } });
  });
});

describe("tryMemberByGame", () => {
  test("returns payload for member", async () => {
    const s = await seedRoomWithGame();
    const r = await asUser(s.t, s.member).run((ctx) =>
      tryMemberByGame(ctx, { gameId: s.gameId }),
    );
    expect(r).not.toBeNull();
    expect(r?.game._id).toBe(s.gameId);
  });

  test("returns null for non-member", async () => {
    const s = await seedRoomWithGame();
    const r = await asUser(s.t, s.outsider).run((ctx) =>
      tryMemberByGame(ctx, { gameId: s.gameId }),
    );
    expect(r).toBeNull();
  });

  test("returns null when unauthenticated", async () => {
    const s = await seedRoomWithGame();
    const r = await s.t.run((ctx) =>
      tryMemberByGame(ctx, { gameId: s.gameId }),
    );
    expect(r).toBeNull();
  });

  test("returns null when game does not exist", async () => {
    const s = await seedRoomWithGame();
    await s.t.run((ctx) => ctx.db.delete("games", s.gameId));
    const r = await asUser(s.t, s.member).run((ctx) =>
      tryMemberByGame(ctx, { gameId: s.gameId }),
    );
    expect(r).toBeNull();
  });
});

describe("tryMemberByRoom", () => {
  test("returns payload for member, null for non-member", async () => {
    const s = await seedRoomWithGame();
    const ok = await asUser(s.t, s.member).run((ctx) =>
      tryMemberByRoom(ctx, { roomId: s.roomId }),
    );
    expect(ok?.room._id).toBe(s.roomId);
    const no = await asUser(s.t, s.outsider).run((ctx) =>
      tryMemberByRoom(ctx, { roomId: s.roomId }),
    );
    expect(no).toBeNull();
  });
});

describe("requireHostByGame", () => {
  test("returns payload for host", async () => {
    const s = await seedRoomWithGame();
    const r = await asUser(s.t, s.host).run((ctx) =>
      requireHostByGame(ctx, { gameId: s.gameId }),
    );
    expect(r.userId).toBe(s.host);
    expect(r.game._id).toBe(s.gameId);
  });

  test("throws for member who is not host", async () => {
    const s = await seedRoomWithGame();
    await expect(
      asUser(s.t, s.member).run((ctx) =>
        requireHostByGame(ctx, { gameId: s.gameId }),
      ),
    ).rejects.toMatchObject({ data: { code: "hostOnly" } });
  });

  test("throws for outsider", async () => {
    const s = await seedRoomWithGame();
    await expect(
      asUser(s.t, s.outsider).run((ctx) =>
        requireHostByGame(ctx, { gameId: s.gameId }),
      ),
    ).rejects.toMatchObject({ data: { code: "hostOnly" } });
  });
});

describe("requireHostByRoom", () => {
  test("payload for host", async () => {
    const s = await seedRoomWithGame();
    const r = await asUser(s.t, s.host).run((ctx) =>
      requireHostByRoom(ctx, { roomId: s.roomId }),
    );
    expect(r.userId).toBe(s.host);
  });

  test("throws for non-host member", async () => {
    const s = await seedRoomWithGame();
    await expect(
      asUser(s.t, s.member).run((ctx) =>
        requireHostByRoom(ctx, { roomId: s.roomId }),
      ),
    ).rejects.toMatchObject({ data: { code: "hostOnly" } });
  });
});

describe("host checks require a current membership", () => {
  async function removeHostMembership(s: Setup) {
    await s.t.run(async (ctx) => {
      const membership = await ctx.db
        .query("roomMembers")
        .withIndex("by_room_user", (q) =>
          q.eq("roomId", s.roomId).eq("userId", s.host),
        )
        .unique();
      await ctx.db.delete("roomMembers", membership!._id);
    });
  }

  test("require helpers throw for a host without membership", async () => {
    const s = await seedRoomWithGame();
    await removeHostMembership(s);
    await expect(
      asUser(s.t, s.host).run((ctx) =>
        requireHostByRoom(ctx, { roomId: s.roomId }),
      ),
    ).rejects.toMatchObject({ data: { code: "hostOnly" } });
    await expect(
      asUser(s.t, s.host).run((ctx) =>
        requireHostByGame(ctx, { gameId: s.gameId }),
      ),
    ).rejects.toMatchObject({ data: { code: "hostOnly" } });
  });
});

describe("order of checks", () => {
  test("signed out is reported before a missing Game or Room", async () => {
    const s = await seedRoomWithGame();
    await s.t.run(async (ctx) => {
      await ctx.db.delete("games", s.gameId);
      await ctx.db.delete("rooms", s.roomId);
    });
    const signedOut = { data: { code: "notAuthenticated" } };
    await expect(
      s.t.run((ctx) => requireMemberByGame(ctx, { gameId: s.gameId })),
    ).rejects.toMatchObject(signedOut);
    await expect(
      s.t.run((ctx) => requireHostByRoom(ctx, { roomId: s.roomId })),
    ).rejects.toMatchObject(signedOut);
  });

  test("a missing Room is reported before a missing membership", async () => {
    const s = await seedRoomWithGame();
    await s.t.run((ctx) => ctx.db.delete("rooms", s.roomId));
    const outsider = asUser(s.t, s.outsider);
    await expect(
      outsider.run((ctx) => requireMemberByGame(ctx, { gameId: s.gameId })),
    ).rejects.toMatchObject({ data: { code: "roomNotFound" } });
    await expect(
      outsider.run((ctx) => tryMemberByRoom(ctx, { roomId: s.roomId })),
    ).resolves.toBeNull();
  });
});

describe("reads that don't wait for the session", () => {
  // The tables `check` starts reading before it first waits for anything, and
  // so before the session can have come back.
  async function readsBeforeWaiting(
    ctx: MutationCtx,
    check: () => Promise<unknown>,
  ) {
    const get = vi.spyOn(ctx.db, "get");
    const checked = check();
    const started = get.mock.calls.map(([table]) => String(table));
    await checked;
    return started;
  }

  test("the Game", async () => {
    const s = await seedRoomWithGame();
    const started = await asUser(s.t, s.member).run((ctx) =>
      readsBeforeWaiting(ctx, () =>
        requireMemberByGame(ctx, { gameId: s.gameId }),
      ),
    );
    expect(started).toEqual(["games"]);
  });

  test("the Room", async () => {
    const s = await seedRoomWithGame();
    const started = await asUser(s.t, s.member).run((ctx) =>
      readsBeforeWaiting(ctx, () => tryMemberByRoom(ctx, { roomId: s.roomId })),
    );
    expect(started).toEqual(["rooms"]);
  });
});
