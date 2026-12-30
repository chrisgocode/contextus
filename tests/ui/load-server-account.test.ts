import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import HomeLayout from "@/app/(app)/(home)/layout";
import {
  loadServerAccount,
  SERVER_ACCOUNT_LIMIT_MS,
} from "@/app/(app)/(home)/_components/load-server-account";
import { loadServerRooms } from "@/app/(app)/(home)/_components/load-server-rooms";
import { ServerAccountProvider } from "@/app/(app)/(home)/_components/AccountControl";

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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.token.mockResolvedValue("token");
  mocks.fetchQuery.mockResolvedValue({
    isAnonymous: false,
    username: "alex",
    email: "alex@example.com",
  });
});
afterEach(() => vi.useRealTimers());

it("offers Sign in without a query when there is no auth token", async () => {
  mocks.token.mockResolvedValue(undefined);
  expect(await loadServerAccount()).toEqual({ kind: "signIn" });
  expect(mocks.fetchQuery).not.toHaveBeenCalled();
});

it("sends a registered user's username and nothing else about them", async () => {
  expect(await loadServerAccount()).toEqual({
    kind: "profile",
    username: "alex",
  });
  const [query, args, options] = mocks.fetchQuery.mock.calls[0];
  expect(getFunctionName(query)).toBe("users:getUser");
  expect([args, options]).toEqual([{}, { token: "token" }]);
});

it("offers a Guest Sign in, and a stale session nothing", async () => {
  mocks.fetchQuery.mockResolvedValue({ isAnonymous: true, username: null });
  expect(await loadServerAccount()).toEqual({ kind: "signIn" });
  mocks.fetchQuery.mockResolvedValue(null);
  expect(await loadServerAccount()).toBeNull();
});

it("leaves it to the browser when the query fails or is slow", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.fetchQuery.mockRejectedValue(new Error("down"));
  expect(await loadServerAccount()).toBeNull();
  expect(logged).toHaveBeenCalledTimes(1);

  vi.useFakeTimers();
  mocks.fetchQuery.mockReturnValue(new Promise(() => {}));
  const slow = loadServerAccount();
  await vi.advanceTimersByTimeAsync(SERVER_ACCOUNT_LIMIT_MS);
  expect(await slow).toBeNull();
});

it("sends only the codes of the viewer's active rooms", async () => {
  mocks.fetchQuery.mockResolvedValue([
    { _id: "room", code: "ABCDEF", hostUserId: "host", status: "active" },
  ]);
  expect(await loadServerRooms()).toEqual([{ _id: "room", code: "ABCDEF" }]);
  const [query, args, options] = mocks.fetchQuery.mock.calls[0];
  expect(getFunctionName(query)).toBe("rooms:listMine");
  expect([args, options]).toEqual([{}, { token: "token" }]);
});

it("doesn't ask for rooms without an auth token, and survives a bad answer", async () => {
  mocks.token.mockResolvedValue(undefined);
  expect(await loadServerRooms()).toBeNull();
  expect(mocks.fetchQuery).not.toHaveBeenCalled();

  mocks.token.mockResolvedValue("token");
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.fetchQuery.mockRejectedValue(new Error("down"));
  expect(await loadServerRooms()).toBeNull();
  expect(logged).toHaveBeenCalledTimes(1);

  vi.useFakeTimers();
  mocks.fetchQuery.mockReturnValue(new Promise(() => {}));
  const slow = loadServerRooms();
  await vi.advanceTimersByTimeAsync(SERVER_ACCOUNT_LIMIT_MS);
  expect(await slow).toBeNull();
});

it("reads the viewer only for page loads, not the router's requests", async () => {
  const sentFor = async (accept: string) => {
    mocks.headers.mockResolvedValue(new Headers({ accept }));
    const { props } = await HomeLayout({ children: null });
    const provider = props.children.find(
      (child: { type: unknown }) => child.type === ServerAccountProvider,
    );
    return await provider.props.account;
  };
  expect(await sentFor("*/*")).toBeNull();
  expect(mocks.fetchQuery).not.toHaveBeenCalled();
  expect(await sentFor("text/html,application/xhtml+xml,*/*;q=0.8")).toEqual({
    kind: "profile",
    username: "alex",
  });
});
