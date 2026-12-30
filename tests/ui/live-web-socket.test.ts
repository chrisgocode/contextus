import { BaseConvexClient } from "convex/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveWebSocket } from "@/lib/live-web-socket";

// Stands in for the browser's WebSocket. Closing it does not report a close:
// on a dead network that comes much later, from `closeArrives`.
class FakeWebSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static all: FakeWebSocket[] = [];

  readyState = FakeWebSocket.CONNECTING;
  sent: { type: string }[] = [];
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;

  constructor(readonly url: string) {
    super();
    FakeWebSocket.all.push(this);
    this.addEventListener("open", (event) => this.onopen?.(event));
    this.addEventListener("message", (event) =>
      this.onmessage?.(event as MessageEvent),
    );
    this.addEventListener("close", (event) =>
      this.onclose?.(event as CloseEvent),
    );
  }

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.readyState = FakeWebSocket.CLOSING;
  }

  opens() {
    this.readyState = FakeWebSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  hears(message: object = { type: "Ping" }) {
    this.dispatchEvent(
      new MessageEvent("message", { data: JSON.stringify(message) }),
    );
  }

  closeArrives() {
    this.readyState = FakeWebSocket.CLOSED;
    this.dispatchEvent(new CloseEvent("close", { code: 1006 }));
  }
}

beforeEach(() => {
  FakeWebSocket.all = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.useFakeTimers();
});

afterEach(() => {
  // Drops the listeners of connections a test left open.
  for (const socket of FakeWebSocket.all) socket.closeArrives();
  vi.useRealTimers();
});

const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
// While a device sleeps the clock moves on but timers do not.
const sleep = (n: number) => vi.setSystemTime(Date.now() + n * 1000);
const wake = () => document.dispatchEvent(new Event("visibilitychange"));

function connect(LiveWebSocket = liveWebSocket()!) {
  const ws = new LiveWebSocket("ws://test");
  const onclose = vi.fn();
  ws.onclose = onclose;
  const server = FakeWebSocket.all.at(-1)!;
  return { ws, onclose, server };
}

function connectAndHear(LiveWebSocket?: typeof WebSocket) {
  const connection = connect(LiveWebSocket);
  connection.server.opens();
  connection.server.hears();
  return connection;
}

describe("liveWebSocket", () => {
  it("is undefined on the server", () => {
    vi.stubGlobal("window", undefined);
    expect(liveWebSocket()).toBeUndefined();
  });

  it("keeps a quiet connection that gets its pings, even late ones", async () => {
    const { onclose, server } = connectAndHear();
    for (let i = 0; i < 20; i++) {
      await seconds(i % 2 ? 15 : 24);
      wake();
      server.hears();
    }
    expect(onclose).not.toHaveBeenCalled();
    expect(server.readyState).toBe(WebSocket.OPEN);
  });

  it("reports a silent connection closed once, whatever the browser says later", async () => {
    const { onclose, server } = connectAndHear();
    await seconds(24);
    expect(onclose).not.toHaveBeenCalled();
    await seconds(2);
    expect(onclose).toHaveBeenCalledOnce();
    expect(server.readyState).toBe(WebSocket.CLOSING);

    server.closeArrives();
    await seconds(120);
    wake();
    window.dispatchEvent(new Event("online"));
    expect(onclose).toHaveBeenCalledOnce();
  });

  it("gives up on a connection that never opens", async () => {
    const { onclose } = connect();
    await seconds(26);
    expect(onclose).toHaveBeenCalledOnce();
  });

  it.each([
    ["the tab becomes visible", wake],
    ["the page is shown", () => window.dispatchEvent(new Event("pageshow"))],
  ])("replaces a connection that slept too long when %s", async (_, wakes) => {
    const { onclose } = connectAndHear();
    sleep(40);
    wakes();
    await vi.advanceTimersByTimeAsync(200);
    expect(onclose).toHaveBeenCalledOnce();
  });

  it("keeps a connection whose messages are delivered just after waking", async () => {
    const { onclose, server } = connectAndHear();
    sleep(40);
    wake();
    await vi.advanceTimersByTimeAsync(100);
    server.hears();
    await seconds(20);
    expect(onclose).not.toHaveBeenCalled();
  });

  it("notices a sleep that no event announced", async () => {
    const { onclose } = connectAndHear();
    sleep(40);
    await seconds(5.2);
    expect(onclose).toHaveBeenCalledOnce();
  });

  it("replaces a connection when the network returns, unless it still works", () => {
    const dead = connectAndHear();
    const working = connectAndHear();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    working.server.hears();
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    expect(dead.onclose).toHaveBeenCalledOnce();
    expect(working.onclose).not.toHaveBeenCalled();
  });

  it("gives large results time, first and after a replacement", async () => {
    const LiveWebSocket = liveWebSocket();
    const first = connect(LiveWebSocket);
    first.server.opens();
    await seconds(50);
    expect(first.onclose).not.toHaveBeenCalled();
    first.server.hears();
    await seconds(26);
    expect(first.onclose).toHaveBeenCalledOnce();

    const second = connectAndHear(LiveWebSocket);
    await seconds(50);
    expect(second.onclose).not.toHaveBeenCalled();
    // Settled by now, so silence means a dead connection again.
    second.server.hears();
    await seconds(20);
    second.server.hears();
    await seconds(26);
    expect(second.onclose).toHaveBeenCalledOnce();
  });

  it("leaves no listeners or timers behind once closed", async () => {
    const added: AbortSignal[] = [];
    for (const target of [window, document]) {
      vi.spyOn(target, "addEventListener").mockImplementation(
        (_type, _listener, options) => {
          if (typeof options === "object" && options.signal)
            added.push(options.signal);
        },
      );
    }
    const byClient = connectAndHear();
    byClient.ws.close();
    const byServer = connectAndHear();
    byServer.server.closeArrives();
    const silent = connectAndHear();
    await seconds(26);
    expect(silent.onclose).toHaveBeenCalledOnce();

    expect(added).toHaveLength(9);
    expect(added.every((signal) => signal.aborted)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// The parts of Convex's client the above relies on.
describe("the Convex client on a live WebSocket", () => {
  function startClient() {
    const client = new BaseConvexClient("https://test.convex.cloud", () => {}, {
      webSocketConstructor: liveWebSocket(),
      logger: false,
      unsavedChangesWarning: false,
    });
    const server = FakeWebSocket.all[0];
    server.opens();
    server.hears();
    return { client, server };
  }

  it("reconnects at once when the network returns", async () => {
    const { client } = startClient();
    window.dispatchEvent(new Event("online"));
    expect(FakeWebSocket.all).toHaveLength(2);
    const closed = client.close();
    FakeWebSocket.all[1].closeArrives();
    await closed;
  });

  it("holds an action started right after waking for the new connection", async () => {
    const { client, server } = startClient();
    sleep(40);
    wake();
    await vi.advanceTimersByTimeAsync(200);
    void client.action("guesses:submit", { word: "word" });
    expect(server.sent.map(({ type }) => type)).not.toContain("Action");

    await seconds(1.5);
    expect(FakeWebSocket.all).toHaveLength(2);
    FakeWebSocket.all[1].opens();
    expect(FakeWebSocket.all[1].sent.map(({ type }) => type)).toContain(
      "Action",
    );
    const closed = client.close();
    FakeWebSocket.all[1].closeArrives();
    await closed;
  });
});
