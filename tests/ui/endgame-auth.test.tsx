import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GlobalError from "@/app/global-error";
import { EndGameBanner } from "@/app/(app)/r/[code]/_components/EndGameBanner";
import SignIn from "@/app/(app)/signin/page";
import { reportClientError } from "@/lib/report-error";
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from "./test-utils";

const mocks = vi.hoisted(() => ({
  captureException: vi.fn(),
  dismissPrompt: vi.fn(),
  push: vi.fn(),
  signIn: vi.fn(),
  useMutation: vi.fn(),
  useQuery: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useMutation: mocks.useMutation,
  useQuery: mocks.useQuery,
}));
vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ signIn: mocks.signIn }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/lib/sentry-client", () => ({
  captureException: mocks.captureException,
}));
vi.mock("next/error", () => ({
  default: ({ statusCode }: { statusCode: number }) => (
    <p>Application error {statusCode}</p>
  ),
}));
vi.mock("@/lib/report-error", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/report-error")>()),
  reportClientError: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/");
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
  mocks.useMutation.mockReturnValue(mocks.dismissPrompt);
  mocks.useQuery.mockImplementation((reference) => {
    const name = getFunctionName(reference);
    if (name === "guesses:listForGame")
      return {
        sorted: [
          { distance: 100, source: "guess" },
          { distance: 800, source: "guess" },
          { distance: 1800, source: "hint" },
        ],
      };
    if (name === "users:getGuestAccountPrompt") return null;
    throw new Error(`Unexpected query: ${name}`);
  });
});

describe("EndGameBanner", () => {
  it("summarizes guesses, hints, and the answer", () => {
    render(
      <EndGameBanner
        answerLemma="apple"
        gameId={"game" as never}
        totals={undefined}
        status="won"
      />,
    );

    expect(screen.getByRole("heading", { name: "Congrats!" })).toBeVisible();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "P" &&
          element.textContent === "You got it in 2 guesses and 1 hint.",
      ),
    ).toBeVisible();
    expect(screen.getByText("apple")).toBeVisible();
  });

  it("uses the singular for a first-try win", () => {
    render(
      <EndGameBanner
        answerLemma="apple"
        gameId={"game" as never}
        totals={{ count: 1, real: 1, best: 0, green: 1, yellow: 0 }}
        status="won"
      />,
    );
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "P" &&
          element.textContent === "You got it in 1 guess.",
      ),
    ).toBeVisible();
  });

  it("reads the Game's own totals instead of its guesses when it has them", () => {
    render(
      <EndGameBanner
        answerLemma="apple"
        gameId={"game" as never}
        totals={{ count: 60, real: 57, best: 0, green: 20, yellow: 15 }}
        status="won"
      />,
    );
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "P" &&
          element.textContent === "You got it in 57 guesses and 3 hints.",
      ),
    ).toBeVisible();
    for (const count of ["20", "15", "25"])
      expect(screen.getByText(count, { exact: true })).toBeVisible();
    expect(
      mocks.useQuery.mock.calls.filter(
        ([reference, args]) =>
          getFunctionName(reference) === "guesses:listForGame" &&
          args !== "skip",
      ),
    ).toEqual([]);
  });

  it("dismisses the guest prompt before navigating to account creation", async () => {
    mocks.dismissPrompt.mockResolvedValue(null);
    mocks.useQuery.mockImplementation((reference) => {
      const name = getFunctionName(reference);
      if (name === "guesses:listForGame") return { sorted: [] };
      if (name === "users:getGuestAccountPrompt")
        return { completedGames: 3, messageIndex: 0 };
      throw new Error(`Unexpected query: ${name}`);
    });
    const user = userEvent.setup();
    render(
      <EndGameBanner
        answerLemma="apple"
        gameId={"game" as never}
        totals={undefined}
        status="won"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(mocks.dismissPrompt).toHaveBeenCalledWith({});
    expect(mocks.push).toHaveBeenCalledWith("/signin?redirectTo=%2F");
  });

  it("keeps a failed acknowledgement visible and does not navigate", async () => {
    mocks.dismissPrompt.mockRejectedValue(new Error("offline"));
    mocks.useQuery.mockImplementation((reference) =>
      getFunctionName(reference) === "guesses:listForGame"
        ? { sorted: [] }
        : { completedGames: 3, messageIndex: 0 },
    );
    render(
      <EndGameBanner
        answerLemma="apple"
        gameId={"game" as never}
        totals={undefined}
        status="won"
      />,
    );
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByRole("dialog")).toHaveProperty("open", true);
    expect(mocks.push).not.toHaveBeenCalled();
    mocks.dismissPrompt.mockResolvedValue(null);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.dismissPrompt).toHaveBeenCalledTimes(2);
  });

  it("shares Escape and Not now acknowledgement and waits for persistence", async () => {
    let finish!: () => void;
    mocks.dismissPrompt.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    let milestone = 3;
    mocks.useQuery.mockImplementation((reference) =>
      getFunctionName(reference) === "guesses:listForGame"
        ? { sorted: [] }
        : { completedGames: milestone, messageIndex: 0 },
    );
    const banner = (
      <EndGameBanner
        answerLemma="apple"
        gameId={"game" as never}
        totals={undefined}
        status="won"
      />
    );
    const view = render(banner);
    const dialog = screen.getByRole("dialog");
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(mocks.dismissPrompt).toHaveBeenCalledTimes(1);
    expect(dialog).toHaveProperty("open", true);
    await act(async () => finish());
    expect(dialog).toHaveProperty("open", false);
    // A repeated query value must not reopen the acknowledged milestone.
    view.rerender(
      <EndGameBanner
        answerLemma="pear"
        gameId={"game" as never}
        totals={undefined}
        status="won"
      />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    milestone = 6;
    view.rerender(banner);
    expect(screen.getByRole("dialog")).toHaveProperty("open", true);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Not now" }));
    expect(mocks.dismissPrompt).toHaveBeenCalledTimes(2);
    await act(async () => finish());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the guest prompt open until the player answers it", () => {
    vi.useFakeTimers();
    mocks.useQuery.mockImplementation((reference) => {
      const name = getFunctionName(reference);
      if (name === "guesses:listForGame") return { sorted: [] };
      if (name === "users:getGuestAccountPrompt")
        return { completedGames: 3, messageIndex: 0 };
      throw new Error(`Unexpected query: ${name}`);
    });
    render(
      <EndGameBanner
        answerLemma="apple"
        gameId={"game" as never}
        totals={undefined}
        status="won"
      />,
    );

    vi.advanceTimersByTime(60_000);
    vi.useRealTimers();
    expect(mocks.dismissPrompt).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "Save your progress" }),
    ).toHaveProperty("open", true);
  });
});

describe("SignIn", () => {
  it("preserves the requested redirect when starting Google sign-in", async () => {
    window.history.replaceState({}, "", "/signin?redirectTo=%2Fr%2FABCDEF");
    mocks.signIn.mockResolvedValue(null);
    const user = userEvent.setup();
    render(<SignIn />);

    await user.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    expect(mocks.signIn).toHaveBeenCalledWith("google", {
      redirectTo: "/r/ABCDEF",
    });
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
  });

  it("reports sign-in failures and lets the user retry", async () => {
    mocks.signIn.mockRejectedValue(new Error("blocked"));
    const user = userEvent.setup();
    render(<SignIn />);
    await user.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );

    expect(await screen.findByText("Sign-in failed. Try again.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Continue with Google" }),
    ).toBeEnabled();
    expect(reportClientError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ context: "auth.signin" }),
    );
  });
});

it("reports uncaught application errors", async () => {
  const error = new Error("boom");
  render(<GlobalError error={error} />, { container: document });
  expect(screen.getByText("Application error 0")).toBeVisible();
  await waitFor(() =>
    expect(mocks.captureException).toHaveBeenCalledWith(error),
  );
});
