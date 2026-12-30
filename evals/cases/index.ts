import type { Case } from "../case";
import { roomLinks, roomNotes, savedPuzzles } from "./convex-cases";
import { prUi, prUiHeading, reviewBot, reviewReplies } from "./pr-cases";
import {
  nextCredits,
  nextSignIn,
  updateBranch,
  updateBranchConflict,
} from "./repo-cases";

export const cases: Record<string, Case> = {
  "convex-saved-puzzles": savedPuzzles,
  "convex-room-links": roomLinks,
  "pr-ui": prUi,
  "review-replies": reviewReplies,
  "next-sign-in": nextSignIn,
  "update-branch": updateBranch,
  "convex-room-notes": roomNotes,
  "pr-ui-heading": prUiHeading,
  "review-bot": reviewBot,
  "next-credits": nextCredits,
  "update-branch-conflict": updateBranchConflict,
};
