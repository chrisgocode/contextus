import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  loadServerRoom,
  SERVER_ROOM_LIMIT_MS,
} from "@/app/(app)/r/[code]/_components/load-server-room";
import RoomLayout from "@/app/(app)/r/[code]/layout";

const mocks = vi.hoisted(() => ({
  fetchQuery: vi.fn(),
  token: vi.fn(),
  headers: vi.fn(),
}));
vi.mock("convex/nextjs", () => ({ fetchQuery: mocks.fetchQuery }));
vi.mock("@convex-dev/auth/nextjs/server", () => ({
  convexAuthNextjsToken: mocks.token,
}));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@/app/(app)/r/[code]/_components/ServerRoomProvider", () => ({
  ServerRoomProvider: () => null,
}));

const room = { _id: "room", code: "ABCDEF", status: "active" };
const asMember = { room, members: [{ userId: "alex" }], viewerUserId: "alex" };
const notMember = { room, members: [], viewerUserId: null };
const game = { _id: "game" };
const log = { entries: [{ _id: "row" }], players: [], isDone: true };
const never = new Promise(() => {});

let answers: Record<string, () => unknown>;
const asked = () =>
  mocks.fetchQuery.mock.calls.map(([query]) => getFunctionName(query));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  mocks.token.mockResolvedValue("token");
  answers = {
    "rooms:getByCode": () => asMember,
    "games:getActive": () => game,
    "guesses:since": () => log,
  };
  mocks.fetchQuery.mockImplementation(async (query) =>
    answers[getFunctionName(query)](),
  );
});
afterEach(() => vi.useRealTimers());

it("reads the join prompt's Room once for a signed-out visitor", async () => {
  mocks.token.mockResolvedValue(undefined);
  answers["rooms:getByCode"] = () => notMember;
  expect(await loadServerRoom("ABCDEF")).toEqual({
    code: "ABCDEF",
    isAuthenticated: false,
    data: notMember,
  });
  expect(asked()).toEqual(["rooms:getByCode"]);
});

it("reads the Room, its Game and the guess log for a member", async () => {
  expect(await loadServerRoom("ABCDEF")).toEqual({
    code: "ABCDEF",
    isAuthenticated: true,
    data: asMember,
    activeGame: game,
    guesses: log,
  });
});

it("leaves viewers who aren't members, or whose session is gone, to the browser", async () => {
  answers["rooms:getByCode"] = () => notMember;
  expect(await loadServerRoom("ABCDEF")).toBeNull();
  expect(asked()).toEqual(["rooms:getByCode"]);
});

it("leaves out a guess log longer than one page", async () => {
  answers["guesses:since"] = () => ({ ...log, isDone: false });
  expect(await loadServerRoom("ABCDEF")).toMatchObject({
    activeGame: game,
    guesses: undefined,
  });
});

it("gives up on a query that fails", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  answers["rooms:getByCode"] = () => Promise.reject(new Error("down"));
  expect(await loadServerRoom("ABCDEF")).toBeNull();
  expect(logged).toHaveBeenCalledTimes(1);
});

it("sends what it has when the time is up", async () => {
  answers["games:getActive"] = () => never;
  const partial = loadServerRoom("ABCDEF");
  await vi.advanceTimersByTimeAsync(SERVER_ROOM_LIMIT_MS);
  expect(await partial).toEqual({
    code: "ABCDEF",
    isAuthenticated: true,
    data: asMember,
  });

  answers["rooms:getByCode"] = () => never;
  const nothing = loadServerRoom("ABCDEF");
  await vi.advanceTimersByTimeAsync(SERVER_ROOM_LIMIT_MS);
  expect(await nothing).toBeNull();
});

it("reads the Room only for page loads, not the router's requests", async () => {
  const layout = async (accept: string) => {
    mocks.headers.mockResolvedValue(new Headers({ accept }));
    const { props } = await RoomLayout({
      children: null,
      params: Promise.resolve({ code: "abcdef" }),
    });
    return await props.room;
  };
  expect(await layout("*/*")).toBeNull();
  expect(mocks.fetchQuery).not.toHaveBeenCalled();
  expect(await layout("text/html,application/xhtml+xml,*/*;q=0.8")).toEqual(
    expect.objectContaining({ code: "ABCDEF" }),
  );
});
