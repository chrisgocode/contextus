import { afterEach, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { rateLimits } from "../lib/rateLimits";
import { closeRoom, openRoom } from "../lib/roomMembership";
import { asUser, seedUser, setupTest } from "../testHelpers.test";
import { posthog } from "../posthog";

afterEach(() => {
  vi.useRealTimers();
});

test("create requires auth", async () => {
  const t = setupTest();
  await expect(t.mutation(api.rooms.create, {})).rejects.toMatchObject({
    data: { code: "notAuthenticated" },
  });
});

test("creating a Room records one analytics event", async () => {
  vi.stubEnv("POSTHOG_PROJECT_TOKEN", "test-token");
  vi.stubEnv("POSTHOG_ENVIRONMENT", "production");
  const capture = vi.spyOn(posthog, "capture").mockResolvedValue(undefined);
  const t = setupTest();
  const userId = await seedUser(t);

  const { roomId } = await asUser(t, userId).mutation(api.rooms.create, {});

  expect(capture).toHaveBeenCalledOnce();
  expect(capture).toHaveBeenCalledWith(expect.anything(), {
    distinctId: userId,
    event: "room_created",
    properties: {
      room_id: roomId,
      invited_count: 0,
      deployment_environment: "production",
    },
  });
});

test.each([
  ["disabled", "production"],
  ["test-token", ""],
])(
  "Room creation skips analytics with token %s in %s",
  async (token, environment) => {
    vi.stubEnv("POSTHOG_PROJECT_TOKEN", token);
    vi.stubEnv("POSTHOG_ENVIRONMENT", environment);
    const capture = vi.spyOn(posthog, "capture").mockResolvedValue(undefined);
    const t = setupTest();
    const userId = await seedUser(t);

    await asUser(t, userId).mutation(api.rooms.create, {});

    expect(capture).not.toHaveBeenCalled();
  },
);

test("PostHog scheduling failures do not prevent Room creation", async () => {
  vi.stubEnv("POSTHOG_PROJECT_TOKEN", "test-token");
  vi.stubEnv("POSTHOG_ENVIRONMENT", "production");
  vi.spyOn(posthog, "capture").mockRejectedValue(new Error("PostHog down"));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const t = setupTest();
  const userId = await seedUser(t);

  await expect(
    asUser(t, userId).mutation(api.rooms.create, {}),
  ).resolves.toEqual(expect.objectContaining({ roomId: expect.any(String) }));
});

test("Room join, Host handoff, and end record their committed outcomes", async () => {
  vi.stubEnv("POSTHOG_PROJECT_TOKEN", "test-token");
  vi.stubEnv("POSTHOG_ENVIRONMENT", "production");
  const capture = vi.spyOn(posthog, "capture").mockResolvedValue(undefined);
  const t = setupTest();
  const host = await seedUser(t);
  const other = await seedUser(t);
  const { roomId, code } = await asUser(t, host).mutation(api.rooms.create, {});
  capture.mockClear();

  await asUser(t, other).mutation(api.rooms.join, { code });
  await asUser(t, host).mutation(api.rooms.leave, { roomId });
  await asUser(t, other).mutation(api.rooms.endRoom, { roomId });
  await asUser(t, other).mutation(api.rooms.endRoom, { roomId });

  expect(capture.mock.calls.map(([, event]) => event)).toEqual([
    expect.objectContaining({
      distinctId: other,
      event: "room_joined",
      properties: expect.objectContaining({
        room_id: roomId,
        member_count: 2,
        via: "code",
      }),
    }),
    expect.objectContaining({
      distinctId: host,
      event: "room_left",
      properties: expect.objectContaining({
        room_id: roomId,
        host_moved: true,
        room_ended: false,
      }),
    }),
    expect.objectContaining({
      distinctId: other,
      event: "room_ended",
      properties: expect.objectContaining({ room_id: roomId }),
    }),
  ]);
});

test("anonymous users can create and host rooms", async () => {
  const t = setupTest();
  const guest = await seedUser(t, { isAnonymous: true });
  const { roomId } = await asUser(t, guest).mutation(api.rooms.create, {});

  await asUser(t, guest).mutation(api.rooms.endRoom, { roomId });

  const room = await t.run(async (ctx) => ctx.db.get("rooms", roomId));
  expect(room).toMatchObject({ hostUserId: guest, status: "ended" });
});

test("anonymous users are limited to three active rooms", async () => {
  const t = setupTest();
  const guest = await seedUser(t, { isAnonymous: true });

  for (let i = 0; i < 3; i++) {
    await asUser(t, guest).mutation(api.rooms.create, {});
  }

  await expect(
    asUser(t, guest).mutation(api.rooms.create, {}),
  ).rejects.toMatchObject({ data: { code: "guestRoomLimit" } });
});

test("anonymous users cannot join a fourth active room", async () => {
  const t = setupTest();
  const host = await seedUser(t);
  const guest = await seedUser(t, { isAnonymous: true });
  const codes: string[] = [];
  for (let i = 0; i < 4; i++) {
    codes.push((await asUser(t, host).mutation(api.rooms.create, {})).code);
  }
  for (const code of codes.slice(0, 3)) {
    await asUser(t, guest).mutation(api.rooms.join, { code });
  }

  await expect(
    asUser(t, guest).mutation(api.rooms.join, { code: codes[3] }),
  ).rejects.toMatchObject({ data: { code: "guestRoomLimit" } });
});

test("ending a room frees a guest room slot", async () => {
  const t = setupTest();
  const guest = await seedUser(t, { isAnonymous: true });
  const first = await asUser(t, guest).mutation(api.rooms.create, {});
  await asUser(t, guest).mutation(api.rooms.create, {});
  await asUser(t, guest).mutation(api.rooms.create, {});

  await asUser(t, guest).mutation(api.rooms.endRoom, { roomId: first.roomId });

  await expect(
    asUser(t, guest).mutation(api.rooms.create, {}),
  ).resolves.toEqual(expect.objectContaining({ code: expect.any(String) }));
});

test("leaving a room frees a guest room slot", async () => {
  const t = setupTest();
  const host = await seedUser(t);
  const guest = await seedUser(t, { isAnonymous: true });
  const rooms = [];
  for (let i = 0; i < 4; i++) {
    rooms.push(await asUser(t, host).mutation(api.rooms.create, {}));
  }
  for (const room of rooms.slice(0, 3)) {
    await asUser(t, guest).mutation(api.rooms.join, { code: room.code });
  }

  await asUser(t, guest).mutation(api.rooms.leave, {
    roomId: rooms[0].roomId,
  });

  await expect(
    asUser(t, guest).mutation(api.rooms.join, { code: rooms[3].code }),
  ).resolves.toEqual(expect.objectContaining({ roomId: rooms[3].roomId }));
});

test("create returns a valid code and inserts host as member", async () => {
  const t = setupTest();
  const userId = await seedUser(t);
  const { code, roomId } = await asUser(t, userId).mutation(
    api.rooms.create,
    {},
  );
  expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  const members = await t.run(async (ctx) =>
    ctx.db
      .query("roomMembers")
      .withIndex("by_room_user", (q) => q.eq("roomId", roomId))
      .collect(),
  );
  expect(members).toHaveLength(1);
  expect(members[0].userId).toBe(userId);
});

test("create inserts a matching roomActivity row", async () => {
  const t = setupTest();
  const userId = await seedUser(t);
  const { roomId } = await asUser(t, userId).mutation(api.rooms.create, {});
  const activity = await t.run(async (ctx) =>
    ctx.db
      .query("roomActivity")
      .withIndex("by_room", (q) => q.eq("roomId", roomId))
      .unique(),
  );
  expect(activity).not.toBeNull();
  expect(activity!.lastActivityAt).toBeGreaterThan(0);
});

test("join updates roomActivity", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  const t = setupTest();
  const host = await seedUser(t);
  const joiner = await seedUser(t);
  const { roomId, code } = await asUser(t, host).mutation(api.rooms.create, {});
  const before = await t.run(async (ctx) =>
    ctx.db
      .query("roomActivity")
      .withIndex("by_room", (q) => q.eq("roomId", roomId))
      .unique(),
  );
  vi.setSystemTime(new Date("2026-01-01T00:00:01.000Z"));
  await asUser(t, joiner).mutation(api.rooms.join, { code });
  const after = await t.run(async (ctx) =>
    ctx.db
      .query("roomActivity")
      .withIndex("by_room", (q) => q.eq("roomId", roomId))
      .unique(),
  );
  expect(after).not.toBeNull();
  expect(after!.lastActivityAt).toBeGreaterThan(before!.lastActivityAt);
});

test("join is idempotent", async () => {
  const t = setupTest();
  const host = await seedUser(t);
  const other = await seedUser(t);
  const { code, roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, other).mutation(api.rooms.join, { code });
  await asUser(t, other).mutation(api.rooms.join, { code });
  const members = await t.run(async (ctx) =>
    ctx.db
      .query("roomMembers")
      .withIndex("by_room_user", (q) => q.eq("roomId", roomId))
      .collect(),
  );
  expect(members.filter((m) => m.userId === other)).toHaveLength(1);
});

test("join unknown code throws", async () => {
  const t = setupTest();
  const userId = await seedUser(t);
  await expect(
    asUser(t, userId).mutation(api.rooms.join, { code: "ZZZZZZ" }),
  ).rejects.toMatchObject({ data: { code: "roomNotFound" } });
});

test("join is case-insensitive", async () => {
  const t = setupTest();
  const host = await seedUser(t);
  const other = await seedUser(t);
  const { code, roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, other).mutation(api.rooms.join, {
    code: code.toLowerCase(),
  });
  const membership = await t.run(async (ctx) =>
    ctx.db
      .query("roomMembers")
      .withIndex("by_room_user", (q) =>
        q.eq("roomId", roomId).eq("userId", other),
      )
      .unique(),
  );
  expect(membership).not.toBeNull();
});

test("endRoom: only host can end", async () => {
  const t = setupTest();
  const host = await seedUser(t);
  const other = await seedUser(t);
  const { code, roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, other).mutation(api.rooms.join, { code });
  await expect(
    asUser(t, other).mutation(api.rooms.endRoom, { roomId }),
  ).rejects.toMatchObject({ data: { code: "hostOnly" } });
  await asUser(t, host).mutation(api.rooms.endRoom, { roomId });
  const room = await t.run(async (ctx) => ctx.db.get("rooms", roomId));
  expect(room?.status).toBe("ended");
});

test("join refused for ended room", async () => {
  const t = setupTest();
  const host = await seedUser(t);
  const other = await seedUser(t);
  const { code, roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, host).mutation(api.rooms.endRoom, { roomId });
  await expect(
    asUser(t, other).mutation(api.rooms.join, { code }),
  ).rejects.toMatchObject({ data: { code: "roomNotFound" } });
});

test("leave by someone who isn't a member doesn't count as Room activity", async () => {
  vi.useFakeTimers();
  const t = setupTest();
  const host = await seedUser(t);
  const member = await seedUser(t);
  const { code, roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, member).mutation(api.rooms.join, { code });
  const lastActivityAt = async () =>
    (
      await t.run((ctx) =>
        ctx.db
          .query("roomActivity")
          .withIndex("by_room", (q) => q.eq("roomId", roomId))
          .unique(),
      )
    )?.lastActivityAt;

  vi.advanceTimersByTime(1000);
  await asUser(t, member).mutation(api.rooms.leave, { roomId });
  const left = Date.now();
  expect(await lastActivityAt()).toBe(left);

  vi.advanceTimersByTime(1000);
  await asUser(t, member).mutation(api.rooms.leave, { roomId });
  expect(await lastActivityAt()).toBe(left);
});

test("leave removes membership", async () => {
  const t = setupTest();
  const host = await seedUser(t);
  const other = await seedUser(t);
  const { code, roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, other).mutation(api.rooms.join, { code });
  await asUser(t, other).mutation(api.rooms.leave, { roomId });
  const members = await t.run(async (ctx) =>
    ctx.db
      .query("roomMembers")
      .withIndex("by_room_user", (q) => q.eq("roomId", roomId))
      .collect(),
  );
  expect(members.map((m) => m.userId)).toEqual([host]);
});

test("getByCode returns members sorted by joinedAt with host flag", async () => {
  const t = setupTest();
  const host = await seedUser(t, { name: "Host" });
  const other = await seedUser(t, { name: "Other" });
  const { code } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, other).mutation(api.rooms.join, { code });
  const result = await asUser(t, host).query(api.rooms.getByCode, { code });
  expect(result?.members).toHaveLength(2);
  expect(result?.members[0].isHost).toBe(true);
  expect(result?.members[1].isHost).toBe(false);
});

test("public room previews do not expose member details", async () => {
  const t = setupTest();
  const host = await seedUser(t, { email: "private@test.dev" });
  const { code } = await asUser(t, host).mutation(api.rooms.create, {});

  const result = await t.query(api.rooms.getByCode, { code });

  expect(result?.members).toEqual([]);
});

test("getByCode null for unknown", async () => {
  const t = setupTest();
  const userId = await seedUser(t);
  const result = await asUser(t, userId).query(api.rooms.getByCode, {
    code: "ZZZZZZ",
  });
  expect(result).toBeNull();
});

test("listMine returns active rooms for user, newest activity first", async () => {
  const t = setupTest();
  const userId = await seedUser(t);
  const u = asUser(t, userId);
  vi.useFakeTimers();
  const r1 = await u.mutation(api.rooms.create, {});
  vi.advanceTimersByTime(1000);
  const r2 = await u.mutation(api.rooms.create, {});
  vi.advanceTimersByTime(1000);
  // touch r1 to be newer
  await u.mutation(api.rooms.join, { code: r1.code });
  const rooms = await u.query(api.rooms.listMine, {});
  expect(rooms.map((r) => r.code)).toEqual([r1.code, r2.code]);
});

test("listMine includes active rooms whose membership predates the active flag", async () => {
  const t = setupTest();
  const userId = await seedUser(t);
  const { code, roomId } = await asUser(t, userId).mutation(
    api.rooms.create,
    {},
  );
  // No mutation writes a membership without the flag any more.
  await t.run(async (ctx) => {
    const membership = await ctx.db
      .query("roomMembers")
      .withIndex("by_room_user", (q) => q.eq("roomId", roomId))
      .unique();
    await ctx.db.patch("roomMembers", membership!._id, { active: undefined });
  });

  const rooms = await asUser(t, userId).query(api.rooms.listMine, {});

  expect(rooms.map((r) => r.code)).toEqual([code]);
});

test("listMine reads a bounded amount for a user with many ended rooms", async () => {
  const t = setupTest({ transactionLimits: { documentsRead: 200 } });
  const userId = await seedUser(t);
  for (let i = 0; i < 300; i++) {
    await t.run(async (ctx) => {
      const roomId = await openRoom(
        ctx,
        { code: `ENDED${i}`, hostUserId: userId },
        i,
      );
      await closeRoom(ctx, roomId);
    });
  }
  const u = asUser(t, userId);
  const { code } = await u.mutation(api.rooms.create, {});

  const rooms = await u.query(api.rooms.listMine, {});

  expect(rooms.map((r) => r.code)).toEqual([code]);
});

test("listRecentGroups returns a registered user's ended room", async () => {
  const t = setupTest();
  const host = await seedUser(t, { name: "Chris", isAnonymous: false });
  const partner = await seedUser(t, { name: "Jane", isAnonymous: false });
  const { code, roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, partner).mutation(api.rooms.join, { code });
  await asUser(t, host).mutation(api.rooms.endRoom, { roomId });

  const groups = await asUser(t, host).query(api.rooms.listRecentGroups, {});

  expect(groups).toEqual([
    expect.objectContaining({
      roomId,
      members: [
        expect.objectContaining({
          userId: host,
          player: expect.objectContaining({ name: "Chris" }),
        }),
        expect.objectContaining({
          userId: partner,
          player: expect.objectContaining({ name: "Jane" }),
        }),
      ],
    }),
  ]);
});

test("getByCode shows a member's uploaded avatar before their OAuth image", async () => {
  const t = setupTest();
  const userId = await seedUser(t, { name: "Chris", image: "oauth.png" });
  const avatarStorageId = await t.run(async (ctx) =>
    ctx.storage.store(new Blob(["avatar"], { type: "image/png" })),
  );
  await t.run(async (ctx) =>
    ctx.db.patch("users", userId, { avatarStorageId }),
  );
  const { code } = await asUser(t, userId).mutation(api.rooms.create, {});

  const room = await asUser(t, userId).query(api.rooms.getByCode, { code });
  expect(room?.members[0].player).toMatchObject({
    id: userId,
    name: "Chris",
    image: expect.stringContaining("/api/storage/"),
    isGuest: false,
  });
});

test("getByCode uses one fallback for blank and deleted members", async () => {
  const t = setupTest();
  const host = await seedUser(t, { name: "Host" });
  const nameless = await seedUser(t, { displayUsername: " Nickname " });
  const deleted = await seedUser(t);
  const formerGuest = await seedUser(t, { isAnonymous: true });
  const { code } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, nameless).mutation(api.rooms.join, { code });
  await asUser(t, deleted).mutation(api.rooms.join, { code });
  await asUser(t, formerGuest).mutation(api.rooms.join, { code });
  await t.run(async (ctx) => {
    await ctx.db.patch("users", nameless, { name: "   " });
    await ctx.db.delete("users", deleted);
    await ctx.db.patch("users", formerGuest, {
      name: "Former Guest",
      isAnonymous: false,
    });
  });

  const room = await asUser(t, host).query(api.rooms.getByCode, { code });
  expect(room?.members.find((m) => m.userId === nameless)?.player.name).toBe(
    "Nickname",
  );
  expect(room?.members.find((m) => m.userId === deleted)?.player).toMatchObject(
    {
      name: "Player",
      image: null,
    },
  );
  expect(
    room?.members.find((m) => m.userId === formerGuest)?.player,
  ).toMatchObject({
    name: "Former Guest",
    isGuest: false,
  });
});

test("listRecentGroups returns the three newest unique participant sets", async () => {
  vi.useFakeTimers();
  let now = Date.parse("2026-01-01T00:00:00.000Z");
  vi.setSystemTime(now);
  const t = setupTest();
  const chris = await seedUser(t, { name: "Chris", isAnonymous: false });
  const jane = await seedUser(t, { name: "Jane", isAnonymous: false });
  const alex = await seedUser(t, { name: "Alex", isAnonymous: false });
  const bob = await seedUser(t, { name: "Bob", isAnonymous: false });
  const dana = await seedUser(t, { name: "Dana", isAnonymous: false });

  async function endedRoomWith(partner: typeof jane) {
    vi.setSystemTime((now += 1_000));
    const room = await asUser(t, chris).mutation(api.rooms.create, {});
    await asUser(t, partner).mutation(api.rooms.join, { code: room.code });
    await asUser(t, chris).mutation(api.rooms.endRoom, { roomId: room.roomId });
    return room;
  }

  await endedRoomWith(alex);
  const withBob = await endedRoomWith(bob);
  const withDana = await endedRoomWith(dana);
  await endedRoomWith(jane);
  const newestWithJane = await endedRoomWith(jane);

  const groups = await asUser(t, chris).query(api.rooms.listRecentGroups, {});

  expect(groups.map((group) => group.roomId)).toEqual([
    newestWithJane.roomId,
    withDana.roomId,
    withBob.roomId,
  ]);
});

test("a registered member can reactivate a group with a fresh room code", async () => {
  const t = setupTest();
  const chris = await seedUser(t, { name: "Chris", isAnonymous: false });
  const jane = await seedUser(t, { name: "Jane", isAnonymous: false });
  const original = await asUser(t, chris).mutation(api.rooms.create, {});
  await asUser(t, jane).mutation(api.rooms.join, { code: original.code });
  await asUser(t, chris).mutation(api.rooms.endRoom, {
    roomId: original.roomId,
  });

  const replayed = await asUser(t, jane).mutation(api.rooms.playAgain, {
    roomId: original.roomId,
  });

  expect(replayed.roomId).toBe(original.roomId);
  expect(replayed.code).not.toBe(original.code);
  await expect(
    asUser(t, jane).query(api.rooms.getByCode, { code: original.code }),
  ).resolves.toBeNull();
  const room = await asUser(t, jane).query(api.rooms.getByCode, {
    code: replayed.code,
  });
  expect(room?.room.status).toBe("active");
  expect(room?.isViewerHost).toBe(true);
  await expect(
    asUser(t, chris).query(api.rooms.listMine, {}),
  ).resolves.toContainEqual(expect.objectContaining({ _id: original.roomId }));
});

test("a group replayed elsewhere offers its active room, not an older one", async () => {
  vi.useFakeTimers();
  let now = Date.parse("2026-01-01T00:00:00.000Z");
  const t = setupTest();
  const chris = await seedUser(t, { isAnonymous: false });
  const jane = await seedUser(t, { isAnonymous: false });
  async function endedRoomWithJane() {
    vi.setSystemTime((now += 1_000));
    const room = await asUser(t, chris).mutation(api.rooms.create, {});
    await asUser(t, jane).mutation(api.rooms.join, { code: room.code });
    await asUser(t, chris).mutation(api.rooms.endRoom, { roomId: room.roomId });
    return room;
  }
  await endedRoomWithJane();
  const newest = await endedRoomWithJane();
  vi.setSystemTime((now += 1_000));
  const replayed = await asUser(t, chris).mutation(api.rooms.playAgain, {
    roomId: newest.roomId,
  });

  const groups = await asUser(t, chris).query(api.rooms.listRecentGroups, {});
  expect(groups.map((group) => group.roomId)).toEqual([newest.roomId]);
  await expect(
    asUser(t, chris).mutation(api.rooms.playAgain, { roomId: newest.roomId }),
  ).resolves.toEqual(replayed);
});

test("playAgain preserves an unfinished game", async () => {
  const t = setupTest();
  const host = await seedUser(t, { isAnonymous: false });
  const partner = await seedUser(t, { isAnonymous: false });
  const room = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, partner).mutation(api.rooms.join, { code: room.code });
  const { gameId } = await asUser(t, host).mutation(api.games.start, {
    roomId: room.roomId,
    contextoGameId: 1336,
  });
  await asUser(t, host).mutation(api.rooms.endRoom, { roomId: room.roomId });

  await asUser(t, partner).mutation(api.rooms.playAgain, {
    roomId: room.roomId,
  });

  const active = await asUser(t, partner).query(api.games.getActive, {
    roomId: room.roomId,
  });
  expect(active?._id).toBe(gameId);
});

test("rooms involving guests are not reusable groups", async () => {
  const t = setupTest();
  const host = await seedUser(t, { isAnonymous: false });
  const guest = await seedUser(t, { isAnonymous: true });
  const room = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, guest).mutation(api.rooms.join, { code: room.code });
  await asUser(t, host).mutation(api.rooms.endRoom, { roomId: room.roomId });

  await expect(
    asUser(t, host).query(api.rooms.listRecentGroups, {}),
  ).resolves.toEqual([]);
  await expect(
    asUser(t, host).mutation(api.rooms.playAgain, { roomId: room.roomId }),
  ).rejects.toThrow("Registered accounts required");
});

test("a solo room is not a reusable group", async () => {
  const t = setupTest();
  const user = await seedUser(t, { isAnonymous: false });
  const room = await asUser(t, user).mutation(api.rooms.create, {});
  await asUser(t, user).mutation(api.rooms.endRoom, { roomId: room.roomId });

  const groups = await asUser(t, user).query(api.rooms.listRecentGroups, {});

  expect(groups).toEqual([]);
});

test.each([
  [100, 1],
  [101, 0],
])("a room of %i members gives %i reusable groups", async (size, expected) => {
  const t = setupTest();
  const host = await seedUser(t, { isAnonymous: false });
  const { roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  await t.run(async (ctx) => {
    for (let i = 1; i < size; i++) {
      const userId = await ctx.db.insert("users", { isAnonymous: false });
      await ctx.db.insert("roomMembers", { roomId, userId, joinedAt: i });
    }
  });

  const groups = await asUser(t, host).query(api.rooms.listRecentGroups, {});

  expect(groups).toHaveLength(expected);
});

test("a room with a deleted member is not a reusable group", async () => {
  const t = setupTest();
  const host = await seedUser(t, { isAnonymous: false });
  const deleted = await seedUser(t, { isAnonymous: false });
  const { code } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, deleted).mutation(api.rooms.join, { code });
  await t.run((ctx) => ctx.db.delete("users", deleted));

  await expect(
    asUser(t, host).query(api.rooms.listRecentGroups, {}),
  ).resolves.toEqual([]);
});

test("listRecentGroups orders ties by newest membership and falls back to when the room was made", async () => {
  vi.useFakeTimers();
  const start = Date.parse("2026-01-01T00:00:00.000Z");
  const t = setupTest();
  const chris = await seedUser(t, { isAnonymous: false });
  async function roomAt(lastActivityAt: number | null) {
    const partner = await seedUser(t, { isAnonymous: false });
    const { code, roomId } = await asUser(t, chris).mutation(
      api.rooms.create,
      {},
    );
    await asUser(t, partner).mutation(api.rooms.join, { code });
    await t.run(async (ctx) => {
      const activity = await ctx.db
        .query("roomActivity")
        .withIndex("by_room", (q) => q.eq("roomId", roomId))
        .unique();
      if (lastActivityAt === null) {
        await ctx.db.delete("roomActivity", activity!._id);
      } else {
        await ctx.db.patch("roomActivity", activity!._id, { lastActivityAt });
      }
    });
    return roomId;
  }
  vi.setSystemTime(start);
  const olderTie = await roomAt(start + 1_000);
  const newerTie = await roomAt(start + 1_000);
  vi.setSystemTime(start + 60_000);
  const withoutActivity = await roomAt(null);

  const groups = await asUser(t, chris).query(api.rooms.listRecentGroups, {});

  expect(groups.map((group) => group.roomId)).toEqual([
    withoutActivity,
    newerTie,
    olderTie,
  ]);
});

test("a non-host leaving keeps the host", async () => {
  const t = setupTest();
  const host = await seedUser(t);
  const other = await seedUser(t);
  const { code, roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, other).mutation(api.rooms.join, { code });

  await asUser(t, other).mutation(api.rooms.leave, { roomId });

  const room = await t.run(async (ctx) => ctx.db.get("rooms", roomId));
  expect(room).toMatchObject({ hostUserId: host, status: "active" });
});

test("a leaving host hands the room to the earliest remaining member", async () => {
  vi.useFakeTimers();
  const t = setupTest();
  const host = await seedUser(t);
  const first = await seedUser(t);
  const second = await seedUser(t);
  const { code, roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  vi.advanceTimersByTime(1000);
  await asUser(t, first).mutation(api.rooms.join, { code });
  vi.advanceTimersByTime(1000);
  await asUser(t, second).mutation(api.rooms.join, { code });

  await asUser(t, host).mutation(api.rooms.leave, { roomId });

  const room = await t.run(async (ctx) => ctx.db.get("rooms", roomId));
  expect(room).toMatchObject({ hostUserId: first, status: "active" });
  await expect(
    asUser(t, host).mutation(api.rooms.endRoom, { roomId }),
  ).rejects.toMatchObject({ data: { code: "hostOnly" } });
  await asUser(t, first).mutation(api.rooms.endRoom, { roomId });
});

test("the last member leaving as host ends the room", async () => {
  const t = setupTest();
  const host = await seedUser(t);
  const { roomId } = await asUser(t, host).mutation(api.rooms.create, {});

  await asUser(t, host).mutation(api.rooms.leave, { roomId });

  const room = await t.run(async (ctx) => ctx.db.get("rooms", roomId));
  expect(room?.status).toBe("ended");
});

test("create rate limits each user", async () => {
  const t = setupTest();
  const userId = await seedUser(t);
  const other = await seedUser(t);
  for (let i = 0; i < rateLimits.createRoom.capacity; i++) {
    await asUser(t, userId).mutation(api.rooms.create, {});
  }
  await expect(
    asUser(t, userId).mutation(api.rooms.create, {}),
  ).rejects.toMatchObject({ data: { code: "rateLimited" } });
  await expect(
    asUser(t, other).mutation(api.rooms.create, {}),
  ).resolves.toMatchObject({ code: expect.any(String) });
});

test("joining from a Friend's status records that it came from there", async () => {
  vi.stubEnv("POSTHOG_PROJECT_TOKEN", "test-token");
  vi.stubEnv("POSTHOG_ENVIRONMENT", "production");
  const capture = vi.spyOn(posthog, "capture").mockResolvedValue(undefined);
  const t = setupTest();
  const host = await seedUser(t);
  const friend = await seedUser(t);
  const { roomId, code } = await asUser(t, host).mutation(api.rooms.create, {});
  capture.mockClear();

  await asUser(t, friend).mutation(api.rooms.join, {
    code,
    via: "friend_status",
  });

  expect(capture).toHaveBeenCalledWith(expect.anything(), {
    distinctId: friend,
    event: "room_joined",
    properties: {
      room_id: roomId,
      member_count: 2,
      via: "friend_status",
      deployment_environment: "production",
    },
  });
});
