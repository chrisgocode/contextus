import { getFunctionName } from "convex/server";
import { beforeEach, expect, it, vi } from "vitest";
import type { ActiveRoom } from "@/app/(app)/(home)/_components/ActiveRooms";
import { act, render, screen } from "./test-utils";

const mocks = vi.hoisted(() => ({ useQuery: vi.fn() }));
vi.mock("convex/react", () => ({ useQuery: mocks.useQuery }));

// Each test is its own page load: the module remembers whether this one has
// used the server's answer.
let home: typeof import("@/app/(app)/(home)/_components/ActiveRooms");
let live: ActiveRoom[] | undefined;
beforeEach(async () => {
  vi.resetModules();
  live = undefined;
  mocks.useQuery.mockImplementation((query, args) => {
    expect(getFunctionName(query)).toBe("rooms:listMine");
    return args === "skip" ? undefined : live;
  });
  home = await import("@/app/(app)/(home)/_components/ActiveRooms");
});

type Viewer = { isLoading: boolean; isAuthenticated: boolean };
const loading: Viewer = { isLoading: true, isAuthenticated: false };
const signedIn: Viewer = { isLoading: false, isAuthenticated: true };
const signedOut: Viewer = { isLoading: false, isAuthenticated: false };
const first = { _id: "1", code: "FIRSTA" };
const second = { _id: "2", code: "SECOND" };

const shows = () =>
  screen.queryAllByRole("link").map((link) => link.getAttribute("href"));

async function open(
  rooms: Promise<ActiveRoom[] | null> | null,
  viewer = loading,
) {
  const page = (sent: typeof rooms, viewer: Viewer | null) => (
    <home.ServerRoomsProvider rooms={sent}>
      {viewer && <home.ActiveRooms {...viewer} />}
    </home.ServerRoomsProvider>
  );
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(page(rooms, viewer));
  });
  return (viewer: Viewer | null, sent = rooms) =>
    act(async () => view.rerender(page(sent, viewer)));
}

it("shows the server's rooms until the browser has its own list", async () => {
  const update = await open(Promise.resolve([first]));
  expect(shows()).toEqual(["/r/FIRSTA"]);
  await update(signedIn);
  expect(shows()).toEqual(["/r/FIRSTA"]);

  live = [second];
  await update(signedIn);
  expect(shows()).toEqual(["/r/SECOND"]);
  // A room that ended doesn't come back while the browser reconnects.
  live = undefined;
  await update(loading);
  expect(shows()).toEqual([]);
});

it("removes the server's rooms once the viewer is known to be signed out", async () => {
  const update = await open(Promise.resolve([first]));
  await update(signedOut);
  expect(shows()).toEqual([]);
});

it("keeps the server's rooms through a router refresh, which sends none", async () => {
  const update = await open(Promise.resolve([first]));
  await update(loading, null);
  expect(shows()).toEqual(["/r/FIRSTA"]);
});

it("doesn't reuse the server's rooms after leaving Home", async () => {
  const update = await open(Promise.resolve([first]));
  await update(null);
  await update(signedIn);
  expect(shows()).toEqual([]);
});

it("doesn't wait for a slow server once the browser knows", async () => {
  const update = await open(new Promise(() => {}));
  expect(shows()).toEqual([]);
  live = [second];
  await update(signedIn);
  expect(shows()).toEqual(["/r/SECOND"]);
});

it("shows nothing when there are no rooms or the server failed", async () => {
  await open(Promise.resolve([]));
  await open(Promise.resolve(null));
  expect(screen.queryByText("Your active rooms")).toBeNull();
});
