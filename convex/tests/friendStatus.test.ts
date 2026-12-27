import { afterEach, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { posthog } from "../posthog";
import type { Id } from "../_generated/dataModel";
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

async function befriend(t: Test, a: Id<"users">, b: Id<"users">) {
  await asUser(t, a).mutation(api.friends.sendRequest, {
    via: "profile",
    userId: b,
  });
  await asUser(t, b).mutation(api.friends.answerRequest, {
    userId: a,
    answer: "accept",
  });
}

async function statusOf(t: Test, viewer: Id<"users">, friend: Id<"users">) {
  const overview = await asUser(t, viewer).query(api.friends.overview, {});
  return overview?.friends.find((f) => f.id === friend)?.status;
}

test("a Friend with Contextus open shows as Online", async () => {
  const t = setupTest();
  const alice = await seedUser(t);
  const bob = await seedUser(t);
  await befriend(t, alice, bob);

  await openTab(t, bob);

  expect(await statusOf(t, alice, bob)).toEqual({ kind: "online" });
});

test("a Friend with no presence shows as Offline", async () => {
  const t = setupTest();
  const alice = await seedUser(t);
  const bob = await seedUser(t);
  await befriend(t, alice, bob);

  expect(await statusOf(t, alice, bob)).toEqual({ kind: "offline" });
});

test("a Friend who closes their last tab goes Offline", async () => {
  const t = setupTest();
  const alice = await seedUser(t);
  const bob = await seedUser(t);
  await befriend(t, alice, bob);
  const beat = await openTab(t, bob);

  await closeTab(t, beat);

  expect(await statusOf(t, alice, bob)).toEqual({ kind: "offline" });
});

test("a Friend present in an active Room shows as In a Room with its code", async () => {
  const t = setupTest();
  const alice = await seedUser(t);
  const bob = await seedUser(t);
  await befriend(t, alice, bob);
  const { roomId, code } = await asUser(t, bob).mutation(api.rooms.create, {});
  await openTab(t, bob);

  await openTab(t, bob, roomId);

  expect(await statusOf(t, alice, bob)).toEqual({ kind: "inRoom", code });
});

test("a Friend present in several Rooms is In the one with the most recent activity", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const start = Date.now();
  const t = setupTest();
  const alice = await seedUser(t);
  const bob = await seedUser(t);
  const carol = await seedUser(t);
  await befriend(t, alice, bob);
  const first = await asUser(t, bob).mutation(api.rooms.create, {});
  vi.setSystemTime(start + 1_000);
  const second = await asUser(t, bob).mutation(api.rooms.create, {});
  await openTab(t, bob, first.roomId);
  await openTab(t, bob, second.roomId);
  expect(await statusOf(t, alice, bob)).toEqual({
    kind: "inRoom",
    code: second.code,
  });

  vi.setSystemTime(start + 2_000);
  await asUser(t, carol).mutation(api.rooms.join, { code: first.code });

  expect(await statusOf(t, alice, bob)).toEqual({
    kind: "inRoom",
    code: first.code,
  });
});

test("a Friend whose Room has ended is not In it", async () => {
  const t = setupTest();
  const alice = await seedUser(t);
  const bob = await seedUser(t);
  await befriend(t, alice, bob);
  const { roomId } = await asUser(t, bob).mutation(api.rooms.create, {});
  await openTab(t, bob);
  await openTab(t, bob, roomId);

  await asUser(t, bob).mutation(api.rooms.leave, { roomId });

  expect(await statusOf(t, alice, bob)).toEqual({ kind: "online" });
});

test("a Friend who leaves a Room's page is no longer In it", async () => {
  const t = setupTest();
  const alice = await seedUser(t);
  const bob = await seedUser(t);
  await befriend(t, alice, bob);
  const { roomId } = await asUser(t, bob).mutation(api.rooms.create, {});
  await openTab(t, bob);
  const beat = await openTab(t, bob, roomId);

  await closeTab(t, beat);

  expect(await statusOf(t, alice, bob)).toEqual({ kind: "online" });
});

test("a Friend who turns on Appear offline shows as Offline, even In a Room", async () => {
  const t = setupTest();
  const alice = await seedUser(t);
  const bob = await seedUser(t);
  await befriend(t, alice, bob);
  const { roomId } = await asUser(t, bob).mutation(api.rooms.create, {});
  await openTab(t, bob);
  await openTab(t, bob, roomId);

  await asUser(t, bob).mutation(api.users.setAppearOffline, {
    appearOffline: true,
  });

  expect(await statusOf(t, alice, bob)).toEqual({ kind: "offline" });
  expect(
    (await asUser(t, bob).query(api.friends.overview, {}))?.appearOffline,
  ).toBe(true);

  await asUser(t, bob).mutation(api.users.setAppearOffline, {
    appearOffline: false,
  });

  expect((await statusOf(t, alice, bob))?.kind).toBe("inRoom");
});

test("Guests cannot turn on Appear offline", async () => {
  const t = setupTest();
  const guest = await seedUser(t, { isAnonymous: true });

  await expect(
    asUser(t, guest).mutation(api.users.setAppearOffline, {
      appearOffline: true,
    }),
  ).rejects.toThrow();
});

test("Guests have no app-wide presence", async () => {
  const t = setupTest();
  const guest = await seedUser(t, { isAnonymous: true });

  expect(await asUser(t, guest).mutation(api.presence.connect, {})).toBeNull();
});

test("Friends who are Online or In a Room sort above Offline Friends", async () => {
  const t = setupTest();
  const alice = await seedUser(t);
  const anna = await seedUser(t, { name: "Anna" });
  const zoe = await seedUser(t, { name: "Zoe" });
  const yves = await seedUser(t, { name: "Yves" });
  await befriend(t, alice, anna);
  await befriend(t, alice, zoe);
  await befriend(t, alice, yves);
  await openTab(t, zoe);
  const { roomId } = await asUser(t, yves).mutation(api.rooms.create, {});
  await openTab(t, yves, roomId);

  const overview = await asUser(t, alice).query(api.friends.overview, {});

  expect(overview?.friends.map((f) => f.name)).toEqual(["Yves", "Zoe", "Anna"]);
});

test("turning Appear offline on or off records the choice", async () => {
  vi.stubEnv("POSTHOG_PROJECT_TOKEN", "test-token");
  vi.stubEnv("POSTHOG_ENVIRONMENT", "production");
  const capture = vi.spyOn(posthog, "capture").mockResolvedValue(undefined);
  const t = setupTest();
  const bob = await seedUser(t);

  for (const appearOffline of [true, false]) {
    await asUser(t, bob).mutation(api.users.setAppearOffline, {
      appearOffline,
    });
  }

  expect(capture.mock.calls.map(([, event]) => event)).toEqual([
    expect.objectContaining({
      distinctId: bob,
      event: "appear_offline_changed",
      properties: expect.objectContaining({ appear_offline: true }),
    }),
    expect.objectContaining({
      distinctId: bob,
      event: "appear_offline_changed",
      properties: expect.objectContaining({ appear_offline: false }),
    }),
  ]);
});

test("a Friend stays Online until their last tab disconnects", async () => {
  const t = setupTest();
  const alice = await seedUser(t);
  const bob = await seedUser(t);
  await befriend(t, alice, bob);
  const first = await openTab(t, bob);
  const second = await openTab(t, bob);
  await closeTab(t, first);
  expect(await statusOf(t, alice, bob)).toEqual({ kind: "online" });
  await closeTab(t, second);
  expect(await statusOf(t, alice, bob)).toEqual({ kind: "offline" });
});

test("stale Room presence cannot expose a Room after the Friend leaves its membership", async () => {
  const t = setupTest();
  const alice = await seedUser(t);
  const bob = await seedUser(t);
  await befriend(t, alice, bob);
  const { roomId, code } = await asUser(t, bob).mutation(api.rooms.create, {});
  await asUser(t, alice).mutation(api.rooms.join, { code });
  await openTab(t, bob, roomId);
  expect(await statusOf(t, alice, bob)).toEqual({ kind: "inRoom", code });
  // The Room remains active with Alice, but Bob is no longer a live member.
  await asUser(t, bob).mutation(api.rooms.leave, { roomId });
  expect(await statusOf(t, alice, bob)).toEqual({ kind: "offline" });
  await openTab(t, bob);
  expect(await statusOf(t, alice, bob)).toEqual({ kind: "online" });
  await asUser(t, bob).mutation(api.rooms.join, { code });
  expect(await statusOf(t, alice, bob)).toEqual({ kind: "inRoom", code });
});
