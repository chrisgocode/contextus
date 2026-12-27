import type { Id } from "../_generated/dataModel";
import {
  type CounterRuleId,
  type EventRuleContext,
  counterRulesFor,
  evaluateCounterRules,
  matchingEventRules,
  matchingSolveRules,
} from "./achievementRules";
import { dateForContextoGameId } from "./dates";
import { type ColorBucket, classifyDistance } from "./distanceColor";
import {
  DEFAULT_TIME_ZONE,
  type LocalTime,
  localTime,
  streakEndingOn,
  utcDayKey,
} from "./localTime";

export type AchievementId =
  | "youll_get_there"
  | "getting_warmer"
  | "hot_on_the_trail"
  | "bullseye"
  | "word_explorer"
  | "on_a_roll"
  | "sharp_mind"
  | "habit_formed"
  | "linguist"
  | "lucky_shot"
  | "it_happens"
  | "the_mellow_yellow"
  | "green_thumb"
  | "scorching_hot"
  | "mind_reader"
  | "unstoppable"
  | "lexicon_master"
  | "really"
  | "lukewarm"
  | "green_machine"
  | "no_backtracking"
  | "psychic"
  | "century_club"
  | "one_and_done"
  | "dictionary_incarnate"
  | "skill_issue"
  | "close_enough"
  | "flow_state"
  | "so_close"
  | "rabbit_hole"
  | "night_owl"
  | "early_bird"
  | "comeback_kid";

export type AchievementDefinition = {
  id: AchievementId;
  target: number;
  hidden: boolean;
  active: boolean;
};

export const achievementDefinitions: AchievementDefinition[] = [
  { id: "youll_get_there", target: 1, hidden: false, active: true },
  { id: "getting_warmer", target: 1, hidden: false, active: true },
  { id: "hot_on_the_trail", target: 1, hidden: false, active: true },
  { id: "bullseye", target: 1, hidden: false, active: true },
  { id: "word_explorer", target: 10, hidden: false, active: true },
  { id: "on_a_roll", target: 3, hidden: false, active: true },
  { id: "sharp_mind", target: 1, hidden: false, active: true },
  { id: "habit_formed", target: 7, hidden: false, active: true },
  { id: "linguist", target: 50, hidden: false, active: true },
  { id: "lucky_shot", target: 1, hidden: false, active: true },
  { id: "it_happens", target: 250, hidden: false, active: true },
  { id: "the_mellow_yellow", target: 100, hidden: false, active: true },
  { id: "green_thumb", target: 50, hidden: false, active: true },
  { id: "scorching_hot", target: 1, hidden: false, active: true },
  { id: "mind_reader", target: 1, hidden: false, active: true },
  { id: "unstoppable", target: 15, hidden: false, active: true },
  { id: "lexicon_master", target: 100, hidden: false, active: true },
  { id: "really", target: 1000, hidden: false, active: true },
  { id: "lukewarm", target: 500, hidden: false, active: true },
  { id: "green_machine", target: 250, hidden: false, active: true },
  { id: "no_backtracking", target: 1, hidden: false, active: true },
  { id: "psychic", target: 1, hidden: false, active: true },
  { id: "century_club", target: 30, hidden: false, active: true },
  { id: "one_and_done", target: 1, hidden: false, active: true },
  { id: "dictionary_incarnate", target: 250, hidden: false, active: true },
  { id: "skill_issue", target: 5000, hidden: false, active: true },
  { id: "close_enough", target: 2500, hidden: false, active: true },
  { id: "flow_state", target: 1000, hidden: false, active: true },
  { id: "so_close", target: 1, hidden: true, active: true },
  { id: "rabbit_hole", target: 50, hidden: true, active: true },
  { id: "night_owl", target: 1, hidden: true, active: true },
  { id: "early_bird", target: 1, hidden: true, active: true },
  { id: "comeback_kid", target: 1, hidden: true, active: true },
];

// Longest streak any achievement asks for; older solve days never matter.
const STREAK_LOOKBACK_DAYS = Math.max(
  ...counterRulesFor("streakDays").map((rule) => rule.threshold),
);

export type AchievementStats = {
  redGuesses: number;
  yellowGuesses: number;
  greenGuesses: number;
  uniqueSolves: number;
};

export type GamePlayerStats = {
  realGuessCount: number;
  bestDistance: number;
  lastDistance: number;
  noBacktrackingSoFar: boolean;
};

export type UserGameHistoryState = {
  firstAttemptAt?: number;
  firstAttemptDistance?: number;
  firstSolvedAt?: number;
};

export type AcceptedGuessEvent = {
  gameId: Id<"games">;
  contextoGameId: number;
  userId: Id<"users">;
  distance: number;
  source: "guess" | "hint";
  won: boolean;
  // Real Guesses by every player in the Game, this one included.
  teamGuessCount: number;
  now: number;
};

const COLOR_COUNTERS = {
  red: "redGuesses",
  yellow: "yellowGuesses",
  green: "greenGuesses",
} as const satisfies Record<ColorBucket, CounterRuleId>;

export type ColorCounter = (typeof COLOR_COUNTERS)[ColorBucket];

export type AchievementRepository = {
  getOrCreateStats(userId: Id<"users">): Promise<AchievementStats>;
  saveStats(userId: Id<"users">, stats: AchievementStats): Promise<void>;
  updateProgress(
    userId: Id<"users">,
    achievementId: AchievementId,
    current: number,
    target: number,
    hidden: boolean,
    now: number,
  ): Promise<void>;
  unlock(
    userId: Id<"users">,
    achievementId: AchievementId,
    now: number,
  ): Promise<boolean>;
  // Records the Guess in the player's lifetime and per-Game stats, counting it
  // under `color`.
  recordRealGuess(
    event: AcceptedGuessEvent,
    color: ColorCounter,
  ): Promise<{
    colorTotal: number;
    playerStats: GamePlayerStats;
    // The player's history for the puzzle, read only when `resumed` is false.
    history: UserGameHistoryState | null;
    isFirstEverAttemptForPuzzle: boolean;
    // The player's previous Guess was in this Game too.
    resumed: boolean;
  }>;
  listActiveGuessers(gameId: Id<"games">): Promise<Id<"users">[]>;
  markSolvedOnce(
    userId: Id<"users">,
    gameId: Id<"games">,
    contextoGameId: number,
    now: number,
  ): Promise<boolean>;
  getTimeZone(userId: Id<"users">): Promise<string | undefined>;
  // Returns false if the user already has a solve on `dayKey`.
  recordSolveDay(userId: Id<"users">, dayKey: string): Promise<boolean>;
  // The user's latest solve days on or before `dayKey`, newest first.
  listSolveDaysThrough(
    userId: Id<"users">,
    dayKey: string,
    limit: number,
  ): Promise<string[]>;
};

export function createAchievementService(deps: {
  repo: AchievementRepository;
  definitions?: AchievementDefinition[];
  classify?: (distance: number) => ColorBucket;
}) {
  const definitions = deps.definitions ?? achievementDefinitions;
  const definitionMap = new Map(definitions.map((d) => [d.id, d]));
  const classify = deps.classify ?? classifyDistance;

  async function updateProgress(
    userId: Id<"users">,
    achievementId: AchievementId,
    current: number,
    now: number,
  ) {
    const definition = definitionMap.get(achievementId);
    if (definition === undefined) return;
    await deps.repo.updateProgress(
      userId,
      achievementId,
      current,
      definition.target,
      definition.hidden,
      now,
    );
  }

  function isActiveAchievement(achievementId: AchievementId): boolean {
    return definitionMap.get(achievementId)?.active === true;
  }

  async function unlock(
    userId: Id<"users">,
    achievementId: AchievementId,
    now: number,
  ) {
    const definition = definitionMap.get(achievementId);
    if (definition === undefined || !definition.active) return false;
    return await deps.repo.unlock(userId, achievementId, now);
  }

  async function recordAcceptedGuess(event: AcceptedGuessEvent) {
    const newlyUnlockedAchievementIds: AchievementId[] = [];
    const unlockForUser = async (
      userId: Id<"users">,
      achievementId: AchievementId,
      now: number,
    ) => {
      const unlocked = await unlock(userId, achievementId, now);
      if (unlocked && userId === event.userId) {
        newlyUnlockedAchievementIds.push(achievementId);
      }
    };

    if (event.source !== "guess") return newlyUnlockedAchievementIds;

    const color = COLOR_COUNTERS[classify(event.distance)];
    const {
      colorTotal,
      playerStats,
      history,
      isFirstEverAttemptForPuzzle,
      resumed,
    } = await deps.repo.recordRealGuess(event, color);
    // Counters climb one at a time, so most Guesses can only unlock what their
    // new total lands on. The first Guess after coming to a Game checks every
    // threshold, which catches achievements added since.
    const thresholds = resumed ? "reached now" : "all";
    await applyCounterRules(
      event.userId,
      color,
      colorTotal,
      event.now,
      unlockForUser,
      thresholds,
    );
    await applyCounterRules(
      event.userId,
      "gameRealGuesses",
      playerStats.realGuessCount,
      event.now,
      unlockForUser,
      thresholds,
    );

    const teamGuessCount = event.won ? event.teamGuessCount : null;
    if (event.won) {
      const activeGuessers = await deps.repo.listActiveGuessers(event.gameId);
      for (const participantUserId of activeGuessers) {
        const isNewSolve = await deps.repo.markSolvedOnce(
          participantUserId,
          event.gameId,
          event.contextoGameId,
          event.now,
        );
        if (isNewSolve) {
          await applySolveTotals(participantUserId, event.now, unlockForUser);
        }
        if (participantUserId !== event.userId) {
          for (const rule of matchingEventRules({
            distance: event.distance,
            hasSolvedPuzzleBefore: true,
            isFirstEverAttemptForPuzzle: false,
            playerStats,
            teamGuessCount,
            won: true,
          })) {
            if (
              rule.predicateId !== "winnerTeamGuessesUnder50" &&
              rule.predicateId !== "winnerTeamGuessesUnder25" &&
              rule.predicateId !== "winnerTeamGuessesUnder5"
            )
              continue;
            await updateProgress(
              participantUserId,
              rule.achievementId,
              rule.progress,
              event.now,
            );
            await unlockForUser(
              participantUserId,
              rule.achievementId,
              event.now,
            );
          }
        }
        await applySolveCredit(
          participantUserId,
          event.contextoGameId,
          event.now,
          unlockForUser,
        );
      }
    }
    await applyEventRules(
      event.userId,
      {
        distance: event.distance,
        hasSolvedPuzzleBefore: history?.firstSolvedAt !== undefined,
        isFirstEverAttemptForPuzzle,
        playerStats,
        teamGuessCount,
        won: event.won,
      },
      event.now,
      unlockForUser,
    );
    return newlyUnlockedAchievementIds;
  }

  async function applySolveTotals(
    userId: Id<"users">,
    now: number,
    unlockForUser: (
      userId: Id<"users">,
      achievementId: AchievementId,
      now: number,
    ) => Promise<void>,
  ) {
    const stats = await deps.repo.getOrCreateStats(userId);
    stats.uniqueSolves += 1;
    await deps.repo.saveStats(userId, stats);
    await applyCounterRules(
      userId,
      "uniqueSolves",
      stats.uniqueSolves,
      now,
      unlockForUser,
    );
  }

  // Achievements that depend on when the player solved, in their local time.
  async function applySolveCredit(
    userId: Id<"users">,
    contextoGameId: number,
    now: number,
    unlockForUser: (
      userId: Id<"users">,
      achievementId: AchievementId,
      now: number,
    ) => Promise<void>,
  ) {
    const timeZone = (await deps.repo.getTimeZone(userId)) ?? DEFAULT_TIME_ZONE;
    const local = localTime(now, timeZone);
    const releaseDayKey = utcDayKey(
      dateForContextoGameId(contextoGameId).getTime(),
    );
    for (const rule of matchingSolveRules({
      localMinuteOfDay: local.minuteOfDay,
      minutesSinceRelease:
        local.dayKey === releaseDayKey ? local.minuteOfDay : null,
    })) {
      if (!isActiveAchievement(rule.achievementId)) continue;
      await updateProgress(userId, rule.achievementId, rule.progress, now);
      await unlockForUser(userId, rule.achievementId, now);
    }
    await applySolveStreak(userId, local, now, unlockForUser);
  }

  async function applySolveStreak(
    userId: Id<"users">,
    { dayKey }: LocalTime,
    now: number,
    unlockForUser: (
      userId: Id<"users">,
      achievementId: AchievementId,
      now: number,
    ) => Promise<void>,
  ) {
    if (!(await deps.repo.recordSolveDay(userId, dayKey))) return;
    const recentDays = await deps.repo.listSolveDaysThrough(
      userId,
      dayKey,
      STREAK_LOOKBACK_DAYS,
    );
    await applyCounterRules(
      userId,
      "streakDays",
      streakEndingOn(dayKey, new Set(recentDays)),
      now,
      unlockForUser,
    );
  }

  async function applyCounterRules(
    userId: Id<"users">,
    counterId: CounterRuleId,
    value: number,
    now: number,
    unlockForUser: (
      userId: Id<"users">,
      achievementId: AchievementId,
      now: number,
    ) => Promise<void>,
    thresholds: "all" | "reached now" = "all",
  ) {
    for (const rule of evaluateCounterRules(counterId, value)) {
      if (!isActiveAchievement(rule.achievementId)) continue;
      // Profiles read progress on the other counters from the counters.
      if (counterId === "streakDays") {
        await updateProgress(userId, rule.achievementId, value, now);
      }
      if (thresholds === "reached now" && value !== rule.threshold) continue;
      if (rule.shouldUnlock) {
        await unlockForUser(userId, rule.achievementId, now);
      }
    }
  }

  async function applyEventRules(
    userId: Id<"users">,
    context: EventRuleContext,
    now: number,
    unlockForUser: (
      userId: Id<"users">,
      achievementId: AchievementId,
      now: number,
    ) => Promise<void>,
  ) {
    for (const rule of matchingEventRules(context)) {
      if (!isActiveAchievement(rule.achievementId)) continue;
      await updateProgress(userId, rule.achievementId, rule.progress, now);
      await unlockForUser(userId, rule.achievementId, now);
    }
  }

  // Applies a counter total computed outside a Game turn, like a Guest
  // merge's combined totals, under the same policy as Game turns.
  async function applyCounter(
    userId: Id<"users">,
    counterId: CounterRuleId,
    value: number,
    now: number,
  ) {
    await applyCounterRules(userId, counterId, value, now, async (...args) => {
      await unlock(...args);
    });
  }

  return { recordAcceptedGuess, applyCounter };
}
