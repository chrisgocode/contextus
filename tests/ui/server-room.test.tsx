import { getFunctionName } from "convex/server";
import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomEntryAuth } from "@/app/(app)/r/[code]/_components/room-entry";
import type { ServerRoom } from "@/app/(app)/r/[code]/_components/server-room";
import { act, fireEvent, render, screen } from "./test-utils";

const mocks = vi.hoisted(() => ({
  useConvex: vi.fn(),
  useMutation: vi.fn(),
  useQuery: vi.fn(),
}));
vi.mock("convex/react", () => mocks);

const alex = { userId: "alex", isHost: true, player: { name: "Alex" } };
const roomOf = (viewerUserId: string | null, members: unknown[]) => ({
  room: { _id: "room", code: "ABCDEF", status: "active" },
  members,
  viewerUserId,
  isViewerHost: false,
});
const endedRoom = (viewerUserId: string | null, members: unknown[]) => ({
  ...roomOf(viewerUserId, members),
  room: { _id: "room", code: "ABCDEF", status: "ended" },
});
const sent = (room: Partial<ServerRoom>) =>
  ({ code: "ABCDEF", ...room }) as ServerRoom;
const asMember = sent({
  isAuthenticated: true,
  data: roomOf("alex", [alex]) as never,
  activeGame: { _id: "server-game" } as never,
});
const signedOut = sent({
  isAuthenticated: false,
  data: roomOf(null, []) as never,
});

// What the browser has: change a field, then rerender.
let auth: Omit<RoomEntryAuth, "signIn">;
let live: { room: unknown; game: object | null | undefined };
const signIn = vi.fn();
const join = vi.fn();
const leave = vi.fn();
// Each test is its own page load: the module remembers whether this one has
// used the server's Room.
let entry: typeof import("@/app/(app)/r/[code]/_components/room-entry");
let server: typeof import("@/app/(app)/r/[code]/_components/server-room");

beforeEach(async () => {
  vi.resetModules();
  entry = await import("@/app/(app)/r/[code]/_components/room-entry");
  server = await import("@/app/(app)/r/[code]/_components/server-room");
  auth = { isLoading: true, isAuthenticated: false };
  live = { room: undefined, game: undefined };
  signIn.mockReset().mockResolvedValue(null);
  join.mockReset().mockResolvedValue(null);
  leave.mockReset().mockResolvedValue(null);
  mocks.useMutation.mockImplementation((reference) => {
    const name = getFunctionName(reference);
    return name === "rooms:join" ? join : name === "rooms:leave" ? leave : null;
  });
  mocks.useQuery.mockImplementation((reference, args) => {
    if (args === "skip") return undefined;
    const name = getFunctionName(reference);
    if (name === "rooms:getByCode") return live.room;
    if (name === "games:listFinished")
      return live.game === undefined
        ? undefined
        : live.game === null
          ? []
          : [{ ...live.game, status: "in_progress" }];
    return undefined;
  });
});

function Entry() {
  const room = entry.useRoomEntry("ABCDEF");
  return (
    <>
      <output>
        {room.kind}
        {room.kind === "member" && ` ${room.view.activeGame?._id ?? "no game"}`}
      </output>
      {room.kind === "needsAuth" && (
        <button onClick={() => void room.joinAsGuest()}>Join</button>
      )}
      {room.kind === "member" && (
        <button onClick={() => void room.leave()}>Leave</button>
      )}
    </>
  );
}

const page = (room: Promise<ServerRoom | null> | null, shown = true) => (
  <entry.RoomEntryAuthContext value={() => ({ ...auth, signIn })}>
    <server.ServerRoomContext value={room}>
      <Suspense fallback={<output>skeleton</output>}>
        {shown && <Entry />}
      </Suspense>
    </server.ServerRoomContext>
  </entry.RoomEntryAuthContext>
);
const shows = () => screen.getByRole("status").textContent;

async function open(room: ServerRoom | null) {
  const pending = Promise.resolve(room);
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(page(pending));
  });
  return {
    rerender: (shown = true) => view.rerender(page(pending, shown)),
  };
}

describe("a Room page the server sent", () => {
  it("shows the member's Room before the browser is connected, then live", async () => {
    const { rerender } = await open(asMember);
    expect(shows()).toBe("member server-game");

    // Signed in, but no Room yet: still the server's.
    auth = { isLoading: false, isAuthenticated: true };
    rerender();
    expect(shows()).toBe("member server-game");

    live.room = roomOf("alex", [alex]);
    rerender();
    expect(shows()).toBe("member server-game");
    live.game = null;
    rerender();
    expect(shows()).toBe("member no game");
    expect(join).not.toHaveBeenCalled();
  });

  it("never goes back to the server's Room once there is a live one", async () => {
    const { rerender } = await open(asMember);
    auth = { isLoading: false, isAuthenticated: true };
    live = { room: roomOf("alex", [alex]), game: null };
    rerender();
    expect(shows()).toBe("member no game");

    auth = { isLoading: true, isAuthenticated: false };
    live = { room: undefined, game: undefined };
    rerender();
    expect(shows()).toBe("loading");
  });

  it("doesn't trust a live Room until auth has settled", async () => {
    const { rerender } = await open(asMember);
    live.room = roomOf(null, []);
    rerender();
    expect(shows()).toBe("member server-game");
  });

  it("is spent once the page is left, even before anything live arrived", async () => {
    const { rerender } = await open(signedOut);
    expect(shows()).toBe("needsAuth");
    rerender(false);
    rerender();
    expect(shows()).toBe("loading");
  });

  it("lets a visitor join as a Guest before auth has settled", async () => {
    const { rerender } = await open(signedOut);
    await act(async () => fireEvent.click(screen.getByText("Join")));
    expect(signIn).toHaveBeenCalledWith("anonymous");
    expect(shows()).toBe("needsAuth");

    auth = { isLoading: false, isAuthenticated: true };
    live.room = roomOf("guest", []);
    rerender();
    expect(shows()).toBe("joining");
    expect(join).toHaveBeenCalledTimes(1);
  });

  it("doesn't rejoin a Room left before auth has settled", async () => {
    const { rerender } = await open(asMember);
    await act(async () => fireEvent.click(screen.getByText("Leave")));
    expect(shows()).toBe("leaving");

    auth = { isLoading: false, isAuthenticated: true };
    live.room = roomOf("alex", []);
    rerender();
    expect(shows()).toBe("leaving");
    expect(join).not.toHaveBeenCalled();
  });

  // What changed between the server reading the Room and the browser's first
  // live answer, and what the page must show for it.
  const signedIn = { isLoading: false, isAuthenticated: true };
  const signedOutAuth = { isLoading: false, isAuthenticated: false };
  it.each<
    [string, ServerRoom, typeof auth, { room: unknown; game?: unknown }, string]
  >([
    [
      "the Game ended",
      asMember,
      signedIn,
      { room: roomOf("alex", [alex]), game: null },
      "member no game",
    ],
    [
      "another Game started",
      asMember,
      signedIn,
      { room: roomOf("alex", [alex]), game: { _id: "next-game" } },
      "member next-game",
    ],
    [
      "a Game started where there was none",
      sent({ ...asMember, activeGame: undefined }),
      signedIn,
      { room: roomOf("alex", [alex]), game: { _id: "next-game" } },
      "member next-game",
    ],
    [
      "the Room ended",
      asMember,
      signedIn,
      { room: endedRoom("alex", [alex]) },
      "ended",
    ],
    [
      "the Room ended before the visitor joined",
      signedOut,
      signedOutAuth,
      { room: endedRoom(null, []) },
      "ended",
    ],
    ["the Room is gone", asMember, signedIn, { room: null }, "notFound"],
    [
      "the member was signed out",
      asMember,
      signedOutAuth,
      { room: roomOf(null, []) },
      "needsAuth",
    ],
    [
      "the member's session ended",
      asMember,
      signedIn,
      { room: roomOf(null, []) },
      "sessionExpired",
    ],
    [
      "the visitor signed in from another tab",
      signedOut,
      signedIn,
      { room: roomOf("alex", []) },
      "joining",
    ],
    [
      "the visitor signed in as a member from another tab",
      signedOut,
      signedIn,
      { room: roomOf("alex", [alex]), game: null },
      "member no game",
    ],
    [
      "the code now has a Room",
      sent({ isAuthenticated: false, data: null }),
      signedOutAuth,
      { room: roomOf(null, []) },
      "needsAuth",
    ],
  ])("follows the browser when %s", async (_, room, nextAuth, next, shown) => {
    const { rerender } = await open(room);
    auth = nextAuth;
    live = { game: undefined, ...next } as typeof live;
    rerender();
    expect(shows()).toBe(shown);
  });

  // As any page load does for someone who isn't in the Room.
  it("goes home when the member left in another tab", async () => {
    const { rerender } = await open(asMember);
    auth = signedIn;
    live.room = roomOf("alex", []);
    rerender();
    rerender();
    expect(shows()).toBe("leftElsewhere");
    expect(join).not.toHaveBeenCalled();
  });

  it("stops showing the server's Room when the browser can't connect", async () => {
    vi.useFakeTimers();
    try {
      const { rerender } = await open(asMember);
      const wait = (ms: number) =>
        act(async () => void vi.advanceTimersByTime(ms));
      await wait(entry.LIVE_ROOM_LIMIT_MS - 1);
      expect(shows()).toBe("member server-game");
      await wait(1);
      expect(shows()).toBe("loading");

      auth = signedIn;
      live = { room: roomOf("alex", [alex]), game: { _id: "live-game" } };
      rerender();
      expect(shows()).toBe("member live-game");
      await wait(entry.LIVE_ROOM_LIMIT_MS);
      expect(shows()).toBe("member live-game");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a leave on screen, however long the browser takes to connect", async () => {
    vi.useFakeTimers();
    try {
      const { rerender } = await open(asMember);
      await act(async () => fireEvent.click(screen.getByText("Leave")));
      await act(
        async () => void vi.advanceTimersByTime(entry.LIVE_ROOM_LIMIT_MS),
      );
      expect(shows()).toBe("leaving");
      auth = signedIn;
      live.room = roomOf("alex", []);
      rerender();
      expect(shows()).toBe("leaving");
      expect(join).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("works it out alone when the server sent nothing", async () => {
    await open(null);
    expect(shows()).toBe("loading");
  });
});

describe("a guess log the server sent", () => {
  const row = (count: number) => ({
    _id: `row${count}`,
    userId: "alex",
    lemma: `word${count}`,
    distance: count,
    source: "guess",
    createdAt: count,
    count,
  });
  const withGuesses = sent({
    ...asMember,
    guesses: {
      entries: [row(1), row(2)],
      players: [],
      isDone: true,
    } as never,
  });

  async function openLog(gameId = "server-game") {
    const { useGuessLog } =
      await import("@/app/(app)/r/[code]/_components/guess-log");
    const browser = { latest: undefined as unknown, revision: 0 };
    const query = vi.fn(async (_: unknown, { after }: { after: number }) => ({
      entries: [1, 2, 3, 4].filter((count) => count >= after).map(row),
      players: [],
      isDone: true,
    }));
    mocks.useConvex.mockReturnValue({ query });
    mocks.useQuery.mockImplementation(() => browser.latest);
    function Log() {
      const log = useGuessLog(gameId as never, browser.revision, []);
      const rows = log && [...log.entries.values()].map((entry) => entry.count);
      return <output>{rows ? rows.join(" ") : "loading"}</output>;
    }
    const pending = Promise.resolve(withGuesses);
    const tree = () => (
      <server.ServerRoomContext value={pending}>
        <Suspense>
          <Log />
        </Suspense>
      </server.ServerRoomContext>
    );
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(tree());
    });
    return {
      loads: () => query.mock.calls.map(([, { after }]) => after),
      hears: async (change: Partial<typeof browser>) => {
        Object.assign(browser, change);
        await act(async () => view.rerender(tree()));
      },
    };
  }

  it("is on screen at once, and isn't loaded again if nothing changed", async () => {
    const { loads, hears } = await openLog();
    expect(shows()).toBe("1 2");
    await hears({ latest: row(2) });
    expect(shows()).toBe("1 2");
    expect(loads()).toEqual([]);
  });

  it("gains a guess made before the browser connected", async () => {
    const { loads, hears } = await openLog();
    await hears({ latest: row(3) });
    expect(shows()).toBe("1 2 3");
    expect(loads()).toEqual([]);
  });

  it("loads only what it lacks when several were made", async () => {
    const { loads, hears } = await openLog();
    await hears({ latest: row(4) });
    expect(shows()).toBe("1 2 3 4");
    expect(loads()).toEqual([2]);
  });

  it("is loaded again when a merge changed who guessed", async () => {
    const { loads, hears } = await openLog();
    await hears({ latest: row(4), revision: 1 });
    expect(shows()).toBe("1 2 3 4");
    expect(loads()).toEqual([0]);
  });

  it("isn't used for another Game", async () => {
    await openLog("next-game");
    expect(shows()).toBe("loading");
  });
});
