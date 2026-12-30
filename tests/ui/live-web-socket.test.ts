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

  sentTypes() {
    return this.sent.map(({ type }) => type);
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

// A connection whose server has shown that it pings in time.
async function connectAndPing(LiveWebSocket?: typeof WebSocket) {
  const connection = connect(LiveWebSocket);
  connection.server.opens();
  await seconds(15);
  connection.server.hears();
  return connection;
}

describe("liveWebSocket", () => {
  it("is undefined on the server", () => {
    vi.stubGlobal("window", undefined);
    expect(liveWebSocket()).toBeUndefined();
  });

  it("keeps a quiet connection that gets its pings, even late ones", async () => {
    const { onclose, server } = await connectAndPing();
    for (let i = 0; i < 20; i++) {
      await seconds(i % 2 ? 15 : 24);
      wake();
      server.hears();
    }
    expect(onclose).not.toHaveBeenCalled();
    expect(server.readyState).toBe(WebSocket.OPEN);
  });

  it("reports a silent connection closed once, whatever the browser says later", async () => {
    const { onclose, server } = await connectAndPing();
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

  it.each([
    ["nothing was heard", () => {}],
    [
      "a Ping came too late",
      async (server: FakeWebSocket) => {
        await seconds(40);
        server.hears();
      },
    ],
    [
      "something other than a Ping came in time",
      async (server: FakeWebSocket) => {
        await seconds(15);
        server.hears({ type: "Transition" });
      },
    ],
  ])("keeps to Convex's own limit while %s", async (_, before) => {
    const { onclose, server } = connect();
    server.opens();
    await before(server);
    sleep(50);
    wake();
    await seconds(9);
    expect(onclose).not.toHaveBeenCalled();
    await seconds(2);
    expect(onclose).toHaveBeenCalledOnce();
  });

  it("does without the short limit for a while once it has run out", async () => {
    const LiveWebSocket = liveWebSocket();
    const first = await connectAndPing(LiveWebSocket);
    await seconds(26);
    expect(first.onclose).toHaveBeenCalledOnce();

    const second = await connectAndPing(LiveWebSocket);
    await seconds(55);
    expect(second.onclose).not.toHaveBeenCalled();
    for (let i = 0; i < 120; i++) {
      second.server.hears();
      await seconds(15);
    }
    second.server.hears();
    await seconds(26);
    expect(second.onclose).toHaveBeenCalledOnce();
  });

  it.each([
    ["the tab becomes visible", wake],
    ["the page is shown", () => window.dispatchEvent(new Event("pageshow"))],
  ])(
    "replaces a connection that slept too long every time %s",
    async (_, wakes) => {
      const LiveWebSocket = liveWebSocket();
      for (let i = 0; i < 3; i++) {
        const { onclose } = await connectAndPing(LiveWebSocket);
        sleep(40);
        wakes();
        await vi.advanceTimersByTimeAsync(200);
        expect(onclose).toHaveBeenCalledOnce();
      }
    },
  );

  it("keeps a connection whose messages are delivered just after waking", async () => {
    const { onclose, server } = await connectAndPing();
    sleep(40);
    wake();
    await vi.advanceTimersByTimeAsync(100);
    server.hears();
    await seconds(20);
    expect(onclose).not.toHaveBeenCalled();
  });

  it("notices a sleep that no event announced", async () => {
    const { onclose } = await connectAndPing();
    sleep(40);
    await seconds(5.2);
    expect(onclose).toHaveBeenCalledOnce();
  });

  it("replaces a connection when the network returns, unless it still works", () => {
    const dead = connect();
    dead.server.opens();
    const working = connect();
    working.server.opens();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    working.server.hears();
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    expect(dead.onclose).toHaveBeenCalledOnce();
    expect(working.onclose).not.toHaveBeenCalled();
  });

  it("lets a request under way be answered when the network returns", async () => {
    const answered = connect();
    const lost = connect();
    for (const { ws, server } of [answered, lost]) {
      server.opens();
      ws.send("{}");
    }
    await seconds(1);
    window.dispatchEvent(new Event("online"));
    await seconds(4);
    expect(lost.onclose).not.toHaveBeenCalled();
    answered.server.hears({ type: "ActionResponse" });
    await seconds(2);
    expect(lost.onclose).toHaveBeenCalledOnce();
    expect(answered.onclose).not.toHaveBeenCalled();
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
    const byClient = connect();
    byClient.ws.close();
    const byServer = connect();
    byServer.server.closeArrives();
    const silent = await connectAndPing();
    await seconds(26);
    expect(silent.onclose).toHaveBeenCalledOnce();

    expect(added).toHaveLength(9);
    expect(added.every((signal) => signal.aborted)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// The parts of Convex's client the above relies on.
describe("the Convex client on a live WebSocket", () => {
  let client: BaseConvexClient;

  function startClient(webSocketConstructor = liveWebSocket()) {
    client = new BaseConvexClient("https://test.convex.cloud", () => {}, {
      webSocketConstructor,
      logger: false,
      unsavedChangesWarning: false,
    });
    return FakeWebSocket.all[0];
  }

  afterEach(async () => {
    const closed = client.close();
    FakeWebSocket.all.at(-1)!.closeArrives();
    await closed;
  });

  // Two idle hours. A server that never pings makes Convex itself reconnect
  // every minute, so what counts is that this adds nothing to that.
  it.each([15, 40, Infinity])(
    "adds no reconnects while idle with a ping every %s s",
    async (pingEvery) => {
      async function idle(webSocketConstructor?: typeof WebSocket) {
        FakeWebSocket.all = [];
        startClient(webSocketConstructor);
        let quietFor = 0;
        for (let second = 0; second < 7200; second++) {
          const server = FakeWebSocket.all.at(-1)!;
          if (server.readyState === FakeWebSocket.CONNECTING) {
            server.opens();
            quietFor = 0;
          } else if (++quietFor >= pingEvery) {
            server.hears();
            quietFor = 0;
          }
          await seconds(1);
        }
        return FakeWebSocket.all.length - 1;
      }
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      const plain = await idle(WebSocket);
      const closed = client.close();
      FakeWebSocket.all.at(-1)!.closeArrives();
      await closed;
      const live = await idle(liveWebSocket());
      expect(live).toBe(plain);
      if (pingEvery < 60) expect(live).toBe(0);
    },
  );

  it("reconnects at once when the network returns", () => {
    startClient().opens();
    sleep(11);
    window.dispatchEvent(new Event("online"));
    expect(FakeWebSocket.all).toHaveLength(2);
  });

  it("holds an action started right after waking for the new connection", async () => {
    const server = startClient();
    server.opens();
    await seconds(15);
    server.hears();
    sleep(40);
    wake();
    await vi.advanceTimersByTimeAsync(200);
    void client.action("guesses:submit", { word: "word" }).catch(() => {});
    expect(server.sentTypes()).not.toContain("Action");

    await seconds(1.5);
    expect(FakeWebSocket.all).toHaveLength(2);
    FakeWebSocket.all[1].opens();
    expect(FakeWebSocket.all[1].sentTypes()).toContain("Action");
  });

  // useSubmitGuess goes by these words.
  it("says so when it loses the connection of an action", async () => {
    startClient().opens();
    const lost = client.action("guesses:submit", { word: "word" });
    const says = expect(lost).rejects.toThrow(
      "Connection lost while action was in flight",
    );
    FakeWebSocket.all[0].closeArrives();
    await seconds(2);
    FakeWebSocket.all[1].opens();
    await says;
  });
});
