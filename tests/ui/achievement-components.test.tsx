import { formatISO } from "date-fns";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AchievementUnlockQueue } from "@/app/_components/AchievementUnlockQueue";
import {
  achievementGroups,
  achievements,
  getUnlockedAchievementMetadata,
} from "@/app/_components/achievement-metadata";
import { Achievements } from "@/app/(app)/user/[username]/_components/Achievements";
import { ActivityGraph } from "@/app/(app)/user/[username]/_components/ActivityGraph";
import { achievementDefinitions } from "@/convex/lib/achievements";
import { act, render, screen, userEvent } from "./test-utils";

afterEach(() => vi.useRealTimers());

describe("achievement metadata", () => {
  it("covers every server achievement, hidden ones in the Hidden category", () => {
    expect(
      achievements
        .map(({ id, category }) => ({ id, hidden: category === "hidden" }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    ).toEqual(
      achievementDefinitions
        .map(({ id, hidden }) => ({ id, hidden }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    );
  });

  it("shows the unlocked trophy for hidden achievements and skips unknown ids", () => {
    expect(getUnlockedAchievementMetadata("missing")).toBeNull();
    expect(getUnlockedAchievementMetadata("so_close")?.trophy).toBe(
      achievementGroups.find((group) => group.category === "hidden")
        ?.unlockedImage,
    );
  });
});

describe("Achievements", () => {
  it("switches categories and masks locked hidden achievements", async () => {
    const user = userEvent.setup();
    render(
      <Achievements
        achievementState={{
          achievements: [
            {
              achievementId: "bullseye",
              hidden: false,
              masked: false,
              progress: null,
              target: 1,
              unlocked: true,
              unlockedAt: Date.UTC(2026, 0, 2),
            },
            {
              achievementId: "so_close",
              hidden: true,
              masked: true,
              progress: { current: 0, target: 1 },
              target: 1,
              unlocked: false,
              unlockedAt: null,
            },
          ],
          isCurrentUser: true,
          unlockedCount: 1,
        }}
      />,
    );

    expect(screen.getByRole("tab", { name: "Bronze1" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("Bullseye")).toBeVisible();
    const progress = screen.getByRole("progressbar", {
      name: "Bullseye progress 100%",
    });
    expect(progress).toHaveAttribute("aria-valuetext", "100% complete");
    expect(progress).toHaveAttribute("aria-valuenow", "100");

    await user.click(screen.getByRole("tab", { name: "Hidden0" }));
    expect(screen.getAllByText("Hidden Achievement").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("Unlock this achievement to reveal its details.")
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Hidden Achievement progress 0%")).toBeVisible();
    expect(screen.queryByText(/So Close/)).toBeNull();
  });

  it("leaves out progress the server withholds instead of showing 0%", () => {
    render(
      <Achievements
        achievementState={{
          achievements: [
            {
              achievementId: "bullseye",
              hidden: false,
              masked: false,
              progress: null,
              target: 1,
              unlocked: false,
              unlockedAt: null,
            },
          ],
          isCurrentUser: false,
          unlockedCount: 0,
        }}
      />,
    );

    expect(screen.getByText("Bullseye")).toBeVisible();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText("0%")).toBeNull();
  });
});

describe("AchievementUnlockQueue", () => {
  it("announces the first queued item and advances after its display time", () => {
    vi.useFakeTimers();
    const onItemDone = vi.fn();
    const bronze = achievementGroups[0];

    const { container } = render(
      <AchievementUnlockQueue
        items={[
          {
            achievementName: "Bullseye",
            category: "bronze",
            categoryLabel: bronze.label,
            key: "bullseye",
            trophy: bronze.image,
            trophyAlt: "Bronze trophy",
          },
        ]}
        onItemDone={onItemDone}
      />,
    );

    expect(
      screen.getByText("Bronze achievement unlocked: Bullseye"),
    ).toBeVisible();
    expect(container.querySelectorAll("[aria-live]")).toHaveLength(1);
    expect(
      screen.queryByRole("heading", { name: "Bullseye" }),
    ).not.toBeInTheDocument();
    vi.runAllTimers();
    expect(onItemDone).toHaveBeenCalledOnce();
  });

  it("does not restart a displaying head when unlocks append or callbacks change", () => {
    vi.useFakeTimers();
    const bronze = achievementGroups[0];
    const item = {
      key: "first",
      achievementName: "Bullseye",
      category: "bronze" as const,
      categoryLabel: bronze.label,
      trophy: bronze.image,
      trophyAlt: "Bronze trophy",
    };
    const done = vi.fn();
    const latestDone = vi.fn();
    const view = render(
      <AchievementUnlockQueue items={[item]} onItemDone={done} />,
    );
    act(() => vi.advanceTimersByTime(2000));
    view.rerender(
      <AchievementUnlockQueue
        items={[{ ...item }, { ...item, key: "second" }]}
        onItemDone={latestDone}
      />,
    );
    act(() => vi.advanceTimersByTime(2199));
    expect(latestDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(latestDone).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(8400));
    expect(latestDone).toHaveBeenCalledTimes(1);
  });

  it.each(["empty", "replaced", "unmounted"])(
    "cancels obsolete head timers when %s, including reduced motion",
    (transition) => {
      vi.useFakeTimers();
      vi.stubGlobal("matchMedia", () => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      const bronze = achievementGroups[0];
      const item = {
        key: "first",
        achievementName: "Bullseye",
        category: "bronze" as const,
        categoryLabel: bronze.label,
        trophy: bronze.image,
        trophyAlt: "Bronze trophy",
      };
      const done = vi.fn();
      const view = render(
        <AchievementUnlockQueue items={[item]} onItemDone={done} />,
      );
      act(() => vi.advanceTimersByTime(2000));
      if (transition === "unmounted") view.unmount();
      else
        view.rerender(
          <AchievementUnlockQueue
            items={
              transition === "empty"
                ? []
                : [{ ...item, key: "second", achievementName: "So Close" }]
            }
            onItemDone={done}
          />,
        );
      act(() => vi.advanceTimersByTime(2200));
      expect(done).not.toHaveBeenCalled();
      if (transition === "replaced") {
        expect(
          screen.getByText("Bronze achievement unlocked: So Close"),
        ).toBeVisible();
        act(() => vi.advanceTimersByTime(2000));
        expect(done).toHaveBeenCalledTimes(1);
      }
      view.unmount();
      act(() => vi.runAllTimers());
      expect(done).toHaveBeenCalledTimes(transition === "replaced" ? 1 : 0);
    },
  );

  it("keeps the same live region mounted while the queue fills", () => {
    const bronze = achievementGroups[0];
    const { container, rerender } = render(
      <AchievementUnlockQueue items={[]} onItemDone={vi.fn()} />,
    );
    const liveRegion = container.querySelector("[aria-live]");
    expect(liveRegion).not.toBeNull();

    rerender(
      <AchievementUnlockQueue
        items={[
          {
            achievementName: "Bullseye",
            category: "bronze",
            categoryLabel: bronze.label,
            key: "bullseye",
            trophy: bronze.image,
            trophyAlt: "Bronze trophy",
          },
        ]}
        onItemDone={vi.fn()}
      />,
    );

    expect(container.querySelector("[aria-live]")).toBe(liveRegion);
    expect(liveRegion).toHaveTextContent(
      "Bronze achievement unlocked: Bullseye",
    );
  });
});

it("summarizes profile activity for the current year", () => {
  // The graph uses the viewer's local year, so build the date from local parts;
  // the UTC date is already next year on the evening of December 31.
  const today = formatISO(new Date(), { representation: "date" });
  render(<ActivityGraph days={[{ count: 2, date: today, level: 2 }]} />);
  expect(screen.getByText("Activity")).toBeVisible();
  expect(screen.getByText("2 Games")).toBeVisible();
});

it("uses the singular for a single game", () => {
  const today = new Date().toISOString().slice(0, 10);
  render(<ActivityGraph days={[{ count: 1, date: today, level: 1 }]} />);
  expect(screen.getByText("1 Game")).toBeVisible();
});
