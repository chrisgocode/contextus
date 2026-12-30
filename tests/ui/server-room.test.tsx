import { getFunctionName } from "convex/server";
import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomEntryAuth } from "@/app/(app)/r/[code]/_components/room-entry";
import type { ServerRoom } from "@/app/(app)/r/[code]/_components/server-room";
import { act, fireEvent, render, screen } from "./test-utils";

const mocks = vi.hoisted(() => ({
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
let live: { room: unknown; game: unknown };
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
      return live.game === null ? [] : live.game;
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

  it("works it out alone when the server sent nothing", async () => {
    await open(null);
    expect(shows()).toBe("loading");
  });
});
