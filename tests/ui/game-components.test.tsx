import { getFunctionName } from "convex/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { appError } from "@/convex/lib/errors";
import { GuessInput } from "@/app/(app)/r/[code]/_components/GuessInput";
import { GuessList } from "@/app/(app)/r/[code]/_components/GuessList";
import type { GuessEntry } from "@/app/(app)/r/[code]/_components/guess-log";
import { loadCalendar } from "@/app/(app)/r/[code]/_components/calendar-loader";
import { GameSetupCalendar } from "@/app/(app)/r/[code]/_components/GameSetupCalendar";
import { HintGiveupBar } from "@/app/(app)/r/[code]/_components/HintGiveupBar";
import { AssistSheet } from "@/app/(app)/r/[code]/_components/AssistSheet";
import {
  HostRequestList,
  HostRequestRows,
} from "@/app/(app)/r/[code]/_components/HostRequestRows";
import { RequestRows } from "@/app/(app)/r/[code]/_components/RequestRows";
import { testIds } from "@/lib/test-ids";
import { toast } from "sonner";
import { fakeRequests, RequestsProvider } from "./fake-requests";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from "./test-utils";

const convex = vi.hoisted(() => ({
  useAction: vi.fn(),
  useMutation: vi.fn(),
  useConvex: vi.fn(),
  useQuery: vi.fn(),
}));

vi.mock("convex/react", () => convex);
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
});

describe("GuessInput", () => {
  it("submits a trimmed non-empty guess and clears the field", async () => {
    const submit = vi.fn().mockResolvedValue({
      lemma: "apple",
      unlockedAchievementIds: [],
      won: false,
    });
    convex.useAction.mockReturnValue(submit);
    const user = userEvent.setup();

    render(
      <GuessInput
        gameId={"game" as never}
        onAchievementsUnlocked={vi.fn()}
        onDuplicate={vi.fn()}
      />,
    );
    const input = screen.getByPlaceholderText("Type a word…");
    await user.type(input, "apple");
    await user.click(screen.getByRole("button", { name: "Guess" }));

    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith({ gameId: "game", word: "apple" }),
    );
    expect(input).toHaveValue("");
  });

  it("keeps an unsent guess across reloads until it is submitted", async () => {
    const submit = vi.fn().mockResolvedValue({
      lemma: "apple",
      unlockedAchievementIds: [],
      won: false,
    });
    convex.useAction.mockReturnValue(submit);
    const user = userEvent.setup();

    const first = render(
      <GuessInput
        gameId={"game" as never}
        onAchievementsUnlocked={vi.fn()}
        onDuplicate={vi.fn()}
      />,
    );
    await user.type(screen.getByPlaceholderText("Type a word…"), "apple");
    first.unmount();

    render(
      <GuessInput
        gameId={"other" as never}
        onAchievementsUnlocked={vi.fn()}
        onDuplicate={vi.fn()}
      />,
    );
    expect(screen.getByPlaceholderText("Type a word…")).toHaveValue("");
    cleanup();

    render(
      <GuessInput
        gameId={"game" as never}
        onAchievementsUnlocked={vi.fn()}
        onDuplicate={vi.fn()}
      />,
    );
    const input = screen.getByPlaceholderText("Type a word…");
    expect(input).toHaveValue("apple");
    await user.click(screen.getByRole("button", { name: "Guess" }));
    await waitFor(() => expect(input).toHaveValue(""));
    cleanup();

    render(
      <GuessInput
        gameId={"game" as never}
        onAchievementsUnlocked={vi.fn()}
        onDuplicate={vi.fn()}
      />,
    );
    expect(screen.getByPlaceholderText("Type a word…")).toHaveValue("");
  });

  describe("when the connection is lost before the answer", () => {
    const lost = new Error(
      "[CONVEX A(guesses:submit)] Connection lost while action was in flight",
    );

    async function guess(submit: () => Promise<unknown>) {
      convex.useAction.mockReturnValue(submit);
      const onDuplicate = vi.fn();
      const view = render(
        <GuessInput
          gameId={"game" as never}
          onAchievementsUnlocked={vi.fn()}
          onDuplicate={onDuplicate}
        />,
      );
      const user = userEvent.setup();
      const input = screen.getByPlaceholderText("Type a word…");
      await user.type(input, "apple{Enter}");
      return { input, onDuplicate, view };
    }

    it("sends the guess again, and accepts one that had landed", async () => {
      const submit = vi.fn().mockRejectedValueOnce(lost).mockResolvedValue({
        lemma: "apple",
        distance: 5,
        won: false,
        alreadyGuessed: true,
        message: "The word was already guessed.",
        unlockedAchievementIds: [],
      });
      const { input, onDuplicate } = await guess(submit);
      await waitFor(() => expect(input).toHaveValue(""));
      expect(submit.mock.calls).toEqual([
        [{ gameId: "game", word: "apple" }],
        [{ gameId: "game", word: "apple" }],
      ]);
      expect(onDuplicate).not.toHaveBeenCalledWith("apple");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("celebrates a win that only the second try landed", async () => {
      const submit = vi.fn().mockRejectedValueOnce(lost).mockResolvedValue({
        lemma: "apple",
        distance: 1,
        won: true,
        unlockedAchievementIds: [],
      });
      await guess(submit);
      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith("You got it: apple!"),
      );
    });

    it.each([
      ["the word is unknown", { message: "Unknown word.", won: false }, null],
      ["the Game has ended", null, appError("gameEnded")],
      ["the connection is lost again", null, lost],
    ])("shows the second answer when %s", async (_, answer, error) => {
      const submit = vi.fn().mockRejectedValueOnce(lost);
      if (error) submit.mockRejectedValue(error);
      else submit.mockResolvedValue({ ...answer, unlockedAchievementIds: [] });
      const { input } = await guess(submit);
      expect(await screen.findByRole("alert")).toHaveTextContent(
        /Unknown word|already ended|Try again/,
      );
      expect(input).toHaveValue("apple");
      expect(submit).toHaveBeenCalledTimes(2);
    });

    it("doesn't send it again for other errors", async () => {
      const submit = vi.fn().mockRejectedValue(new Error("Server Error"));
      await guess(submit);
      await screen.findByRole("alert");
      expect(submit).toHaveBeenCalledOnce();
    });

    it("doesn't send it again once the form is gone", async () => {
      let lose!: () => void;
      const submit = vi.fn(
        () => new Promise((_, reject) => (lose = () => reject(lost))),
      );
      const { view } = await guess(submit);
      view.unmount();
      await act(async () => lose());
      expect(submit).toHaveBeenCalledOnce();
    });
  });

  it.each(["accepted", "duplicate", "unknown", "failed"])(
    "ignores a stale %s completion after the Game changes",
    async (outcome) => {
      let resolve!: (value: unknown) => void;
      let reject!: (reason: Error) => void;
      convex.useAction.mockReturnValue(
        vi.fn(
          () =>
            new Promise((yes, no) => {
              resolve = yes;
              reject = no;
            }),
        ),
      );
      const duplicate = vi.fn();
      const achievements = vi.fn();
      const form = (game: string) => (
        <GuessInput
          gameId={game as never}
          onDuplicate={duplicate}
          onAchievementsUnlocked={achievements}
        />
      );
      const view = render(form("old"));
      const user = userEvent.setup();
      await user.type(screen.getByPlaceholderText("Type a word…"), "apple");
      await user.click(screen.getByRole("button", { name: "Guess" }));
      sessionStorage.setItem("guess-draft:new", "pear");
      view.rerender(form("new"));
      expect(screen.getByPlaceholderText("Type a word…")).toHaveValue("pear");
      duplicate.mockClear();
      await act(async () => {
        if (outcome === "failed") reject(new Error("offline"));
        else
          resolve(
            outcome === "duplicate"
              ? { alreadyGuessed: true, lemma: "apple" }
              : outcome === "unknown"
                ? { message: "Unknown word." }
                : { lemma: "apple", won: false, unlockedAchievementIds: [] },
          );
      });
      expect(screen.getByPlaceholderText("Type a word…")).toHaveValue("pear");
      expect(sessionStorage.getItem("guess-draft:new")).toBe("pear");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(duplicate).not.toHaveBeenCalled();
    },
  );

  it("submits only once while a Guess is pending", async () => {
    const submit = vi.fn(() => new Promise(() => {}));
    convex.useAction.mockReturnValue(submit);
    render(
      <GuessInput
        gameId={"game" as never}
        onDuplicate={vi.fn()}
        onAchievementsUnlocked={vi.fn()}
      />,
    );
    await userEvent
      .setup()
      .type(screen.getByPlaceholderText("Type a word…"), "apple");
    const form = screen.getByRole("button", { name: "Guess" }).closest("form")!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("clears duplicate drafts, highlights the lemma, and restores focus", async () => {
    convex.useAction.mockReturnValue(
      vi.fn().mockResolvedValue({ alreadyGuessed: true, lemma: "dog" }),
    );
    const duplicate = vi.fn();
    render(
      <GuessInput
        gameId={"game" as never}
        onDuplicate={duplicate}
        onAchievementsUnlocked={vi.fn()}
      />,
    );
    const input = screen.getByPlaceholderText("Type a word…");
    await userEvent.setup().type(input, "dogs");
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Guess" }));
    expect(duplicate).toHaveBeenLastCalledWith("dog");
    expect(input).toHaveValue("");
    expect(sessionStorage.getItem("guess-draft:game")).toBeNull();
    expect(input).toHaveFocus();
  });

  it.each(["unknown", "failed"])(
    "retains a %s draft and clears the error on editing",
    async (outcome) => {
      const submit = vi.fn();
      if (outcome === "unknown")
        submit.mockResolvedValue({ message: "Unknown word." });
      else submit.mockRejectedValue(new Error("offline"));
      convex.useAction.mockReturnValue(submit);
      render(
        <GuessInput
          gameId={"game" as never}
          onDuplicate={vi.fn()}
          onAchievementsUnlocked={vi.fn()}
        />,
      );
      const input = screen.getByPlaceholderText("Type a word…");
      const user = userEvent.setup();
      await user.type(input, "pear");
      await user.click(screen.getByRole("button", { name: "Guess" }));
      expect(await screen.findByRole("alert")).toBeVisible();
      expect(input).toHaveValue("pear");
      expect(input).toHaveFocus();
      expect(sessionStorage.getItem("guess-draft:game")).toBe("pear");
      await user.type(input, "s");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(sessionStorage.getItem("guess-draft:game")).toBe("pears");
    },
  );

  it.each(["accepted", "duplicate"])(
    "protects a remounted draft from an unmounted %s completion",
    async (outcome) => {
      let finish!: (value: unknown) => void;
      const submit = vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      convex.useAction.mockReturnValue(submit);
      const duplicate = vi.fn();
      const achievements = vi.fn();
      const form = (
        <GuessInput
          gameId={"game" as never}
          onDuplicate={duplicate}
          onAchievementsUnlocked={achievements}
        />
      );
      const first = render(form);
      const user = userEvent.setup();
      await user.type(screen.getByPlaceholderText("Type a word…"), "apple");
      await user.click(screen.getByRole("button", { name: "Guess" }));
      first.unmount();
      render(form);
      expect(screen.getByPlaceholderText("Type a word…")).toHaveValue("apple");
      await user.clear(screen.getByPlaceholderText("Type a word…"));
      await user.type(screen.getByPlaceholderText("Type a word…"), "pear");
      duplicate.mockClear();
      await act(async () =>
        finish(
          outcome === "duplicate"
            ? { alreadyGuessed: true, lemma: "apple" }
            : {
                lemma: "apple",
                won: true,
                unlockedAchievementIds: ["bullseye"],
              },
        ),
      );
      expect(screen.getByPlaceholderText("Type a word…")).toHaveValue("pear");
      expect(sessionStorage.getItem("guess-draft:game")).toBe("pear");
      expect(duplicate).not.toHaveBeenCalled();
      if (outcome === "accepted")
        expect(achievements).toHaveBeenCalledExactlyOnceWith(["bullseye"]);
      else expect(achievements).not.toHaveBeenCalled();
    },
  );

  it("shows unknown words inline", async () => {
    convex.useAction.mockReturnValue(
      vi.fn().mockResolvedValue({ message: "Unknown word." }),
    );
    const user = userEvent.setup();

    render(
      <GuessInput
        gameId={"game" as never}
        onAchievementsUnlocked={vi.fn()}
        onDuplicate={vi.fn()}
      />,
    );
    await user.type(screen.getByPlaceholderText("Type a word…"), "pear");
    await user.click(screen.getByRole("button", { name: "Guess" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown word.");
  });

  it("shows unexpected submission failures inline", async () => {
    const error = new Error("offline");
    convex.useAction.mockReturnValue(vi.fn().mockRejectedValue(error));
    const user = userEvent.setup();

    render(
      <GuessInput
        gameId={"game" as never}
        onAchievementsUnlocked={vi.fn()}
        onDuplicate={vi.fn()}
      />,
    );
    await user.type(screen.getByPlaceholderText("Type a word…"), "pear");
    await user.click(screen.getByRole("button", { name: "Guess" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not submit guess. Try again.",
    );
  });

  it("shows a game-ended race inline", async () => {
    convex.useAction.mockReturnValue(
      vi.fn().mockRejectedValue(appError("gameEnded")),
    );
    const user = userEvent.setup();
    render(
      <GuessInput
        gameId={"game" as never}
        onAchievementsUnlocked={vi.fn()}
        onDuplicate={vi.fn()}
      />,
    );
    await user.type(screen.getByPlaceholderText("Type a word…"), "pear");
    await user.click(screen.getByRole("button", { name: "Guess" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This game has already ended.",
    );
  });
});

describe("HintGiveupBar", () => {
  function renderBar(isHost: boolean, onDone?: () => void) {
    return render(
      <RequestsProvider isHost={isHost}>
        <HintGiveupBar onDone={onDone} />
      </RequestsProvider>,
    );
  }

  it("holds a request type someone else already asked for", () => {
    fakeRequests(convex, {
      pendingFromOthers: { hint: { name: "Noor" }, giveup: null },
    });
    renderBar(false);

    expect(screen.getByRole("button", { name: "Request hint" })).toBeDisabled();
    expect(screen.getByText("Noor already asked for a hint.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Request give up" }),
    ).toBeEnabled();
  });

  it("disables a guest's pending request and shows request failures", async () => {
    const fake = fakeRequests(convex, {
      latestMine: {
        hint: { _id: "request", status: "pending", createdAt: 0 },
        giveup: null,
      },
    });
    fake.create.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();

    renderBar(false);
    expect(screen.getByRole("button", { name: "Request hint" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Request give up" }));
    expect(
      await screen.findByText("Could not request to give up. Try again."),
    ).toBeVisible();
  });

  it("tells the sheet to close once a request is sent", async () => {
    fakeRequests(convex);
    const onDone = vi.fn();
    const user = userEvent.setup();

    renderBar(false, onDone);
    await user.click(screen.getByRole("button", { name: "Request hint" }));
    expect(onDone).toHaveBeenCalled();
  });

  it.each(["success", "failure"])(
    "ignores stale ask %s while the next Game is asking",
    async (outcome) => {
      const fake = fakeRequests(convex);
      let resolveOld: (value: unknown) => void = () => {};
      let rejectOld: (error: unknown) => void = () => {};
      let resolveNew: (value: unknown) => void = () => {};
      fake.create
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              resolveOld = resolve;
              rejectOld = reject;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveNew = resolve;
            }),
        );
      const onDone = vi.fn();
      const bar = (gameId: string) => (
        <RequestsProvider gameId={gameId} isHost={false}>
          <HintGiveupBar onDone={onDone} />
        </RequestsProvider>
      );
      const { rerender } = render(bar("game"));
      act(() => screen.getByRole("button", { name: "Request hint" }).click());
      rerender(bar("next"));
      act(() => screen.getByRole("button", { name: "Request hint" }).click());
      await act(async () => {
        if (outcome === "success") resolveOld(null);
        else rejectOld(appError("gameEnded"));
      });
      expect(screen.getByRole("button", { name: "…" })).toBeDisabled();
      expect(
        screen.queryByText("This game has already ended."),
      ).not.toBeInTheDocument();
      expect(onDone).not.toHaveBeenCalled();
      await act(async () => resolveNew(null));
      expect(
        screen.getByRole("button", { name: "Request hint" }),
      ).toBeEnabled();
      expect(onDone).toHaveBeenCalledTimes(1);
    },
  );

  it("shows an exhausted hint pool inline", async () => {
    const fake = fakeRequests(convex);
    fake.hostHint.mockRejectedValue(appError("hintExhausted"));
    const user = userEvent.setup();
    renderBar(true);
    await user.click(screen.getByRole("button", { name: "Get hint" }));
    expect(await screen.findByText("No unguessed hints remain.")).toBeVisible();
  });
});

describe("RequestRows", () => {
  const host = { name: "Hana", image: null };
  const viewer = { name: "Vic", image: null };
  const pendingHint = { _id: "hint1", status: "pending", createdAt: 0 };
  const approvedHint = {
    ...pendingHint,
    status: "approved",
    hint: { lemma: "pomelo", distance: 299 },
  };

  // Renders the rows watching `first`, then moves them on to each of `then`.
  function renderRows(
    first: Record<"hint" | "giveup", unknown>,
    ...then: Record<"hint" | "giveup", unknown>[]
  ) {
    const fake = fakeRequests(convex, { latestMine: first });
    const rows = () => (
      <RequestsProvider isHost={false}>
        <RequestRows host={host} viewer={viewer} />
      </RequestsProvider>
    );
    const view = render(rows());
    for (const latest of then) {
      fake.latestMine = latest;
      view.rerender(rows());
    }
    return { fake, view, rows };
  }

  function reduceMotion() {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  }

  it("shows a pending hint and lets the requester take it back", async () => {
    const { fake } = renderRows({ hint: pendingHint, giveup: null });
    const user = userEvent.setup();

    expect(screen.getByText("Incoming hint")).toBeVisible();
    expect(screen.getByText("Hint requested")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Take back" }));

    expect(fake.cancel).toHaveBeenCalledWith({ requestId: "hint1" });
  });

  it("reveals the hint the Host approved while the page watched", () => {
    reduceMotion();
    renderRows(
      { hint: pendingHint, giveup: null },
      { hint: approvedHint, giveup: null },
    );

    expect(screen.getByText("Hint approved")).toBeVisible();
    // Credited like the Guess row it becomes: to the requester, not the Host.
    expect(screen.getByText("V")).toBeVisible();
    expect(screen.getByText("pomelo")).toBeInTheDocument();
    expect(screen.getByText("300")).toBeVisible();
  });

  it("settles the scrambled letters into the hint over time", async () => {
    vi.useFakeTimers();
    try {
      renderRows(
        { hint: pendingHint, giveup: null },
        { hint: approvedHint, giveup: null },
      );
      expect(screen.getByText("?")).toBeVisible();

      for (let i = 0; i < "pomelo".length; i++) {
        await act(() => vi.advanceTimersByTimeAsync(200));
      }
      expect(screen.getByText("300")).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("counts down to when the request expires", () => {
    vi.useFakeTimers({ now: 18_000, toFake: ["Date"] });
    try {
      renderRows({
        hint: { ...pendingHint, createdAt: 0, expiresAt: 60_000 },
        giveup: null,
      });
      expect(screen.getByText("0:42")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts the countdown from now, not from when the page loaded", () => {
    vi.useFakeTimers({ now: 0, toFake: ["Date"] });
    try {
      const { fake, view, rows } = renderRows({ hint: null, giveup: null });
      vi.setSystemTime(240_000);
      fake.latestMine = {
        hint: { ...pendingHint, createdAt: 240_000, expiresAt: 300_000 },
        giveup: null,
      };
      view.rerender(rows());
      expect(screen.getByText("1:00")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("credits a pending hint to the requester, not the Host", () => {
    renderRows({ hint: pendingHint, giveup: null });
    expect(screen.getByText("V")).toBeVisible();
    expect(screen.queryByText("H")).not.toBeInTheDocument();
  });

  it("tells the requester when nobody answered in time", () => {
    renderRows(
      { hint: pendingHint, giveup: null },
      { hint: { ...pendingHint, status: "expired" }, giveup: null },
    );

    expect(screen.getByText("Hint request expired")).toBeVisible();
    expect(
      screen.getByText("The host didn't answer in time. Ask again any time."),
    ).toBeVisible();
  });

  it("tells the requester the Host declined until they dismiss it", async () => {
    renderRows(
      { hint: pendingHint, giveup: null },
      { hint: { ...pendingHint, status: "denied" }, giveup: null },
    );
    const user = userEvent.setup();

    expect(screen.getByText("Hint declined")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Hint declined")).not.toBeInTheDocument();
  });

  it("keeps the live region mounted before a request appears", () => {
    const { fake, view, rows } = renderRows({ hint: null, giveup: null });
    const region = screen.getByRole("status");
    expect(region).toBeEmptyDOMElement();

    fake.latestMine = { hint: pendingHint, giveup: null };
    view.rerender(rows());
    expect(screen.getByRole("status")).toBe(region);
    expect(region).toHaveTextContent("Hint requested");
  });

  it("yields an approved give-up to the end screen", () => {
    const giveup = { _id: "giveup1", status: "pending", createdAt: 0 };
    renderRows(
      { hint: null, giveup },
      { hint: null, giveup: { ...giveup, status: "approved" } },
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("hides the answer behind a pending give-up", () => {
    renderRows({
      hint: null,
      giveup: { _id: "giveup1", status: "pending", createdAt: 0 },
    });
    expect(screen.getByText("Answer · if host agrees")).toBeVisible();
    expect(screen.getByText("Give-up requested")).toBeInTheDocument();
  });

  it("remembers an observed pending hint across a temporary query gap", () => {
    renderRows(
      { hint: pendingHint, giveup: null },
      { hint: null, giveup: null },
      { hint: approvedHint, giveup: null },
    );
    expect(screen.getByText("Hint approved")).toBeVisible();
  });

  it("does not replay historic outcomes after remount or a role change", () => {
    const { view, rows } = renderRows(
      { hint: pendingHint, giveup: null },
      { hint: approvedHint, giveup: null },
    );
    expect(screen.getByText("Hint approved")).toBeVisible();
    view.unmount();
    const next = render(rows());
    expect(screen.queryByText("Hint approved")).not.toBeInTheDocument();
    next.rerender(
      <RequestsProvider isHost>
        <RequestRows host={host} viewer={viewer} />
      </RequestsProvider>,
    );
    next.rerender(rows());
    expect(screen.queryByText("Hint approved")).not.toBeInTheDocument();
  });

  it("keeps a pending give-up independent when a hint is declined and dismissed", async () => {
    const giveup = { _id: "giveup1", status: "pending", createdAt: 1 };
    renderRows(
      { hint: pendingHint, giveup },
      { hint: { ...pendingHint, status: "denied" }, giveup },
    );
    await act(async () =>
      screen.getByRole("button", { name: "Dismiss" }).click(),
    );
    expect(screen.queryByText("Hint declined")).not.toBeInTheDocument();
    expect(screen.getByText("Give-up requested")).toBeInTheDocument();
  });

  it("does not revive an old denial when a newer hint is cancelled", async () => {
    const denied = { ...pendingHint, status: "denied" };
    const { fake, view, rows } = renderRows(
      { hint: pendingHint, giveup: null },
      { hint: denied, giveup: null },
      { hint: { ...pendingHint, _id: "hint2" }, giveup: null },
    );
    await act(async () =>
      screen.getByRole("button", { name: "Take back" }).click(),
    );
    fake.latestMine = { hint: denied, giveup: null };
    view.rerender(rows());
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("shows nothing to the Host", () => {
    fakeRequests(convex);
    render(
      <RequestsProvider isHost>
        <RequestRows host={host} viewer={viewer} />
      </RequestsProvider>,
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("HostRequestRows", () => {
  const request = (
    id: string,
    type: "hint" | "giveup",
    name: string,
    created: number,
  ) => ({
    _id: id,
    _creationTime: created,
    gameId: "game",
    requesterUserId: `user-${id}`,
    requester: { name, image: null },
    type,
    status: "pending",
    createdAt: created,
  });
  const hint = request("hint1", "hint", "Vic", 1);
  const giveup = request("giveup1", "giveup", "Noor", 2);

  // jsdom has no IntersectionObserver; this one reports `inView` on observe.
  let inView = true;
  beforeEach(() => {
    inView = true;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private callback: IntersectionObserverCallback) {}
        observe() {
          this.callback(
            [{ isIntersecting: inView } as IntersectionObserverEntry],
            this as never,
          );
        }
        disconnect() {}
      },
    );
  });

  // The page's arrangement: requests answered in the Assist sheet, the hints
  // they produce revealed above the guess list, under one provider.
  const page = () => (
    <RequestsProvider isHost>
      <AssistSheet />
      <HostRequestRows />
    </RequestsProvider>
  );
  const list = () => (
    <RequestsProvider isHost>
      <HostRequestList onApproved={() => {}} />
      <HostRequestRows />
    </RequestsProvider>
  );

  function reduceMotion() {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  }

  it("lists each request with who asked and what for", () => {
    fakeRequests(convex, { listPending: [hint, giveup] });
    render(list());

    expect(screen.getByText("Waiting on you · 2")).toBeVisible();
    expect(screen.getByText("Vic")).toBeVisible();
    expect(screen.getByText("wants a hint")).toBeVisible();
    expect(screen.getByText("Noor")).toBeVisible();
    expect(screen.getByText("wants to give up")).toBeVisible();
    expect(screen.getByRole("button", { name: "Give hint" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Give up" })).toBeEnabled();
  });

  it("counts down to when each request expires", () => {
    vi.useFakeTimers({ now: 45_000, toFake: ["Date"] });
    try {
      fakeRequests(convex, {
        listPending: [{ ...hint, createdAt: 0, expiresAt: 60_000 }],
      });
      render(
        <RequestsProvider isHost>
          <HostRequestList onApproved={() => {}} />
        </RequestsProvider>,
      );
      expect(screen.getByText("0:15")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("labels the requests with a heading", () => {
    fakeRequests(convex, { listPending: [hint] });
    render(list());
    expect(
      screen.getByRole("heading", { name: "Waiting on you · 1" }),
    ).toBeVisible();
  });

  it("offers a way to the requests from down the page", async () => {
    inView = false;
    fakeRequests(convex, { listPending: [hint, giveup] });
    const user = userEvent.setup();
    render(page());

    await user.click(screen.getByRole("button", { name: "Show 2 requests" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByText("Waiting on you · 2")).toBeVisible();
  });

  it("lifts the way to the requests above an open on-screen keyboard", () => {
    inView = false;
    fakeRequests(convex, { listPending: [hint] });
    // iOS Safari keeps the layout viewport and shrinks the visual one.
    vi.stubGlobal("visualViewport", {
      offsetTop: 0,
      height: window.innerHeight - 300,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    render(page());

    expect(screen.getByRole("button", { name: "Show 1 request" })).toHaveStyle({
      bottom: "316px",
    }); // 300px keyboard + 1rem
  });

  it("counts waiting requests on the Assist button", () => {
    fakeRequests(convex, { listPending: [hint] });
    render(page());
    expect(
      screen.getByRole("button", { name: "Need help? 1 request waiting" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Show / }),
    ).not.toBeInTheDocument();
  });

  it("keeps an empty live region until a request arrives", () => {
    const fake = fakeRequests(convex);
    const { rerender } = render(list());
    const region = screen.getByRole("status", { name: "Requests" });
    expect(region).toBeEmptyDOMElement();

    fake.listPending = [hint];
    rerender(list());
    expect(screen.getByRole("status", { name: "Requests" })).toBe(region);
    expect(region).toHaveTextContent("Vic wants a hint");
  });

  const rows = () => (
    <RequestsProvider isHost>
      <HostRequestRows />
    </RequestsProvider>
  );

  it("shows each waiting request above the guess list, oldest first", () => {
    vi.useFakeTimers({ now: 45_000, toFake: ["Date"] });
    try {
      fakeRequests(convex, {
        // Out of order, so the rows have to sort them.
        listPending: [
          { ...giveup, createdAt: 0, expiresAt: 50_000 },
          { ...hint, createdAt: 0, expiresAt: 60_000 },
        ],
      });
      render(rows());

      const labels = screen
        .getAllByText(/wants/)
        .map((label) => label.textContent);
      expect(labels).toEqual(["Vic wants a hint", "Noor wants to give up"]);
      expect(screen.getByText("Hint for Vic")).toBeInTheDocument();
      expect(screen.getByText("0:15")).toBeInTheDocument();
      expect(screen.getByText("0:05")).toBeInTheDocument();
      expect(screen.getByText("V")).toBeVisible();
      expect(screen.getByText("N")).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("denies a request from its row", async () => {
    const fake = fakeRequests(convex, { listPending: [hint] });
    const user = userEvent.setup();
    render(rows());

    await user.click(
      screen.getByRole("button", { name: "Deny Vic's request" }),
    );
    expect(fake.deny).toHaveBeenCalledWith({ requestId: "hint1" });
  });

  it("gives up from a request's row", async () => {
    const fake = fakeRequests(convex, { listPending: [giveup] });
    const user = userEvent.setup();
    render(rows());

    await user.click(screen.getByRole("button", { name: "Give up for Noor" }));
    expect(fake.approve).toHaveBeenCalledWith({ requestId: "giveup1" });
  });

  it("reveals a hint given from its row in the row's place", async () => {
    reduceMotion();
    const fake = fakeRequests(convex, { listPending: [hint, giveup] });
    let resolve: (value: unknown) => void = () => {};
    fake.approve.mockImplementation(() => new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    const { rerender } = render(rows());

    await user.click(screen.getByRole("button", { name: "Give hint for Vic" }));
    expect(fake.approve).toHaveBeenCalledWith({ requestId: "hint1" });
    expect(screen.getByText("Finding a hint for Vic")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Give hint for Vic" }),
    ).not.toBeInTheDocument();

    fake.listPending = [giveup];
    rerender(rows());
    await act(async () => resolve({ lemma: "pomelo", distance: 299 }));
    const region = screen.getByRole("status", { name: "Requests" });
    expect(region.textContent?.indexOf("pomelo")).toBeLessThan(
      region.textContent?.indexOf("Noor wants to give up") ?? 0,
    );
  });

  it("disables a request's buttons while it's being answered", async () => {
    const fake = fakeRequests(convex, { listPending: [giveup] });
    fake.deny.mockImplementation(() => new Promise(() => {}));
    const user = userEvent.setup();
    render(rows());

    await user.click(
      screen.getByRole("button", { name: "Deny Noor's request" }),
    );
    expect(
      screen.getByRole("button", { name: "Give up for Noor" }),
    ).toBeDisabled();
  });

  it("denies a request", async () => {
    const fake = fakeRequests(convex, { listPending: [hint] });
    const user = userEvent.setup();
    render(list());

    await user.click(screen.getByRole("button", { name: "Deny" }));
    expect(fake.deny).toHaveBeenCalledWith({ requestId: "hint1" });
  });

  it("closes the sheet on approval and reveals the hint above the guess list", async () => {
    reduceMotion();
    const fake = fakeRequests(convex, { listPending: [hint] });
    let resolve: (value: unknown) => void = () => {};
    fake.approve.mockImplementation(() => new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    const { rerender } = render(page());

    await user.click(
      screen.getByRole("button", { name: "Need help? 1 request waiting" }),
    );
    await user.click(screen.getByRole("button", { name: "Give hint" }));
    expect(fake.approve).toHaveBeenCalledWith({ requestId: "hint1" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Finding a hint for Vic")).toBeInTheDocument();

    // The request leaves the pending list before the action returns.
    fake.listPending = [];
    rerender(page());
    expect(screen.getByText("Finding a hint for Vic")).toBeInTheDocument();

    await act(async () => resolve({ lemma: "pomelo", distance: 299 }));
    expect(screen.getByText("pomelo")).toBeVisible();
    expect(screen.getByText("300")).toBeVisible();
    expect(screen.getByText("V")).toBeVisible();
  });

  it("clears a given hint a few seconds after it settles", async () => {
    reduceMotion();
    vi.useFakeTimers();
    try {
      const fake = fakeRequests(convex, { listPending: [hint] });
      fake.approve.mockResolvedValue({ lemma: "pomelo", distance: 299 });
      render(list());
      await act(async () => {
        screen.getByRole("button", { name: "Give hint" }).click();
      });
      expect(screen.getByText("pomelo")).toBeVisible();

      await act(() => vi.advanceTimersByTimeAsync(4000));
      expect(screen.queryByText("pomelo")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("retains a hint for four seconds after its animated reveal settles", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.useFakeTimers();
    try {
      const fake = fakeRequests(convex, { listPending: [hint] });
      fake.approve.mockResolvedValue({ lemma: "ox", distance: 299 });
      const { rerender } = render(list());
      await act(async () =>
        screen.getByRole("button", { name: "Give hint" }).click(),
      );
      fake.listPending = [];
      rerender(list());
      expect(screen.queryByText("300")).not.toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(screen.queryByText("300")).not.toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(screen.getByText("300")).toBeVisible();
      await act(() => vi.advanceTimersByTimeAsync(3999));
      expect(screen.getByText("ox")).toBeVisible();
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(screen.queryByText("ox")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("handles give-up independently while a hint approval is fetching, then allows retry on failure", async () => {
    const fake = fakeRequests(convex, { listPending: [hint, giveup] });
    let reject: (error: unknown) => void = () => {};
    fake.approve.mockImplementation(() => new Promise((_, r) => (reject = r)));
    render(
      <RequestsProvider isHost>
        <HostRequestRows />
      </RequestsProvider>,
    );
    act(() =>
      screen.getByRole("button", { name: "Give hint for Vic" }).click(),
    );
    expect(screen.getByText("Finding a hint for Vic")).toBeInTheDocument();
    await act(async () =>
      screen.getByRole("button", { name: "Deny Noor's request" }).click(),
    );
    expect(fake.deny).toHaveBeenCalledWith({ requestId: "giveup1" });
    expect(screen.getByText("Finding a hint for Vic")).toBeInTheDocument();
    await act(async () => reject(appError("requestHandled")));
    expect(
      screen.queryByText("Finding a hint for Vic"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Give hint for Vic" }),
    ).toBeEnabled();
  });

  it.each(["revealing", "retained"])(
    "cleans up on unmount while %s without disturbing a new reveal",
    async (phase) => {
      vi.stubGlobal("matchMedia", () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      vi.useFakeTimers();
      try {
        const fake = fakeRequests(convex, { listPending: [hint] });
        fake.approve.mockResolvedValue({ lemma: "ox", distance: 299 });
        const first = render(list());
        await act(async () =>
          screen.getByRole("button", { name: "Give hint" }).click(),
        );
        if (phase === "retained") {
          await act(() => vi.advanceTimersByTimeAsync(200));
          await act(() => vi.advanceTimersByTimeAsync(200));
        }
        first.unmount();
        render(list());
        await act(async () =>
          screen.getByRole("button", { name: "Give hint" }).click(),
        );
        // Cross the previous reveal's settlement/expiry while the new row lives.
        await act(() => vi.advanceTimersByTimeAsync(200));
        await act(() => vi.advanceTimersByTimeAsync(200));
        await act(() => vi.advanceTimersByTimeAsync(3999));
        expect(screen.getByText("ox")).toBeVisible();
        await act(() => vi.advanceTimersByTimeAsync(1));
        expect(screen.queryByText("ox")).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each(["game", "role"])(
    "ignores approval completing after a %s change",
    async (boundary) => {
      const fake = fakeRequests(convex, { listPending: [hint] });
      let resolve: (value: unknown) => void = () => {};
      fake.approve.mockImplementation(() => new Promise((r) => (resolve = r)));
      const view = (gameId: string, isHost: boolean) => (
        <RequestsProvider gameId={gameId} isHost={isHost}>
          <HostRequestRows />
          <RequestRows host={{ name: "Host" }} viewer={{ name: "Vic" }} />
        </RequestsProvider>
      );
      const { rerender } = render(view("game", true));
      act(() =>
        screen.getByRole("button", { name: "Give hint for Vic" }).click(),
      );
      fake.listPending = [];
      rerender(
        view(boundary === "game" ? "next" : "game", boundary !== "role"),
      );
      await act(async () => resolve({ lemma: "pomelo", distance: 299 }));
      // Switching back must not resurrect work from the old role either.
      rerender(view(boundary === "game" ? "next" : "game", true));
      expect(screen.queryByText("pomelo")).not.toBeInTheDocument();
      expect(
        screen.queryByText("Finding a hint for Vic"),
      ).not.toBeInTheDocument();
    },
  );

  it("shows a requester neither the rows nor the waiting list", () => {
    fakeRequests(convex);
    render(
      <RequestsProvider isHost={false}>
        <HostRequestList onApproved={() => {}} />
        <HostRequestRows />
      </RequestsProvider>,
    );
    expect(screen.queryByText(/Waiting on you/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("status", { name: "Requests" }),
    ).not.toBeInTheDocument();
  });
});

describe("GuessList", () => {
  const game = "game" as never;
  const player = (id: string, name: string, image: string | null = null) => ({
    id: id as never,
    name,
    image,
    isGuest: false,
    exists: true,
  });
  const alex = player("alex", "Alex");
  const blair = player("blair", "Blair");

  // The server's side: a log whose newest row is pushed and whose rows are
  // loaded on request.
  let log: GuessEntry[];
  let loads: number[];
  const query = vi.fn();

  function land(lemma: string, distance: number, userId = "alex") {
    const at = log.length + 1;
    log.push({
      _id: `row${at}` as never,
      userId: userId as never,
      lemma,
      distance,
      source: "guess",
      createdAt: at,
      count: at,
    });
  }

  beforeEach(() => {
    log = [];
    loads = [];
    query.mockReset();
    query.mockImplementation(
      async (_: unknown, { after }: { after: number }) => {
        loads.push(after);
        return {
          entries: log.filter((entry) => entry.createdAt >= after),
          players: [alex, blair],
          isDone: true,
        };
      },
    );
    convex.useConvex.mockReturnValue({ query });
    convex.useQuery.mockImplementation((reference) => {
      expect(getFunctionName(reference)).toBe("guesses:latest");
      return log.at(-1) ?? null;
    });
  });

  const list = (
    props: Partial<React.ComponentProps<typeof GuessList>> = {},
  ) => (
    <GuessList
      gameId={game}
      revision={0}
      members={[alex, blair]}
      duplicate={null}
      {...props}
    />
  );
  const listed = () =>
    [...screen.getByTestId(testIds.guessList).children]
      .slice(1)
      .map((row) => row.querySelector(".truncate")?.textContent);

  it("prompts for a first guess when there are none", () => {
    render(list());
    expect(screen.getByText("No guesses yet. Type one!")).toBeVisible();
    expect(loads).toEqual([]);
  });

  it("follows a Game from its start without loading the log", async () => {
    const page = render(list());
    land("far", 900);
    page.rerender(list());
    land("near", 3, "blair");
    page.rerender(list());
    await act(async () => {});
    expect(listed()).toEqual(["near", "far"]);
    expect(screen.getByText("Latest").parentElement).toHaveTextContent("near");
    expect(loads).toEqual([]);
  });

  it("loads the log once when opened mid-Game", async () => {
    land("far", 900);
    land("near", 3);
    const page = render(list());
    expect(screen.queryByText("All guesses (closest first)")).toBeNull();
    await waitFor(() => expect(listed()).toEqual(["near", "far"]));
    land("middle", 400);
    page.rerender(list());
    await act(async () => {});
    expect(listed()).toEqual(["near", "middle", "far"]);
    expect(loads).toEqual([0]);
  });

  it("fills in guesses it missed, keeping the list meanwhile", async () => {
    const page = render(list());
    land("one", 100);
    page.rerender(list());
    land("two", 200);
    land("three", 300);
    page.rerender(list());
    expect(listed()).toEqual(["one"]);
    await waitFor(() => expect(listed()).toEqual(["one", "two", "three"]));
    expect(loads).toEqual([1]);
  });

  it("finishes a load that new guesses land during, then fetches the rest", async () => {
    const answers: (() => void)[] = [];
    query.mockImplementation((_: unknown, { after }: { after: number }) => {
      loads.push(after);
      const entries = log.filter((entry) => entry.createdAt >= after);
      return new Promise((resolve) => {
        answers.push(() =>
          resolve({ entries, players: [alex, blair], isDone: true }),
        );
      });
    });
    land("one", 100);
    land("two", 200);
    const page = render(list());
    for (const [lemma, distance] of [
      ["three", 300],
      ["four", 400],
    ] as const) {
      land(lemma, distance);
      page.rerender(list());
    }
    expect(loads).toEqual([0]);

    await act(async () => answers[0]());
    expect(listed()).toEqual(["one", "two"]);
    expect(loads).toEqual([0, 2]);
    await act(async () => answers[1]());
    expect(listed()).toEqual(["one", "two", "three", "four"]);
    expect(loads).toEqual([0, 2]);
  });

  it("tries again on the next guess after a load brings nothing or fails", async () => {
    query.mockImplementationOnce(async () => ({
      entries: [],
      players: [],
      isDone: true,
    }));
    query.mockRejectedValueOnce(new Error("offline"));
    land("one", 100);
    land("two", 200);
    const page = render(list());
    await act(async () => {});
    expect(query).toHaveBeenCalledTimes(1);
    land("three", 300);
    page.rerender(list());
    await act(async () => {});
    expect(query).toHaveBeenCalledTimes(2);
    land("four", 400);
    page.rerender(list());
    await waitFor(() =>
      expect(listed()).toEqual(["one", "two", "three", "four"]),
    );
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("loads rows that carry no count", async () => {
    land("old", 100);
    log[0].count = null;
    render(list());
    await waitFor(() => expect(listed()).toEqual(["old"]));
  });

  it("loads the log again when a merge changes who guessed", async () => {
    land("one", 100, "guest");
    const page = render(list());
    await waitFor(() => expect(listed()).toEqual(["one"]));
    log[0].userId = "blair" as never;
    page.rerender(list({ revision: 1 }));
    expect(listed()).toEqual(["one"]);
    await waitFor(() => expect(screen.getAllByText("B")).toHaveLength(2));
    expect(loads).toEqual([0]);
  });

  it("starts over for another Game", async () => {
    const page = render(list());
    land("one", 100);
    page.rerender(list());
    expect(listed()).toEqual(["one"]);
    log = [];
    page.rerender(list({ gameId: "next" as never }));
    expect(screen.getByText("No guesses yet. Type one!")).toBeVisible();
  });

  it("reports a failed load", async () => {
    land("one", 100);
    land("two", 100);
    query.mockRejectedValue(new Error("offline"));
    render(list());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Could not load guesses. Refresh to try again.",
      ),
    );
  });

  it("shows members' current names and keeps those who left", async () => {
    vi.stubGlobal(
      "Image",
      class extends EventTarget {
        complete = false;
        naturalWidth = 100;
        set src(_value: string) {
          this.complete = true;
          queueMicrotask(() => this.dispatchEvent(new Event("load")));
        }
      },
    );
    const page = render(list());
    land("one", 100);
    page.rerender(list());
    land("two", 200, "blair");
    page.rerender(list());
    // Blair's guess is both in the list and the latest.
    expect(screen.getAllByText("B", { exact: true })).toHaveLength(2);
    const image = "https://example.com/avatar.png";
    page.rerender(list({ members: [player("alex", "Renamed", image)] }));
    expect(screen.getAllByText("B", { exact: true })).toHaveLength(2);
    expect(await screen.findByRole("img", { name: "Renamed" })).toHaveAttribute(
      "src",
      image,
    );
  });

  it("keeps the list and highlights the repeated guess on a duplicate", () => {
    const page = render(list());
    for (const [lemma, distance] of [
      ["near", 1],
      ["apple", 40],
    ] as const) {
      land(lemma, distance);
      page.rerender(list());
    }
    page.rerender(list({ duplicate: "near" }));
    expect(screen.getByText("All guesses (closest first)")).toBeVisible();
    expect(
      screen.getByRole("status", { name: "Already guessed" }),
    ).toHaveTextContent("near");
    expect(screen.queryByText("Earlier guess")).toBeNull();
  });

  it("moves the highlight with the latest and repeated guess", () => {
    const highlighted = () =>
      [...screen.getByTestId(testIds.guessList).children]
        .filter((row) => row.hasAttribute("data-highlighted"))
        .map((row) => row.querySelector(".truncate")?.textContent);
    const page = render(list());
    for (const [lemma, distance] of [
      ["one", 1],
      ["two", 2],
      ["three", 3],
    ] as const) {
      land(lemma, distance);
      page.rerender(list());
      expect(highlighted()).toEqual([lemma]);
    }
    page.rerender(list({ duplicate: "one" }));
    expect(highlighted()).toEqual(["one", "three"]);
    page.rerender(list());
    expect(highlighted()).toEqual(["three"]);
  });

  it("confirms a duplicate whose row hasn't arrived", () => {
    const page = render(list());
    land("near", 1);
    page.rerender(list({ duplicate: "distant" }));
    expect(
      screen.getByRole("status", { name: "Already guessed" }),
    ).toHaveTextContent(/distant\s*\(already guessed\)/);
  });

  describe("with the guess input", () => {
    const submit = vi.fn();
    const onDuplicate = vi.fn();
    const field = () => screen.getByPlaceholderText("Type a word…");
    const room = (inputGame = game) => (
      <>
        <GuessInput
          gameId={inputGame}
          onAchievementsUnlocked={vi.fn()}
          onDuplicate={onDuplicate}
        />
        {list()}
      </>
    );
    async function guess(word: string) {
      fireEvent.change(field(), { target: { value: word } });
      await act(async () => fireEvent.submit(field().closest("form")!));
    }

    beforeEach(() => {
      submit.mockReset().mockReturnValue(new Promise(() => {}));
      onDuplicate.mockReset();
      convex.useAction.mockReturnValue(submit);
    });

    it("answers a repeated guess without the server", async () => {
      const page = render(room());
      land("apple", 40);
      page.rerender(room());
      await guess(" Apple ");
      expect(onDuplicate.mock.calls).toEqual([[null], ["apple"]]);
      expect(field()).toHaveValue("");
      expect(field()).toBeEnabled();
      expect(field()).toHaveFocus();
      expect(sessionStorage.getItem("guess-draft:game")).toBeNull();
      expect(toast.success).not.toHaveBeenCalled();
      expect(submit).not.toHaveBeenCalled();
    });

    it("asks the server about a word the log doesn't hold as typed", async () => {
      const page = render(room());
      land("apple", 40);
      page.rerender(room());
      await guess("apples");
      expect(submit).toHaveBeenCalledWith({ gameId: "game", word: "apples" });
      expect(onDuplicate.mock.calls).toEqual([[null]]);
    });

    it("asks the server until the log has loaded", async () => {
      query.mockReturnValue(new Promise(() => {}));
      land("apple", 40);
      land("pear", 50);
      render(room());
      await guess("apple");
      expect(submit).toHaveBeenCalledTimes(1);
    });

    it("never answers from another Game's log", async () => {
      const page = render(room("next" as never));
      land("apple", 40);
      page.rerender(room("next" as never));
      await guess("apple");
      expect(submit).toHaveBeenCalledTimes(1);
    });
  });

  it("shows a repeated guess outside the displayed list", async () => {
    land("distant", 5000);
    for (let i = 0; i < 500; i++) land(`word${i}`, i);
    render(list({ duplicate: "distant" }));
    expect(await screen.findByText("Earlier guess")).toBeVisible();
    expect(screen.getAllByText("distant", { exact: true })).toHaveLength(2);
    expect(listed()).toHaveLength(500);
  });
});

describe("GameSetupCalendar", () => {
  // The calendar is loaded on demand. Import it up front so the slow
  // react-day-picker import doesn't count against each test's timeout.
  beforeAll(async () => {
    await loadCalendar();
  });

  it("keeps non-host members waiting", () => {
    convex.useMutation.mockReturnValue(vi.fn());
    convex.useQuery.mockReturnValue([]);
    render(<GameSetupCalendar roomId={"room" as never} isHost={false} />);
    expect(
      screen.getByText("Waiting for the host to start a game."),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Start game" }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["skips the played history for non-host members", false, "skip"],
    ["loads the played history for the host", true, {}],
  ])("%s", (_, isHost, args) => {
    convex.useMutation.mockReturnValue(vi.fn());
    convex.useQuery.mockReturnValue(undefined);
    render(<GameSetupCalendar roomId={"room" as never} isHost={isHost} />);
    expect(convex.useQuery).toHaveBeenCalledOnce();
    const [reference, queryArgs] = convex.useQuery.mock.lastCall!;
    expect(getFunctionName(reference)).toBe("games:listMyHistory");
    expect(queryArgs).toEqual(args);
  });

  it("starts the puzzle for the host's local calendar day", async () => {
    const originalTimeZone = process.env.TZ;
    process.env.TZ = "Asia/Tokyo";
    vi.useFakeTimers({ toFake: ["Date"] });
    // 00:05 on 2026-09-25 in Tokyo, still 2026-09-24 in UTC.
    vi.setSystemTime(new Date("2026-09-24T15:05:00Z"));
    try {
      const start = vi.fn().mockResolvedValue({ gameId: "game" });
      convex.useMutation.mockReturnValue(start);
      convex.useQuery.mockReturnValue([]);
      const user = userEvent.setup();
      render(<GameSetupCalendar roomId={"room" as never} isHost />);

      await user.click(screen.getByRole("button", { name: "Start game" }));
      expect(start).toHaveBeenCalledWith({
        contextoGameId: 1468,
        roomId: "room",
      });
    } finally {
      vi.useRealTimers();
      process.env.TZ = originalTimeZone;
    }
  });

  it("does not show a previous Room's start failure in the next setup", async () => {
    let rejectOld!: (error: Error) => void;
    convex.useMutation.mockReturnValue(
      () =>
        new Promise((_, reject) => {
          rejectOld = reject;
        }),
    );
    convex.useQuery.mockReturnValue([]);
    const user = userEvent.setup();
    const page = render(
      <GameSetupCalendar roomId={"old-room" as never} isHost />,
    );
    await user.click(screen.getByRole("button", { name: "Start game" }));
    page.rerender(<GameSetupCalendar roomId={"new-room" as never} isHost />);
    await act(async () => rejectOld(new Error("offline")));
    expect(
      screen.queryByText("Could not start the game. Try again."),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Start game" })).toBeEnabled();
  });

  it("shows a failed attempt to start the selected puzzle", async () => {
    const start = vi.fn().mockRejectedValue(new Error("offline"));
    convex.useMutation.mockReturnValue(start);
    convex.useQuery.mockReturnValue([]);
    const user = userEvent.setup();
    render(<GameSetupCalendar roomId={"room" as never} isHost />);

    await user.click(screen.getByRole("button", { name: "Start game" }));
    expect(
      await screen.findByText("Could not start the game. Try again."),
    ).toBeVisible();
    expect(start).toHaveBeenCalledWith({
      contextoGameId: expect.any(Number),
      roomId: "room",
    });
  });

  it("shows an already-started game inline", async () => {
    convex.useMutation.mockReturnValue(
      vi.fn().mockRejectedValue(appError("gameInProgress")),
    );
    convex.useQuery.mockReturnValue([]);
    const user = userEvent.setup();
    render(<GameSetupCalendar roomId={"room" as never} isHost />);
    await user.click(screen.getByRole("button", { name: "Start game" }));
    expect(
      await screen.findByText("A game is already in progress."),
    ).toBeVisible();
  });
});
