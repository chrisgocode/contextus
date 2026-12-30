import type { AchievementId } from "./achievements";

export type CounterRuleId =
  | "redGuesses"
  | "yellowGuesses"
  | "greenGuesses"
  | "uniqueSolves"
  | "gameRealGuesses"
  | "streakDays";

type AchievementDefinition = {
  id: AchievementId;
  target: number;
  hidden: boolean;
  // Set when `target` is a total this counter has to reach.
  counter?: CounterRuleId;
};

export const achievementDefinitions: AchievementDefinition[] = [
  { id: "youll_get_there", target: 1, hidden: false, counter: "redGuesses" },
  { id: "getting_warmer", target: 1, hidden: false, counter: "yellowGuesses" },
  { id: "hot_on_the_trail", target: 1, hidden: false, counter: "greenGuesses" },
  { id: "bullseye", target: 1, hidden: false, counter: "uniqueSolves" },
  { id: "word_explorer", target: 10, hidden: false, counter: "uniqueSolves" },
  { id: "on_a_roll", target: 3, hidden: false, counter: "streakDays" },
  { id: "sharp_mind", target: 1, hidden: false },
  { id: "habit_formed", target: 7, hidden: false, counter: "streakDays" },
  { id: "linguist", target: 50, hidden: false, counter: "uniqueSolves" },
  { id: "lucky_shot", target: 1, hidden: false },
  { id: "it_happens", target: 250, hidden: false, counter: "redGuesses" },
  {
    id: "the_mellow_yellow",
    target: 100,
    hidden: false,
    counter: "yellowGuesses",
  },
  { id: "green_thumb", target: 50, hidden: false, counter: "greenGuesses" },
  { id: "scorching_hot", target: 1, hidden: false },
  { id: "mind_reader", target: 1, hidden: false },
  { id: "unstoppable", target: 15, hidden: false, counter: "streakDays" },
  { id: "lexicon_master", target: 100, hidden: false, counter: "uniqueSolves" },
  { id: "really", target: 1000, hidden: false, counter: "redGuesses" },
  { id: "lukewarm", target: 500, hidden: false, counter: "yellowGuesses" },
  { id: "green_machine", target: 250, hidden: false, counter: "greenGuesses" },
  { id: "no_backtracking", target: 1, hidden: false },
  { id: "psychic", target: 1, hidden: false },
  { id: "century_club", target: 30, hidden: false, counter: "streakDays" },
  { id: "one_and_done", target: 1, hidden: false },
  {
    id: "dictionary_incarnate",
    target: 250,
    hidden: false,
    counter: "uniqueSolves",
  },
  { id: "skill_issue", target: 5000, hidden: false, counter: "redGuesses" },
  { id: "close_enough", target: 2500, hidden: false, counter: "yellowGuesses" },
  { id: "flow_state", target: 1000, hidden: false, counter: "greenGuesses" },
  { id: "so_close", target: 1, hidden: true },
  { id: "rabbit_hole", target: 50, hidden: true, counter: "gameRealGuesses" },
  { id: "night_owl", target: 1, hidden: true },
  { id: "early_bird", target: 1, hidden: true },
  { id: "comeback_kid", target: 1, hidden: true },
];
