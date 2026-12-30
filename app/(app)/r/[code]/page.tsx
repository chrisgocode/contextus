"use client";

import { useMutation } from "convex/react";
import {
  Copy01Icon,
  MoreHorizontalIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useRef, useState } from "react";
import {
  AchievementUnlockQueue,
  type AchievementUnlockQueueItem,
} from "@/app/_components/AchievementUnlockQueue";
import { getUnlockedAchievementMetadata } from "@/app/_components/achievement-metadata";
import { FriendsPanel } from "@/app/_components/FriendsPanel";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AppearancePicker } from "@/components/AppearancePicker";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/convex/_generated/api";
import { reportClientError, runMutation } from "@/lib/report-error";
import { testIds } from "@/lib/test-ids";
import { useHydrated } from "@/lib/use-hydrated";
import { AssistSheet } from "./_components/AssistSheet";
import { EndGameBanner } from "./_components/EndGameBanner";
import { preloadCalendar } from "./_components/calendar-loader";
import { GameSetupCalendar } from "./_components/GameSetupCalendar";
import { GuessInput } from "./_components/GuessInput";
import { GuessList } from "./_components/GuessList";
import { GuestLimitPrompt } from "./_components/GuestLimitPrompt";
import { HostRequestRows } from "./_components/HostRequestRows";
import { MemberFriendAction } from "./_components/MemberFriendAction";
import { PendingRequestsProvider } from "./_components/PendingRequests";
import { RequestRows } from "./_components/RequestRows";
import { GuessListSkeleton, RoomSkeleton } from "./_components/RoomSkeleton";
import { usePresenceSet } from "./_components/usePresenceSet";
import { type RoomView, useRoomEntry } from "./_components/room-entry";

export default function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = use(params);
  return (
    <RoomDestination key={code.toUpperCase()} upper={code.toUpperCase()} />
  );
}

function RoomDestination({ upper }: { upper: string }) {
  const router = useRouter();
  const entry = useRoomEntry(upper);
  const endRoom = useMutation(api.rooms.endRoom);
  const [copied, setCopied] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Start fetching the calendar chunk now rather than once the room and game
  // queries say it's needed, so it isn't a second round trip for hosts.
  // (Creating a room from home starts it even earlier.)
  useEffect(() => preloadCalendar(), []);

  useEffect(() => {
    if (entry.kind === "ended" || entry.kind === "leftElsewhere")
      router.replace("/");
  }, [entry.kind, router]);

  const roomPath = `/r/${upper}`;
  const roomHandlers = (view: RoomView) => ({
    onLeave: async () => {
      if (entry.kind !== "member") return;
      const left = await entry.leave();
      if (left && mounted.current) router.push("/");
    },
    onEnd: async () => {
      const result = await runMutation(
        () => endRoom({ roomId: view.data.room._id }),
        { context: "room.end", fallback: "Could not end room." },
      );
      if (result.ok && mounted.current) router.push("/");
    },
    copied,
    onCopy: () => {
      navigator.clipboard
        .writeText(view.data.room.code)
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
        .catch((err) => {
          reportClientError(err, {
            userMessage: "Copy failed.",
            context: "room.clipboard",
          });
        });
    },
  });

  switch (entry.kind) {
    case "loading":
    case "joining":
      return <RoomSkeleton waiting={entry.waiting} />;
    case "ended":
    case "leftElsewhere":
      return <RoomSkeleton />;
    case "notFound":
      return (
        <Centered>
          <p>Room not found.</p>
          <Button onClick={() => router.push("/")}>Home</Button>
        </Centered>
      );
    case "needsAuth":
      return (
        <GuestJoinPrompt
          code={entry.code}
          onGuest={entry.joinAsGuest}
          signInHref={`/signin?redirectTo=${encodeURIComponent(roomPath)}`}
        />
      );
    case "sessionExpired":
      return (
        <Centered>
          <p>Session expired.</p>
          <Button onClick={() => window.location.reload()}>Retry</Button>
        </Centered>
      );
    case "guestLimit":
      return (
        <Centered>
          <GuestLimitPrompt redirectTo={roomPath}>
            <Button variant="outline" onClick={() => router.push("/")}>
              Cancel
            </Button>
          </GuestLimitPrompt>
        </Centered>
      );
    case "joinFailed":
      return (
        <Centered>
          <p>{entry.message}</p>
          <Button onClick={() => window.location.reload()}>Retry</Button>
          <Button variant="outline" onClick={() => router.push("/")}>
            Home
          </Button>
        </Centered>
      );
    case "member":
    case "leaving":
      return <RoomLoaded {...entry.view} {...roomHandlers(entry.view)} />;
  }
}

function GuestJoinPrompt({
  code,
  onGuest,
  signInHref,
}: {
  code: string;
  onGuest: () => Promise<boolean>;
  signInHref: string;
}) {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-4 py-6 sm:p-8">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">Room</p>
        <h1 className="font-mono text-4xl font-bold tracking-widest">{code}</h1>
        <p className="text-muted-foreground">
          Join as a guest to play now, or sign in if you want to host later.
        </p>
      </div>
      {/* This can be on screen before its JavaScript has loaded. React keeps
          a form's submissions until then and runs them, unlike clicks. */}
      <form
        className="flex flex-col gap-2 sm:flex-row"
        action={() => {
          if (pending.current) return;
          pending.current = true;
          setBusy(true);
          // Once signed in, stay busy until the Room replaces this prompt.
          // Another press before then would create a second Guest.
          void onGuest().then((joined) => {
            if (joined) return;
            pending.current = false;
            setBusy(false);
          });
        }}
      >
        <Button type="submit" disabled={busy}>
          {busy ? "Joining…" : "Join as guest"}
        </Button>
        <Button asChild variant="outline">
          <Link href={signInHref}>Sign in</Link>
        </Button>
      </form>
    </main>
  );
}

type RoomLoadedProps = RoomView & {
  onLeave: () => void;
  onEnd: () => void;
  copied: boolean;
  onCopy: () => void;
};

function RoomLoaded({
  data,
  activeGame,
  lastFinished,
  onLeave,
  onEnd,
  copied,
  onCopy,
}: RoomLoadedProps) {
  const { room, members, isViewerHost, viewerUserId } = data;
  const recent = lastFinished?.[0] ?? null;
  const onlineSet = usePresenceSet(room._id, viewerUserId);
  const hostMember = members.find((m) => m.isHost);
  const viewerMember = members.find((m) => m.userId === viewerUserId);
  const isHydrated = useHydrated();
  const [achievementUnlocks, setAchievementUnlocks] = useState<
    AchievementUnlockQueueItem[]
  >([]);
  const [duplicateGuess, setDuplicateGuess] = useState<{
    gameId: string;
    lemma: string;
  } | null>(null);
  const dismissAchievementUnlock = useCallback(() => {
    setAchievementUnlocks((items) => items.slice(1));
  }, []);

  function onAchievementsUnlocked(ids: string[]) {
    const unlockedAt = Date.now();
    const items = ids.flatMap((id, index) => {
      const metadata = getUnlockedAchievementMetadata(id);
      if (metadata === null) return [];
      return [
        {
          key: `${id}-${unlockedAt}-${index}`,
          achievementName: metadata.achievement.name,
          category: metadata.achievement.category,
          categoryLabel: metadata.group.label,
          trophy: metadata.trophy,
        },
      ];
    });
    setAchievementUnlocks((current) => [...current, ...items]);
  }

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-4 py-6 sm:p-8">
      <header className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">Room</p>
          <h1 className="truncate font-mono text-3xl font-bold tracking-widest">
            {room.code}
          </h1>
        </div>
        {/* Room actions that aren't part of playing sit in one menu, so the
            header stays a single row on phones. */}
        {/* These can be on screen before their JavaScript has loaded, so they
            stay disabled until a press does something. */}
        <fieldset
          disabled={!isHydrated}
          className="flex shrink-0 items-center gap-1 sm:gap-2"
        >
          {/* Icon-only on phones, so the room code isn't truncated. */}
          <Button
            variant="outline"
            onClick={onCopy}
            className="w-8 px-0 sm:w-auto sm:min-w-28 sm:px-2.5"
          >
            <HugeiconsIcon
              icon={copied ? Tick02Icon : Copy01Icon}
              strokeWidth={2}
              aria-hidden="true"
            />
            <span className="sr-only sm:not-sr-only">
              {copied ? "Copied!" : "Copy code"}
            </span>
          </Button>
          <AppearancePicker />
          <FriendsPanel roomId={room._id} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Room menu">
                <HugeiconsIcon
                  icon={MoreHorizontalIcon}
                  strokeWidth={2}
                  aria-hidden="true"
                  className="size-5"
                />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuItem onSelect={onLeave}>Leave room</DropdownMenuItem>
              {isViewerHost && (
                <DropdownMenuItem variant="destructive" onSelect={onEnd}>
                  End room
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </fieldset>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="flex flex-col gap-6 min-w-0">
          {activeGame === undefined ? (
            <GuessListSkeleton />
          ) : activeGame === null ? (
            <>
              {recent &&
                (recent.status === "won" || recent.status === "given_up") && (
                  <EndGameBanner
                    status={recent.status}
                    answerLemma={recent.answerLemma}
                    gameId={recent._id}
                    totals={recent.totals}
                  />
                )}
              <GameSetupCalendar roomId={room._id} isHost={isViewerHost} />
            </>
          ) : (
            <PendingRequestsProvider
              gameId={activeGame._id}
              isHost={isViewerHost}
            >
              <GuessInput
                gameId={activeGame._id}
                onAchievementsUnlocked={onAchievementsUnlocked}
                onDuplicate={(lemma) =>
                  setDuplicateGuess(
                    lemma ? { gameId: activeGame._id, lemma } : null,
                  )
                }
              >
                <AssistSheet />
              </GuessInput>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Game #{activeGame.contextoGameId}
              </p>
              <HostRequestRows />
              {hostMember && viewerMember && (
                <RequestRows
                  host={hostMember.player}
                  viewer={viewerMember.player}
                />
              )}
              <GuessList
                gameId={activeGame._id}
                revision={activeGame.logRevision ?? 0}
                members={members.map((m) => m.player)}
                duplicate={
                  duplicateGuess?.gameId === activeGame._id
                    ? duplicateGuess.lemma
                    : null
                }
              />
            </PendingRequestsProvider>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="border p-4">
            <h2 className="font-semibold mb-3">Members</h2>
            <ul
              className="flex flex-col gap-2"
              data-testid={testIds.roomMembers}
            >
              {members.map((m) => {
                const online =
                  m.userId === viewerUserId || onlineSet.has(m.userId);
                return (
                  <li
                    key={m.userId}
                    className="flex items-center gap-2 rounded-md px-2 py-1"
                  >
                    <div
                      className={`flex min-w-0 flex-1 items-center gap-2 ${
                        online ? "" : "opacity-50"
                      }`}
                    >
                      {/* Filled vs. hollow, so status doesn't rely on colour. */}
                      <span
                        role="img"
                        aria-label={online ? "Online" : "Offline"}
                        title={online ? "Online" : "Offline"}
                        className={`h-2 w-2 rounded-full ${
                          online
                            ? "bg-emerald-400"
                            : "border border-muted-foreground"
                        }`}
                      />
                      <Avatar className="h-6 w-6">
                        {m.player.image && (
                          <AvatarImage
                            src={m.player.image}
                            alt={m.player.name}
                          />
                        )}
                        <AvatarFallback>
                          {m.player.name.slice(0, 1).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <span className="text-sm flex-1 truncate">
                        {m.player.name}
                      </span>
                      {m.isHost && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-xs text-amber-200">
                          host
                        </span>
                      )}
                    </div>
                    {/* Guests can't have Friends, on either side. */}
                    {viewerMember?.player.isGuest === false &&
                      m.userId !== viewerUserId &&
                      !m.player.isGuest && (
                        <MemberFriendAction
                          userId={m.userId}
                          name={m.player.name}
                        />
                      )}
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>
      </div>

      <AchievementUnlockQueue
        items={achievementUnlocks}
        onItemDone={dismissAchievementUnlock}
      />
    </main>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4 py-6 sm:p-8">
      <div className="flex flex-col items-center gap-2 text-center">
        {children}
      </div>
    </main>
  );
}
