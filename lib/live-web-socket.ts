// Convex sends a Ping once it has sent nothing for 15 s, so an open connection
// that stays quiet for longer than this is dead. The 10 s on top leave room for
// a few lost packets in a row on a bad mobile link.
const SILENCE_LIMIT_MS = 25_000;
// Convex's own limit, for when a large result may still be on its way: the
// browser says nothing about a message until all of it has arrived.
const PATIENT_LIMIT_MS = 60_000;
// Timers may stand still while a device sleeps, so look at the clock often.
const CHECK_EVERY_MS = 5_000;
// After a page wakes, messages that did arrive can be delivered just after the
// timers and events that would call the connection silent.
const CONFIRM_MS = 200;

/**
 * A WebSocket for the Convex client that notices when the connection died
 * without a word, as it does when a phone sleeps or changes networks. Convex
 * waits 60 s before it replaces such a connection, and until then shows no
 * updates and fails every guess. This one reports itself closed much sooner,
 * and Convex then reconnects as it does after any lost connection.
 *
 * Returns undefined on the server, where nothing connects.
 */
export function liveWebSocket(): typeof WebSocket | undefined {
  if (typeof window === "undefined") return undefined;

  // Whether the last connection was given up while open. If a slow download
  // was the reason, giving up on its replacement too would never let it finish.
  let gaveUpEarly = false;

  return class LiveWebSocket extends WebSocket {
    #openedAt = Date.now();
    #heardAt = this.#openedAt;
    #heard = false;
    #heardWhileOffline = false;
    #patient = gaveUpEarly;
    #timer: ReturnType<typeof setTimeout> | undefined;
    #listeners = new AbortController();

    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      gaveUpEarly = false;
      const { signal } = this.#listeners;
      this.addEventListener(
        "open",
        () => (this.#openedAt = this.#heardAt = Date.now()),
        { signal },
      );
      this.addEventListener(
        "message",
        () => {
          this.#heardAt = Date.now();
          this.#heard = true;
          this.#heardWhileOffline = !navigator.onLine;
        },
        { signal },
      );
      this.addEventListener("close", () => this.#unwatch(), { signal });

      const check = () => this.#check();
      document.addEventListener("visibilitychange", check, { signal });
      window.addEventListener("pageshow", check, { signal });
      // Capture runs this before Convex's own listener, which reconnects at
      // once if it finds the connection closed and otherwise does nothing.
      window.addEventListener("online", () => this.#backOnline(), {
        signal,
        capture: true,
      });
      this.#check();
    }

    override close(code?: number, reason?: string) {
      this.#unwatch();
      super.close(code, reason);
    }

    // A connection rarely outlives the network it was made on, and nothing
    // cheap can prove that it did, unless it was heard from in between.
    #backOnline() {
      if (this.#heardWhileOffline) this.#heardWhileOffline = false;
      else this.#giveUp();
    }

    #limit() {
      if (this.readyState === WebSocket.CONNECTING) return SILENCE_LIMIT_MS;
      const isNew = this.#heardAt - this.#openedAt < PATIENT_LIMIT_MS;
      return !this.#heard || (this.#patient && isNew)
        ? PATIENT_LIMIT_MS
        : SILENCE_LIMIT_MS;
    }

    #check(confirmed = false) {
      clearTimeout(this.#timer);
      const silence = Date.now() - this.#heardAt;
      const left = this.#limit() - silence;
      if (left > 0) {
        this.#timer = setTimeout(
          () => this.#check(),
          Math.min(left, CHECK_EVERY_MS),
        );
      } else if (!confirmed) {
        this.#timer = setTimeout(() => this.#check(true), CONFIRM_MS);
      } else {
        gaveUpEarly =
          this.readyState === WebSocket.OPEN && silence < PATIENT_LIMIT_MS;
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
