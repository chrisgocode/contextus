import { getFunctionName } from "convex/server";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Achievement } from "@/app/_components/achievement-metadata";
import { AchievementCard } from "@/app/(app)/user/[username]/_components/AchievementCard";
import { ActivityGraph } from "@/app/(app)/user/[username]/_components/ActivityGraph";
import {
  loadServerProfile,
  SERVER_PROFILE_LIMIT_MS,
} from "@/app/(app)/user/[username]/_components/load-server-profile";
import type { ServerProfile } from "@/app/(app)/user/[username]/_components/server-profile";
import { act, render, screen, userEvent } from "./test-utils";

const mocks = vi.hoisted(() => ({
  fetchQuery: vi.fn(),
  live: {
    isLoading: true,
    answers: {} as Record<string, unknown>,
  },
  token: vi.fn(),
}));

vi.mock("@convex-dev/auth/nextjs/server", () => ({
  convexAuthNextjsToken: mocks.token,
}));
vi.mock("convex/nextjs", () => ({ fetchQuery: mocks.fetchQuery }));
vi.mock("convex/react", () => ({
  useConvexAuth: () => ({
    isLoading: mocks.live.isLoading,
    isAuthenticated: !mocks.live.isLoading,
  }),
  useMutation: () => vi.fn(),
  useQuery: (query: Parameters<typeof getFunctionName>[0]) =>
    mocks.live.answers[getFunctionName(query)],
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ replace: vi.fn() }),
}));

const answers = (name: string, isCurrentUser: boolean) => ({
  "users:getByUsername": {
    _id: "alex-user",
    displayUsername: "Alex",
    email: isCurrentUser ? "alex@example.com" : null,
    image: null,
    isAnonymous: false,
    isCurrentUser,
    name,
    player: { name, image: null },
    username: "alex",
  },
  "users:getActivityGraph": { days: [], totalCount: 0 },
  "achievements:listForProfile": {
    achievements: [],
    isCurrentUser,
    unlockedCount: 0,
  },
});
const nobody: ServerProfile = {
  "users:getByUsername": null,
  "users:getActivityGraph": null,
  "achievements:listForProfile": null,
};

beforeEach(() => {
  // Each test is its own page load.
  vi.resetModules();
  mocks.live.isLoading = true;
  mocks.live.answers = {};
  mocks.token.mockReset().mockResolvedValue("token");
  mocks.fetchQuery.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

async function openProfile(
  sent: ServerProfile | null | Promise<ServerProfile | null>,
) {
  const { ProfilePage } =
    await import("@/app/(app)/user/[username]/_components/ProfilePage");
  const page = (
    <ProfilePage username="alex" serverProfile={Promise.resolve(sent)} />
  );
  const view = await act(async () => render(page));
  return {
    ...view,
    page,
    update: () =>
      act(async () => view.rerender(<ProfilePage {...page.props} />)),
  };
}

describe("ProfilePage", () => {
  it("keeps the player's editor and draft while live answers arrive", async () => {
    const user = userEvent.setup();
    const { update } = await openProfile(
      answers("Alex", true) as unknown as ServerProfile,
    );
    await user.click(screen.getByRole("button", { name: "Edit Profile" }));
    await user.type(screen.getByLabelText("Name"), " Doe");

    // Convex can answer as if signed out until it has confirmed the session.
    mocks.live.answers = answers("Alex", false);
    await update();
    expect(screen.getByLabelText("Name")).toHaveValue("Alex Doe");

    mocks.live.isLoading = false;
    mocks.live.answers = answers("Alexandra", true);
    await update();
    expect(screen.getByLabelText("Name")).toHaveValue("Alex Doe");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("heading", { name: "Alexandra" })).toBeVisible();

    // Never back to what the server sent.
    mocks.live.isLoading = true;
    await update();
    expect(screen.getByRole("heading", { name: "Alexandra" })).toBeVisible();
  });

  it("ignores what the server sent when coming back to the page", async () => {
    const { page, unmount } = await openProfile(
      answers("Alex", true) as unknown as ServerProfile,
    );
    expect(screen.getByRole("heading", { name: "Alex" })).toBeVisible();
    unmount();

    await act(async () => render(page));
    expect(screen.queryByRole("heading", { name: "Alex" })).toBeNull();
  });

  it("says that a username names nobody", async () => {
    await openProfile(nobody);
    expect(
      screen.getByRole("heading", { name: "Profile not found" }),
    ).toBeVisible();
  });

  it("waits for live answers when the server has none", async () => {
    const { update } = await openProfile(null);
    expect(screen.queryByRole("heading")).toBeNull();
    mocks.live.answers = answers("Alex", false);
    await update();
    expect(screen.getByRole("heading", { name: "Alex" })).toBeVisible();
  });

  it("doesn't wait for a hung server once live answers are in", async () => {
    const { update } = await openProfile(new Promise(() => {}));
    expect(screen.queryByRole("heading")).toBeNull();
    // A signed-out answer from before auth settles isn't enough.
    mocks.live.answers = answers("Alex", false);
    await update();
    expect(screen.queryByRole("heading")).toBeNull();
    mocks.live.isLoading = false;
    mocks.live.answers = answers("Alex", true);
    await update();
    expect(screen.getByRole("button", { name: "Edit Profile" })).toBeVisible();
  });
});

describe("loadServerProfile", () => {
  it("asks as the viewer", async () => {
    mocks.fetchQuery.mockImplementation(
      async (query: Parameters<typeof getFunctionName>[0]) =>
        answers("Alex", true)[
          getFunctionName(query) as keyof ReturnType<typeof answers>
        ],
    );
    expect(await loadServerProfile("alex")).toEqual(answers("Alex", true));
    expect(mocks.fetchQuery).toHaveBeenCalledTimes(3);
    for (const [, args, options] of mocks.fetchQuery.mock.calls) {
      expect(args).toEqual({ username: "alex" });
      expect(options).toEqual({ token: "token" });
    }
  });

  it("leaves it to the browser when a query fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.fetchQuery
      .mockResolvedValueOnce(null)
      .mockRejectedValue(new Error("offline"));
    expect(await loadServerProfile("alex")).toBeNull();
  });

  it("leaves it to the browser when Convex is slow", async () => {
    vi.useFakeTimers();
    mocks.fetchQuery.mockReturnValue(new Promise(() => {}));
    const loaded = loadServerProfile("alex");
    await vi.advanceTimersByTimeAsync(SERVER_PROFILE_LIMIT_MS);
    expect(await loaded).toBeNull();
  });
});

// The server is in UTC and speaks English. The viewer needn't be.
describe("hydrating dates from the server", () => {
  const serverZone = process.env.TZ;
  afterEach(() => {
    if (serverZone === undefined) delete process.env.TZ;
    else process.env.TZ = serverZone;
  });

  function serverHtml(content: React.ReactElement) {
    process.env.TZ = "UTC";
    return renderToString(content);
  }

  async function hydrateIn(
    timeZone: string,
    content: React.ReactElement,
    html = serverHtml(content),
  ) {
    const container = document.createElement("div");
    document.body.append(container);
    container.innerHTML = html;
    process.env.TZ = timeZone;
    const onRecoverableError = vi.fn();
    await act(async () =>
      render(content, { container, hydrate: true, onRecoverableError }),
    );
    expect(onRecoverableError).not.toHaveBeenCalled();
    return html;
  }

  it("shows an unlock date only in the viewer's own time zone", async () => {
    const unlockedAt = Date.parse("2026-06-02T02:00:00Z");
    await hydrateIn(
      "America/New_York",
      <AchievementCard
        achievement={
          {
            id: "x",
            name: "First",
            description: "Win",
          } as unknown as Achievement
        }
        badgeClassName=""
        categoryLabel="Bronze"
        image={{ src: "/x.svg", width: 1, height: 1 }}
        isMasked={false}
        isUnlocked
        progressValue={100}
        unlockedAt={unlockedAt}
      />,
    );
    expect(screen.getByText("Jun 1, 2026")).not.toHaveClass("invisible");
  });

  it("switches to the viewer's year around New Year", async () => {
    vi.useFakeTimers({ now: Date.parse("2027-01-01T02:00:00Z") });
    const html = await hydrateIn(
      "America/New_York",
      <ActivityGraph days={[{ date: "2027-01-01", count: 1, level: 1 }]} />,
    );
    expect(html).toMatch(/Year (<!-- -->)?2027/);
    expect(screen.getByText(/^Year 2026:$/)).toBeVisible();
  });

  it("switches to the viewer's way of writing numbers", async () => {
    let browserLocale = "en-US";
    vi.spyOn(Number.prototype, "toLocaleString").mockImplementation(function (
      this: number,
      locale,
    ) {
      return new Intl.NumberFormat(locale ?? browserLocale).format(this);
    });
    const today = `${new Date().getFullYear()}-06-15`;
    const graph = (
      <ActivityGraph days={[{ date: today, count: 1000, level: 4 }]} />
    );
    const html = serverHtml(graph);
    expect(html).toContain("1,000");
    browserLocale = "de-DE";
    await hydrateIn("Europe/Berlin", graph, html);
    expect(screen.getByText("1.000 Games")).toBeVisible();
  });
});
