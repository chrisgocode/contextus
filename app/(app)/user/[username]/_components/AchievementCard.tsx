"use client";

import Image, { type StaticImageData } from "next/image";
import type { Achievement } from "@/app/_components/achievement-metadata";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { useHydrated } from "@/lib/use-hydrated";
import ProgressLabel from "./ProgressLabel";

export function AchievementCard({
  achievement,
  badgeClassName,
  categoryLabel,
  image,
  isMasked,
  isUnlocked,
  progressValue,
  unlockedAt,
}: {
  achievement: Achievement;
  badgeClassName: string;
  categoryLabel: string;
  image: StaticImageData;
  isMasked: boolean;
  isUnlocked: boolean;
  // Null when the server withholds it, as on someone else's profile.
  progressValue: number | null;
  unlockedAt: number | null;
}) {
  const progressId = `achievement-progress-${achievement.id}`;
  const progressLabelId = `${progressId}-label`;
  const name = isMasked ? "Hidden Achievement" : achievement.name;
  const description = isMasked
    ? "Unlock this achievement to reveal its details."
    : achievement.description;
  // The server doesn't know the viewer's day or locale, so its HTML only keeps
  // room for the date.
  const isHydrated = useHydrated();
  const unlockedDate =
    unlockedAt === null
      ? null
      : new Intl.DateTimeFormat(isHydrated ? undefined : "en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: isHydrated ? undefined : "UTC",
        }).format(new Date(unlockedAt));

  return (
    <article
      className={cn(
        "flex min-h-50 border bg-muted/20 p-3",
        isUnlocked ? "bg-background" : "opacity-75",
      )}
    >
      <div className="flex w-full flex-col justify-between gap-3">
        <div className="flex flex-row gap-2.5">
          <div className="flex w-14 shrink-0 flex-col">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center border bg-background">
              <Image
                src={image}
                alt=""
                width={44}
                height={44}
                className={isUnlocked ? "" : "opacity-60 grayscale"}
              />
            </div>
            <Badge
              variant="outline"
              className={cn(
                "mt-1 h-5 min-w-14 justify-center rounded-none px-1 text-[10px]",
                badgeClassName,
              )}
            >
              {categoryLabel}
            </Badge>
          </div>

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <h4 className="font-extrabold text-sm leading-tight">{name}</h4>
              {unlockedDate && (
                <span
                  className={cn(
                    "text-muted-foreground text-[11px]",
                    !isHydrated && "invisible",
                  )}
                >
                  {unlockedDate}
                </span>
              )}
            </div>
            <p className="text-foreground/70 text-xs leading-snug">
              {description}
            </p>
          </div>
        </div>

        {progressValue !== null && (
          <div>
            <Field className="relative w-full">
              <span id={progressLabelId} className="sr-only">
                {name} progress {progressValue}%
              </span>
              <ProgressLabel
                id={progressId}
                value={progressValue}
                aria-labelledby={progressLabelId}
                aria-valuetext={`${progressValue}% complete`}
              />
            </Field>
          </div>
        )}
      </div>
    </article>
  );
}
