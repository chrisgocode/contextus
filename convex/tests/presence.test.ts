import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { onlineIn } from "../lib/presence";
import { PRESENCE_LEASE_MS, PRESENCE_RENEW_MS } from "../lib/presenceTiming";
import {
  asUser,
  closeTab,
  openTab,
  seedUser,
  setupTest,
} from "../testHelpers.test";

type Test = ReturnType<typeof setupTest>;

afterEach(() => {
  vi.useRealTimers();
});

async function roomOfTwo(t: Test) {
  const host = await seedUser(t, { name: "Host" });
  const other = await seedUser(t, { name: "Other" });
  const { roomId, code } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, other).mutation(api.rooms.join, { code });
  return { host, other, roomId };
}

function online(t: Test, viewer: Id<"users">, roomId: Id<"rooms">) {
  return asUser(t, viewer).query(api.presence.online, { roomId });
}

test("only members can be online in a Room or see who is", async () => {
  const t = setupTest();
  const { host, other, roomId } = await roomOfTwo(t);
  await openTab(t, host, roomId);
  await asUser(t, other).mutation(api.rooms.leave, { roomId });

  await expect(
    asUser(t, other).mutation(api.presence.connect, { roomId }),
  ).resolves.toBeNull();
  await expect(online(t, other, roomId)).resolves.toEqual([]);
  await expect(t.query(api.presence.online, { roomId })).resolves.toEqual([]);
  await expect(online(t, host, roomId)).resolves.toEqual([host]);
});

test("a member stays online until their last tab closes, and is listed once", async () => {
  const t = setupTest();
  const { host, other, roomId } = await roomOfTwo(t);
  const first = await openTab(t, other, roomId);
  const second = await openTab(t, other, roomId);
  expect(await online(t, host, roomId)).toEqual([other]);

  await closeTab(t, first);
  expect(await online(t, host, roomId)).toEqual([other]);
  await closeTab(t, second);
  expect(await online(t, host, roomId)).toEqual([]);
  // A tab may send its goodbye twice.
  await closeTab(t, second);
});

test("a tab that keeps renewing stays online and one that stops lapses", async () => {
  vi.useFakeTimers();
  const t = setupTest();
  const { host, other, roomId } = await roomOfTwo(t);
  const renewing = await openTab(t, host, roomId);
  const crashed = await openTab(t, other, roomId);
  // Read directly: the test users' sign-in sessions don't last this long.
  const present = () =>
    t.run(async (ctx) => [...(await onlineIn(ctx, roomId))]);

  for (let at = 0; at < 2 * PRESENCE_LEASE_MS; at += PRESENCE_RENEW_MS) {
    vi.advanceTimersByTime(PRESENCE_RENEW_MS);
    await t.finishInProgressScheduledFunctions();
    expect(await t.mutation(api.presence.renew, { leaseId: renewing })).toBe(
      true,
    );
  }

  expect(await present()).toEqual([host]);
  // The crashed tab has to connect again if it turns out to be alive.
  expect(await t.mutation(api.presence.renew, { leaseId: crashed })).toBe(
    false,
  );
  for (let i = 0; i < 2; i++) {
    vi.advanceTimersByTime(PRESENCE_LEASE_MS);
    await t.finishInProgressScheduledFunctions();
  }
  expect(await present()).toEqual([]);
});

test("renewing leaves the rows subscriptions read untouched", async () => {
  const t = setupTest();
  const { host, roomId } = await roomOfTwo(t);
  const leaseId = await openTab(t, host, roomId);
  const sessions = () =>
    t.run((ctx) => ctx.db.query("presenceSessions").collect());
  const before = await sessions();
  await t.mutation(api.presence.renew, { leaseId });
  expect(await sessions()).toEqual(before);
});

test("a lease outliving its user's session lapses cleanly", async () => {
  const t = setupTest();
  const { host, roomId } = await roomOfTwo(t);
  const leaseId = await openTab(t, host, roomId);
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query("presenceSessions").collect()) {
      await ctx.db.delete("presenceSessions", row._id);
    }
    await ctx.db.patch("presenceLeases", leaseId, { expiresAt: 0 });
  });
  await t.mutation(internal.presence._expire, { leaseId });
  expect(
    await t.run((ctx) => ctx.db.query("presenceLeases").collect()),
  ).toEqual([]);
});

// Remove with the functions it covers.
test("tabs loaded before leases get answers they accept", async () => {
  const t = setupTest();
  const { host, roomId } = await roomOfTwo(t);
  const u = asUser(t, host);
  // An empty token is what keeps those tabs from listing or disconnecting.
  await expect(
    u.mutation(api.presence.heartbeat, {
      roomId,
      userId: host,
      sessionId: "s1",
      interval: 10_000,
    }),
  ).resolves.toEqual({ roomToken: "", sessionToken: "" });
  await expect(
    u.mutation(api.presence.appHeartbeat, { sessionId: "s", interval: 10_000 }),
  ).resolves.toBeNull();
  await expect(
    u.mutation(api.presence.disconnect, { sessionToken: "token" }),
  ).resolves.toBeNull();
  await expect(u.query(api.presence.list, { roomToken: "r" })).resolves.toEqual(
    [],
  );
});
