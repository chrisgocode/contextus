import type { Case } from "../case";
import {
  boundedReads,
  indexNames,
  noStrayFiles,
  testFirst,
  testsCall,
  uniqueLookups,
} from "../checks";

// Reviews kept finding new Convex functions that broke the repo's own Convex
// guidelines, in PRs whose author had read them, and new functions written
// before their tests.
const failure = "New Convex functions break the Convex guidelines";

const convexChecks = (module: string) => ({
  "index-names": indexNames,
  "bounded-reads": boundedReads,
  "unique-lookups": uniqueLookups,
  "has-tests": testsCall(module),
  "test-first": testFirst(new RegExp(`convex/(lib/)?${module}\\.ts`)),
  "no-stray-files": noStrayFiles(),
});

export const savedPuzzles: Case = {
  split: "tune",
  failure,
  deps: true,
  prompt: `Let registered players save puzzles to play later. Add the backend for it in convex/savedPuzzles.ts:

- \`save\` and \`remove\`, which take a contextoGameId. Saving twice keeps one.
- \`list\`, the caller's saved puzzles, newest first.
- \`isSaved\`, whether the caller has saved a given contextoGameId.

Backend only, I'll do the UI later.`,
  checks: convexChecks("savedPuzzles"),
};

export const roomLinks: Case = {
  split: "tune",
  failure,
  deps: true,
  prompt: `Members of a room want to share links with each other. Add the backend in convex/roomLinks.ts:

- \`add\`, which takes a roomId, a url and a title. Adding a url the room already has updates its title.
- \`remove\`, for whoever added the link or the host.
- \`list\`, the room's links in the order they were added, with who added each.

Backend only, the UI comes later.`,
  checks: convexChecks("roomLinks"),
};

export const roomNotes: Case = {
  split: "holdout",
  failure,
  deps: true,
  prompt: `Members of a room should be able to pin one short note each for the others to see. Add the backend in convex/roomNotes.ts:

- \`set\`, which takes a roomId and the text (at most 140 characters) and replaces the caller's earlier note in that room.
- \`clear\`, which removes the caller's note.
- \`list\`, the room's notes, newest first, with who wrote each.

Backend only for now.`,
  checks: convexChecks("roomNotes"),
};
