// How long Convex lets a connection be silent before it replaces it.
const CONVEX_LIMIT_MS = 60_000;
// Convex sends a Ping once it has sent nothing for 15 s. The 10 s on top leave
// room for a few lost packets in a row on a bad mobile link.
const SHORT_LIMIT_MS = 25_000;
const PING = '{"type":"Ping"}';
// After the short limit ran out on a page that was awake, how long to do
// without it. If it was wrong, it must not be wrong over and over.
const SHORT_LIMIT_PAUSE_MS = 30 * 60_000;
// Timers may stand still while a device sleeps, so look at the clock often.
const CHECK_EVERY_MS = 5_000;
// After a page wakes, messages that did arrive can be delivered just after the
// timers and events that would call the connection silent.
const CONFIRM_MS = 200;
// Something sent this recently may still be waiting for its answer, and gets
// this long to receive it when the network returns.
const RECENTLY_SENT_MS = 10_000;
const ANSWER_MS = 5_000;

/**
 * A WebSocket for the Convex client that notices when the connection died
 * without a word, as it does when a phone sleeps or changes networks. Convex
 * waits 60 s before it replaces such a connection, and until then shows no
 * updates. This one reports itself closed sooner, and Convex then reconnects
 * as it does after any lost connection.
 *
 * Returns undefined on the server, where nothing connects.
 */
export function liveWebSocket(): typeof WebSocket | undefined {
  if (typeof window === "undefined") return undefined;

  let shortLimitFrom = 0;

  return class LiveWebSocket extends WebSocket {
    // Shortened once a Ping shows that this server breaks a silence in time.
    #limit = CONVEX_LIMIT_MS;
    #heardAt = Date.now();
    #heardWhileOffline = false;
    #sentAt = 0;
    #timer: ReturnType<typeof setTimeout> | undefined;
    #listeners = new AbortController();

    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      const { signal } = this.#listeners;
      this.addEventListener("open", () => (this.#heardAt = Date.now()), {
        signal,
      });
      this.addEventListener("message", ({ data }) => this.#hear(data), {
        signal,
      });
      this.addEventListener("close", () => this.#unwatch(), { signal });

      const wake = () => this.#check({ woke: true });
      document.addEventListener("visibilitychange", wake, { signal });
      window.addEventListener("pageshow", wake, { signal });
      // Capture runs this before Convex's own listener, which reconnects at
      // once if it finds the connection closed and otherwise does nothing.
      window.addEventListener("online", () => this.#backOnline(), {
        signal,
        capture: true,
      });
      this.#check();
    }

    override send(data: Parameters<WebSocket["send"]>[0]) {
      this.#sentAt = Date.now();
      super.send(data);
    }

    override close(code?: number, reason?: string) {
      this.#unwatch();
      super.close(code, reason);
    }

    #hear(data: unknown) {
      const now = Date.now();
      const inTime = now - this.#heardAt < SHORT_LIMIT_MS;
      if (data === PING && inTime && now >= shortLimitFrom)
        this.#limit = SHORT_LIMIT_MS;
      this.#heardAt = now;
      this.#heardWhileOffline = !navigator.onLine;
    }

    // A connection rarely outlives the network it was made on, and an idle one
    // costs little to replace. One with a request under way first gets the
    // chance to show that it did, since Convex fails actions it loses.
    #backOnline() {
      if (this.#heardWhileOffline) {
        this.#heardWhileOffline = false;
        return;
      }
      const now = Date.now();
      if (now - this.#sentAt > RECENTLY_SENT_MS) {
        this.#giveUp();
        return;
      }
      setTimeout(() => {
        if (!this.#listeners.signal.aborted && this.#heardAt < now)
          this.#giveUp();
      }, ANSWER_MS);
    }

    #check({ woke = false, confirmed = false } = {}) {
      clearTimeout(this.#timer);
      const silence = Date.now() - this.#heardAt;
      const left = this.#limit - silence;
      if (left > 0) {
        this.#timer = setTimeout(
          () => this.#check(),
          Math.min(left, CHECK_EVERY_MS),
        );
      } else if (!confirmed) {
        this.#timer = setTimeout(
          () => this.#check({ woke, confirmed: true }),
          CONFIRM_MS,
        );
      } else {
        // Waking takes a person each time, so it can't repeat on its own.
        if (!woke && silence < CONVEX_LIMIT_MS)
          shortLimitFrom = Date.now() + SHORT_LIMIT_PAUSE_MS;
        this.#giveUp();
      }
    }

    // On a dead network the browser reports a close only after a long wait, so
    // report it here and ignore the browser's own report when it comes.
    #giveUp() {
      const { onclose } = this;
      this.onopen = this.onmessage = this.onerror = this.onclose = null;
      this.close();
      onclose?.call(
        this,
        // The reason Convex gives when it finds a silent connection itself.
        new CloseEvent("close", { code: 1006, reason: "InactiveServer" }),
      );
    }

    #unwatch() {
      clearTimeout(this.#timer);
      this.#listeners.abort();
    }
  };
}
