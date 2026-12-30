"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { appError, appErrorData } from "@/convex/lib/errors";
import type { ErrorContext } from "@/lib/client-errors";
import { useUntilLive } from "@/lib/use-until-live";
import { reportClientError, runMutation } from "@/lib/report-error";
import { useSessionAuth } from "@/lib/use-session-auth";
import { isCreatedRoom, takeCreatedRoom } from "./created-room";
import { peekJoinSource, takeJoinSource } from "./join-source";
import { useServerRoom } from "./server-room";

// Room entry: the auth ordering behind creating and joining a Room, and what
// the Room page should show while it happens. Pages call these hooks and
// render; they don't coordinate auth readiness, pending membership work or
// server error codes themselves.

/** Why creating or joining a Room failed. */
export type EntryFailure =
  | { kind: "guestLimit" }
  | { kind: "error"; message: string };

// The Guest room limit is its own failure; anything else is reported and
// becomes a message to show inline.
function toFailure(
  err: unknown,
  opts: { context: ErrorContext; fallback: string },
): EntryFailure {
  if (appErrorData(err)?.code === "guestRoomLimit")
    return { kind: "guestLimit" };
  const message = reportClientError(err, {
    userMessage: opts.fallback,
    context: opts.context,
    showToast: false,
  });
  return { kind: "error", message };
}

export type RoomEntryAuth = {
  isLoading: boolean;
  isAuthenticated: boolean;
  sessionEnded?: boolean;
  signIn: (provider: "anonymous") => Promise<unknown>;
};

function useConvexEntryAuth(): RoomEntryAuth {
  const auth = useSessionAuth();
  const { signIn: convexSignIn } = useAuthActions();
  const signIn = useCallback(
    async (provider: "anonymous") => {
      // Nothing but the sign-up limit resolves a Guest sign-in without tokens.
      const { signingIn } = await convexSignIn(provider, { limitAsNull: true });
      if (!signingIn) throw appError("rateLimited");
    },
    [convexSignIn],
  );
  return { ...auth, signIn };
}

/**
 * Where Room entry reads auth from: the viewer's session, unless a test provides
 * another hook. The hook must stay the same for the life of the tree.
 */
export const RoomEntryAuthContext =
  createContext<() => RoomEntryAuth>(useConvexEntryAuth);

function useEntryAuth() {
  const useAuth = useContext(RoomEntryAuthContext);
  return useAuth();
}

/**
 * Returns a function that creates a Room, signing in a new Guest first if
 * needed, and resolves with its code or why it failed. Given Friends, it
 * invites them to the Room in the same step. It waits for Convex auth to
 * load, so a click before then takes the right path, and after a Guest
 * sign-in it waits for a signed-in client: `signIn` resolves before the Convex
 * client sends the new token. Invalidated attempts resolve as cancelled so
 * mounted callers can release their controls without navigating.
 */
export function useCreateRoom() {
  const { isLoading, isAuthenticated, sessionEnded, signIn } = useEntryAuth();
  const create = useMutation(api.rooms.create);
  const viewer = useQuery(api.users.getUser, isAuthenticated ? {} : "skip");
  const previousViewer = useRef<string | null>(null);
  type AuthReadiness = "loading" | "anonymous" | "tokenReady";
  type Created =
    | { kind: "created"; code: string }
    | { kind: "cancelled" }
    | EntryFailure;
  const readiness = useRef<AuthReadiness>("loading");
  const hadToken = useRef(false);
  const lifetime = useRef({ active: true, identity: 0 });
  const pending = useRef<Promise<Created> | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const waiters = useRef<
    {
      until: "settled" | "tokenReady";
      resolve: (authenticated: boolean) => void;
    }[]
  >([]);
  const invalidate = useCallback(() => {
    lifetime.current.identity++;
    cancel.current?.();
    cancel.current = null;
    pending.current = null;
    waiters.current = [];
  }, []);

  useEffect(() => {
    const owner = { active: true, identity: 0 };
    lifetime.current = owner;
    return () => {
      owner.active = false;
      invalidate();
    };
  }, [invalidate]);

  useEffect(() => {
    // The previous viewer is gone, so drop what they started. A create from here
    // on goes to whichever viewer the page settles on, as on first load.
    if (sessionEnded && hadToken.current) {
      invalidate();
      previousViewer.current = null;
      hadToken.current = false;
    }
    const next: AuthReadiness = isLoading
      ? "loading"
      : isAuthenticated
        ? "tokenReady"
        : "anonymous";
    if (next !== "loading") {
      if (hadToken.current && next === "anonymous") {
        invalidate();
        previousViewer.current = null;
      }
      hadToken.current = next === "tokenReady";
    }
    readiness.current = next;
    if (next === "loading") return;
    waiters.current = waiters.current.filter((waiter) => {
      if (waiter.until === "tokenReady" && next !== "tokenReady") return true;
      waiter.resolve(next === "tokenReady");
      return false;
    });
  }, [isLoading, isAuthenticated, sessionEnded, invalidate]);

  useEffect(() => {
    const next = viewer?._id ?? null;
    if (
      previousViewer.current !== null &&
      next !== null &&
      previousViewer.current !== next
    ) {
      invalidate();
    }
    if (next !== null) previousViewer.current = next;
  }, [viewer?._id, invalidate]);

  return useCallback(
    (invite?: Id<"users">[]): Promise<Created> => {
      if (pending.current) return pending.current;
      const owner = lifetime.current;
      const abandoned = (): Created => ({ kind: "cancelled" });
      const cancelled = new Promise<Created>((resolve) => {
        cancel.current = () => resolve(abandoned());
      });
      const settledAuth = (until: "settled" | "tokenReady") =>
        readiness.current === "tokenReady" ||
        (readiness.current === "anonymous" && until === "settled")
          ? Promise.resolve(readiness.current === "tokenReady")
          : new Promise<boolean>((resolve) =>
              waiters.current.push({ until, resolve }),
            );
      const operation = async (): Promise<Created> => {
        const identity = owner.identity;
        const current = () => owner.active && owner.identity === identity;
        try {
          if (!(await settledAuth("settled"))) {
            if (!current()) return abandoned();
            await signIn("anonymous");
            if (!current()) return abandoned();
            await settledAuth("tokenReady");
          }
          if (!current()) return abandoned();
          const { code } = await create(invite === undefined ? {} : { invite });
          if (!current()) return abandoned();
          return { kind: "created", code };
        } catch (err) {
          if (!current()) return abandoned();
          return toFailure(err, {
            context:
              invite === undefined ? "room.create" : "room.playWithFriends",
            fallback: "Could not create room. Try again.",
          });
        }
      };
      const promise = Promise.race([operation(), cancelled]).finally(() => {
        if (pending.current === promise) {
          pending.current = null;
          cancel.current = null;
        }
      });
      pending.current = promise;
      return promise;
    },
    [create, signIn],
  );
}

type RoomData = NonNullable<FunctionReturnType<typeof api.rooms.getByCode>>;

type Games = FunctionReturnType<typeof api.games.listFinished>;

/** A Room as its member sees it. */
export type RoomView = {
  data: RoomData;
  activeGame: Games[number] | null | undefined;
  lastFinished: Games | undefined;
};

/** What the Room page shows. */
export type RoomEntry =
  // `waiting`: this client just created the Room, so it opens on game setup.
  | { kind: "loading"; waiting: boolean }
  | { kind: "notFound" }
  // The Room ended; the page goes home.
  | { kind: "ended" }
  // The viewer was a member here and left in another tab; the page goes home.
  | { kind: "leftElsewhere" }
  // `joinAsGuest` resolves to whether the Guest signed in, which is before
  // `needsAuth` ends; a failure is reported.
  | { kind: "needsAuth"; code: string; joinAsGuest: () => Promise<boolean> }
  // Signed in, but the server no longer knows the viewer.
  | { kind: "sessionExpired" }
  | { kind: "guestLimit" }
  | { kind: "joinFailed"; message: string }
  | { kind: "joining"; waiting: boolean }
  // `leave` resolves to whether the viewer left; a failure is reported.
  | { kind: "member"; view: RoomView; leave: () => Promise<boolean> }
  // The Room as it looked when the viewer left. Once the leave lands, the
  // queries describe a non-member, so this stays until the page is gone.
  | { kind: "leaving"; view: RoomView };

/** How long the server's Room may stand in for a live one. */
export const LIVE_ROOM_LIMIT_MS = 10_000;

/**
 * Loads a Room by code, joins it once the viewer is signed in and the Room is
 * active, and says what the page should show. A failed join stays failed for
 * that viewer and Room, and a join started for a previous viewer, Room, or
 * mounted page can't overwrite the current state. Leaving stops the page from
 * rejoining the Room it is leaving, here or in any other tab that has it open.
 */
export function useRoomEntry(code: string): RoomEntry {
  const sentRoom = useServerRoom();
  const serverRoom = sentRoom?.code === code ? sentRoom : null;
  const { signIn, ...auth } = useEntryAuth();
  const liveData = useQuery(api.rooms.getByCode, { code });
  // Auth and the Room switch to live together, so the page never pairs the
  // server's answer to one with the browser's answer to the other.
  const isLive = !auth.isLoading && liveData !== undefined;
  const { isLoading, isAuthenticated, data } = useUntilLive(
    serverRoom === null ? undefined : { ...serverRoom, isLoading: false },
    { ...auth, data: liveData },
    isLive,
  );
  // The server's Room must not pass for a live one if the browser never
  // reaches Convex.
  const [isOverdue, setIsOverdue] = useState(false);
  useEffect(() => {
    if (isLive) return;
    const timer = setTimeout(setIsOverdue, LIVE_ROOM_LIMIT_MS, true);
    return () => clearTimeout(timer);
  }, [isLive]);
  const join = useMutation(api.rooms.join);
  const leaveMutation = useMutation(api.rooms.leave);
  const viewerUserId = data?.viewerUserId ?? null;
  const isMember =
    viewerUserId !== null &&
    data != null &&
    data.members.some((m) => m.userId === viewerUserId);
  const key = `${code}:${isAuthenticated}:${viewerUserId}`;
  // Identity, rather than the key alone, distinguishes A → B → A visits.
  const [scope, setScope] = useState(() => ({ key }));
  type Progress =
    | { kind: "idle" }
    | { kind: "failed"; failure: EntryFailure }
    | { kind: "leaving"; view: RoomView };
  const [progress, setProgress] = useState<Progress>({ kind: "idle" });
  if (scope.key !== key) {
    setScope({ key });
    setProgress({ kind: "idle" });
  }
  const attempt = scope;
  const leavingView =
    scope.key === key && progress.kind === "leaving" ? progress.view : null;
  const joinFailure =
    scope.key === key && progress.kind === "failed" ? progress.failure : null;
  // A Guest whose data is moving to the account they just signed in to. Their
  // session ends shortly, which starts a new visit.
  const isMerging = data?.viewerIsMerging === true;
  // The visit in which the viewer was last a member. Otherwise membership ends
  // only when they leave, so another tab did, and joining would undo it.
  const [memberDuring, setMemberDuring] = useState<typeof scope | null>(null);
  if (isMember && scope.key === key && memberDuring !== scope)
    setMemberDuring(scope);
  const leftElsewhere =
    data != null &&
    !isMember &&
    !isMerging &&
    scope.key === key &&
    memberDuring === scope;
  const shouldJoin =
    !isLoading &&
    data != null &&
    isAuthenticated &&
    viewerUserId !== null &&
    data.room.status === "active" &&
    !isMember &&
    !isMerging &&
    !leftElsewhere &&
    joinFailure === null &&
    leavingView === null;

  // Consumed on mount, so a visit abandoned before the game query resolves
  // can't leave the marker set for a later visit to the same room.
  const [destination, setDestination] = useState(() => ({
    code,
    created: isCreatedRoom(code),
    source: { via: peekJoinSource(code) },
  }));
  if (destination.code !== code) {
    setDestination({
      code,
      created: isCreatedRoom(code),
      source: { via: peekJoinSource(code) },
    });
  }
  useEffect(() => {
    takeCreatedRoom(code);
    takeJoinSource(code);
  }, [code]);
  const consumedSources = useRef(new WeakSet<object>());
  const created = destination.code === code && destination.created;
  const roomId = data != null && isMember ? data.room._id : null;
  // The Room's newest Game, whatever its status. A Game starts only once the one
  // before it has ended, so this is the active Game if there is one. Asking for
  // both in one query shows how a Game ended in the same update that ends it.
  const latest = useQuery(
    api.games.listFinished,
    roomId !== null ? { roomId } : "skip",
  );
  const liveGame =
    latest === undefined
      ? undefined
      : (latest.find((game) => game.status === "in_progress") ?? null);
  const activeGameResult = useUntilLive(
    serverRoom?.activeGame,
    liveGame,
    liveGame !== undefined,
  );
  // A room this client just created has no game yet, so skip straight to the
  // setup calendar rather than flashing the guess list skeleton.
  if (created && activeGameResult !== undefined)
    setDestination({ ...destination, created: false });
  const activeGame =
    activeGameResult === undefined && created ? null : activeGameResult;
  const lastFinished = activeGame === null ? latest : undefined;

  const currentAttempt = useRef<typeof attempt | null>(attempt);
  const pendingAttempt = useRef<typeof attempt | null>(null);
  useEffect(() => {
    currentAttempt.current = attempt;
    return () => {
      currentAttempt.current = null;
    };
  }, [attempt]);

  useEffect(() => {
    if (!shouldJoin || pendingAttempt.current === attempt) return;
    pendingAttempt.current = attempt;
    const via = consumedSources.current.has(destination.source)
      ? undefined
      : destination.source.via;
    consumedSources.current.add(destination.source);
    join(via === undefined ? { code } : { code, via })
      .catch((err) => {
        if (currentAttempt.current !== attempt) return;
        // Shown in place of the Room, including the Guest room limit.
        setProgress({
          kind: "failed",
          failure: toFailure(err, {
            context: "room.autojoin",
            fallback: "Could not join room. Try again.",
          }),
        });
      })
      .finally(() => {
        if (pendingAttempt.current === attempt) pendingAttempt.current = null;
      });
  }, [attempt, code, destination.source, join, shouldJoin]);

  if (leavingView !== null) return { kind: "leaving", view: leavingView };
  if (data?.room.status === "ended") return { kind: "ended" };
  if (isLoading || data === undefined || (isOverdue && !isLive))
    return { kind: "loading", waiting: created };
  if (data === null) return { kind: "notFound" };
  if (!isAuthenticated) {
    return {
      kind: "needsAuth",
      code: data.room.code,
      joinAsGuest: async () => {
        const result = await runMutation(() => signIn("anonymous"), {
          context: "room.guestJoin",
          fallback: "Could not join as guest. Try again.",
        });
        return result.ok;
      },
    };
  }
  if (viewerUserId === null) return { kind: "sessionExpired" };
  if (leftElsewhere) return { kind: "leftElsewhere" };
  if (!isMember) {
    if (joinFailure?.kind === "guestLimit") return { kind: "guestLimit" };
    if (joinFailure?.kind === "error")
      return { kind: "joinFailed", message: joinFailure.message };
    return { kind: "joining", waiting: created };
  }
  const view = { data, activeGame, lastFinished };
  return {
    kind: "member",
    view,
    leave: async () => {
      if (currentAttempt.current !== attempt) return false;
      setProgress({ kind: "leaving", view });
      try {
        await leaveMutation({ roomId: data.room._id });
        return currentAttempt.current === attempt;
      } catch (err) {
        if (currentAttempt.current !== attempt) return false;
        reportClientError(err, {
          context: "room.leave",
          userMessage: "Could not leave room.",
        });
        setProgress({ kind: "idle" });
        return false;
      }
    },
  };
}
