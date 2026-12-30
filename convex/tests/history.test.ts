import { expect, test } from "vitest";
import { api } from "../_generated/api";
import { asUser, seedUser, setupTest } from "../testHelpers.test";

test("history listMyHistory returns viewer-only games", async () => {
  const t = setupTest();
  const a = await seedUser(t);
  const b = await seedUser(t);
  const { roomId: ra } = await asUser(t, a).mutation(api.rooms.create, {});
  await asUser(t, a).mutation(api.games.start, {
    roomId: ra,
    contextoGameId: 100,
  });
  const { roomId: rb } = await asUser(t, b).mutation(api.rooms.create, {});
  await asUser(t, b).mutation(api.games.start, {
    roomId: rb,
    contextoGameId: 200,
  });
  const aIds = await asUser(t, a).query(api.games.listMyHistory, {});
  const bIds = await asUser(t, b).query(api.games.listMyHistory, {});
  expect(aIds).toEqual([100]);
  expect(bIds).toEqual([200]);
});
