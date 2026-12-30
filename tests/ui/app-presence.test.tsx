import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppPresence } from "@/app/_components/AppPresence";
import {
  HIDDEN_GRACE_MS,
  usePresenceLease,
} from "@/app/_components/use-presence-lease";
import {
  PRESENCE_LEASE_MS,
  PRESENCE_RENEW_MS,
} from "@/convex/lib/presenceTiming";
import { act, render } from "./test-utils";

const convex = vi.hoisted(() => ({
  connect: vi.fn(),
  renew: vi.fn(),
  disconnect: vi.fn(),
  useConvexAuth: vi.fn(),
  useQuery: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvex: () => ({ url: "https://convex.test" }),
    useQuery: convex.useQuery,
    useMutation: (reference: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(reference).replace("presence:", "");
      if (name === "connect" || name === "renew" || name === "disconnect")
        return convex[name];
      throw new Error(`Unexpected mutation: ${name}`);
    },
  };
});

vi.mock("@/lib/use-session-auth", () => ({
  useSessionAuth: convex.useConvexAuth,
}));

const sendBeacon = vi.fn();

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

function signInAs(user: { _id: string; isAnonymous: boolean } | null) {
  convex.useConvexAuth.mockReturnValue({ isAuthenticated: user !== null });
  convex.useQuery.mockReturnValue(user ?? undefined);
}

const alice = { _id: "alice", isAnonymous: false };
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const fire = (type: string) =>
  act(async () => {
    window.dispatchEvent(new Event(type));
  });

function RoomPresence({ roomId = "room" }: { roomId?: string }) {
  usePresenceLease("alice", roomId as never);
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  let leases = 0;
  convex.connect.mockReset().mockImplementation(async () => `lease${++leases}`);
  convex.renew.mockReset().mockResolvedValue(true);
  convex.disconnect.mockReset().mockResolvedValue(null);
  Object.defineProperty(navigator, "sendBeacon", {
    configurable: true,
    value: sendBeacon,
  });
});

afterEach(() => {
  setHidden(false);
  vi.useRealTimers();
});

describe("AppPresence", () => {
  it("connects once, renews well within the lease, and disconnects on close", async () => {
    signInAs(alice);
    const { unmount } = render(<AppPresence />);
    await advance(0);
    expect(convex.connect.mock.calls).toEqual([[{}]]);
    expect(PRESENCE_RENEW_MS * 2).toBeLessThan(PRESENCE_LEASE_MS);

    await advance(3 * PRESENCE_RENEW_MS);
    expect(convex.renew.mock.calls).toEqual(
      Array.from({ length: 3 }, () => [{ leaseId: "lease1" }]),
    );
    expect(convex.connect).toHaveBeenCalledTimes(1);

    unmount();
    expect(convex.disconnect.mock.calls).toEqual([[{ leaseId: "lease1" }]]);
    await advance(3 * PRESENCE_RENEW_MS);
    expect(convex.renew).toHaveBeenCalledTimes(3);
  });

  it("stays connected in a background tab", async () => {
    signInAs(alice);
    render(<AppPresence />);
    await advance(0);
    act(() => setHidden(true));
    await advance(PRESENCE_RENEW_MS);
    expect(convex.renew).toHaveBeenCalledTimes(1);
    expect(convex.disconnect).not.toHaveBeenCalled();
  });

  it("connects again when its lease has lapsed", async () => {
    signInAs(alice);
    const { unmount } = render(<AppPresence />);
    await advance(0);
    convex.renew.mockResolvedValueOnce(false);
    await advance(PRESENCE_RENEW_MS);
    expect(convex.connect).toHaveBeenCalledTimes(2);
    unmount();
    expect(convex.disconnect.mock.calls).toEqual([[{ leaseId: "lease2" }]]);
  });

  it("retries soon after a failure, keeping the lease it has", async () => {
    convex.connect.mockRejectedValueOnce(new Error("offline"));
    signInAs(alice);
    const { unmount } = render(<AppPresence />);
    await advance(10_000);
    expect(convex.connect).toHaveBeenCalledTimes(2);
    convex.renew.mockRejectedValueOnce(new Error("offline"));
    await advance(PRESENCE_RENEW_MS);
    await advance(10_000);
    expect(convex.renew).toHaveBeenCalledTimes(2);
    expect(convex.connect).toHaveBeenCalledTimes(2);
    unmount();
    expect(convex.disconnect).toHaveBeenCalledTimes(1);
  });

  it("checks in as soon as a suspended tab wakes up", async () => {
    signInAs(alice);
    render(<AppPresence />);
    await advance(0);
    act(() => setHidden(true));
    act(() => setHidden(false));
    await advance(0);
    expect(convex.renew).not.toHaveBeenCalled();
    // Timers don't run while suspended; only the clock moves.
    act(() => setHidden(true));
    vi.setSystemTime(Date.now() + 2 * PRESENCE_LEASE_MS);
    act(() => setHidden(false));
    await advance(0);
    expect(convex.renew).toHaveBeenCalledTimes(1);
  });

  it("disconnects with a beacon when the page goes away, and returns with it", async () => {
    signInAs(alice);
    render(<AppPresence />);
    await advance(0);
    await fire("pagehide");
    expect(sendBeacon).toHaveBeenCalledWith(
      "https://convex.test/api/mutation",
      expect.any(Blob),
    );
    const blob = sendBeacon.mock.calls[0][1] as Blob;
    expect(blob.type).toBe("application/json");
    const body = new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
    await advance(PRESENCE_RENEW_MS);
    expect(JSON.parse(await body)).toEqual({
      path: "presence:disconnect",
      args: { leaseId: "lease1" },
    });
    expect(convex.renew).not.toHaveBeenCalled();
    expect(convex.disconnect).not.toHaveBeenCalled();

    await fire("pageshow");
    await fire("pageshow");
    expect(convex.connect).toHaveBeenCalledTimes(2);
  });

  it("releases a lease that arrives after the tab stopped", async () => {
    const late = Promise.withResolvers<string>();
    convex.connect.mockReturnValueOnce(late.promise);
    signInAs(alice);
    const { unmount } = render(<AppPresence />);
    unmount();
    expect(convex.disconnect).not.toHaveBeenCalled();
    await act(async () => late.resolve("late"));
    expect(convex.disconnect.mock.calls).toEqual([[{ leaseId: "late" }]]);
    await advance(PRESENCE_RENEW_MS);
    expect(convex.renew).not.toHaveBeenCalled();
  });

  it("keeps a late lease of the previous user away from the next one", async () => {
    const late = Promise.withResolvers<string>();
    convex.connect.mockReturnValueOnce(late.promise);
    signInAs(alice);
    const { rerender } = render(<AppPresence />);
    signInAs({ _id: "bob", isAnonymous: false });
    rerender(<AppPresence />);
    await advance(0);
    await act(async () => late.resolve("alices"));
    expect(convex.disconnect.mock.calls).toEqual([[{ leaseId: "alices" }]]);
    await advance(PRESENCE_RENEW_MS);
    expect(convex.renew.mock.calls).toEqual([[{ leaseId: "lease1" }]]);
  });

  it("disconnects on sign-out even while the user query is cached", async () => {
    signInAs(alice);
    const { rerender } = render(<AppPresence />);
    await advance(0);
    convex.useConvexAuth.mockReturnValue({ isAuthenticated: false });
    rerender(<AppPresence />);
    expect(convex.disconnect).toHaveBeenCalledWith({ leaseId: "lease1" });
  });

  it.each([
    ["a Guest", { _id: "guest", isAnonymous: true }],
    ["a signed-out visitor", null],
  ])("sends nothing for %s", async (_, user) => {
    signInAs(user);
    render(<AppPresence />);
    await advance(PRESENCE_RENEW_MS);
    expect(convex.connect).not.toHaveBeenCalled();
  });
});

describe("Room presence", () => {
  it("connects to the Room and moves when the Room changes", async () => {
    const { rerender } = render(<RoomPresence />);
    await advance(0);
    rerender(<RoomPresence roomId="next" />);
    await advance(0);
    expect(convex.connect.mock.calls).toEqual([
      [{ roomId: "room" }],
      [{ roomId: "next" }],
    ]);
    expect(convex.disconnect.mock.calls).toEqual([[{ leaseId: "lease1" }]]);
  });

  it("sits out a quick look at another tab but not a long one", async () => {
    render(<RoomPresence />);
    await advance(0);
    act(() => setHidden(true));
    await advance(HIDDEN_GRACE_MS - 1);
    act(() => setHidden(false));
    await advance(HIDDEN_GRACE_MS);
    expect(convex.disconnect).not.toHaveBeenCalled();
    expect(convex.connect).toHaveBeenCalledTimes(1);

    act(() => setHidden(true));
    await advance(HIDDEN_GRACE_MS);
    expect(convex.disconnect.mock.calls).toEqual([[{ leaseId: "lease1" }]]);
    act(() => setHidden(false));
    await advance(0);
    expect(convex.connect).toHaveBeenCalledTimes(2);
  });
});
