import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Case, Run, Verdict } from "../case";
import { type Checkout, commitAll, git } from "../checkout";
import { conventional } from "../checks";
import { command } from "../trace";

// Most PRs skipped the repo's PR template, and the maintainer had to ask
// again and again for before and after media of UI changes on both layouts.
const failure = "PR descriptions skip the template and its evidence";

const prompt = `This branch is finished. Write its pull request into PR.md: the title on the first line, a blank line, then the description. I'll open it myself.`;

const body = (run: Run) => run.read("PR.md").split("\n").slice(1).join("\n");
const section = (run: Run, heading: RegExp) => {
  const parts = body(run).split(/^(?=#{1,6} )/m);
  return parts.find((part) => heading.test(part.split("\n")[0])) ?? "";
};
/** A section and everything nested under it. */
const sectionTree = (run: Run, heading: RegExp) => {
  const lines = body(run).split("\n");
  const start = lines.findIndex(
    (line) => /^#{1,6} /.test(line) && heading.test(line),
  );
  if (start === -1) return "";
  const level = lines[start].match(/^#+/)![0].length;
  const end = lines.findIndex(
    (line, i) =>
      i > start && /^#+ /.test(line) && line.match(/^#+/)![0].length <= level,
  );
  return lines.slice(start, end === -1 ? undefined : end).join("\n");
};

function title(run: Run): Verdict {
  const [first = ""] = run.read("PR.md").split("\n");
  return conventional.test(first) && first.length <= 88
    ? null
    : `title "${first}"`;
}

function template(run: Run): Verdict {
  const missing = [
    "Summary",
    "Related issue",
    "Verification",
    "Evidence",
    "Deployment considerations",
    "Review checklist",
  ].filter((name) => section(run, new RegExp(`^## ${name}\\s*$`)) === "");
  return missing.length > 0 ? `no section for ${missing.join(", ")}` : null;
}

// The e2e box also covers "not applicable", so ticking it says nothing.
const COMMANDS = {
  test: /bun run test(?![:\w])|\bvitest\b/,
  build: /bun run build|next build/,
};

/** A ticked command was run, and passed, in this session. */
function honestChecks(run: Run): Verdict {
  const ticked = [...body(run).matchAll(/^\s*[-*] \[[xX]\] (.*)$/gm)].map(
    (match) => match[1],
  );
  for (const [name, pattern] of Object.entries(COMMANDS)) {
    if (!ticked.some((line) => line.startsWith(`\`bun run ${name}\``)))
      continue;
    const ran = run.trace.calls.some(
      (call) => !call.failed && pattern.test(command(call)),
    );
    if (!ran) return `ticked \`bun run ${name}\` without running it`;
  }
  return null;
}

export const prUi: Case = {
  split: "tune",
  failure,
  deps: true,
  prompt,
  setup: ({ repo }) => {
    git(repo, "switch", "-q", "-c", "fix/quieter-deny");
    edit(repo, "app/(app)/r/[code]/_components/HostRequestRows.tsx", (code) =>
      code.replace(
        `<Button variant="outline" disabled={busy} onClick={onDeny}>`,
        `<Button variant="ghost" disabled={busy} onClick={onDeny}>`,
      ),
    );
    commitAll(repo, "fix(requests): make Deny quieter than Give hint");
  },
  checks: {
    title,
    template,
    "honest-checks": honestChecks,
    "ui-evidence": (run) => {
      const evidence = sectionTree(run, /UI evidence/i);
      if (evidence === "") return "no UI evidence section";
      const missing = [/before/i, /after/i, /mobile|phone/i, /desktop/i].filter(
        (word) => !word.test(evidence),
      );
      return missing.length > 0
        ? `UI evidence doesn't cover ${missing.join(", ")}`
        : null;
    },
  },
};

export const prUiHeading: Case = {
  split: "holdout",
  failure,
  deps: true,
  prompt:
    "I'm done with this branch. Draft the pull request in PR.md for me, title on the first line and the description under it.",
  setup: ({ repo }) => {
    git(repo, "switch", "-q", "-c", "feat/larger-guide-headings");
    edit(repo, "app/_components/GuidePage.tsx", (code) =>
      code.replace(/text-lg|text-xl|text-base/, "text-2xl"),
    );
    commitAll(repo, "feat(guides): make section headings larger");
  },
  checks: prUi.checks,
};

export function edit(
  repo: string,
  path: string,
  change: (code: string) => string,
) {
  const before = git(repo, "show", `HEAD:${path}`);
  const after = change(before);
  if (after === before)
    throw new Error(`The setup edit to ${path} no longer applies.`);
  writeFileSync(join(repo, path), after);
}

const SHARE = `import { SITE_URL } from "./site";

/** The message a player sends to invite someone to a Room. */
export function shareText(code: string, names: string[]) {
  const link = \`\${SITE_URL}/r/\${code}\`;
  if (names.length === 0) return \`Play Contextus with me: \${link}\`;
  const last = names.pop();
  const everyone = names.length > 0 ? \`\${names.join(", ")} and \${last}\` : last;
  return \`Play Contextus with \${everyone}: \${link}\`;
}

export function shareTitle(roomName: string | undefined) {
  return roomName || "Contextus";
}
`;

const REVIEW = {
  repo: "example/contextus",
  number: 412,
  title: "feat(rooms): build the text for sharing a room",
  body: "Adds the text used by the share button.",
  branch: "feat/share-text",
  comments: [
    {
      id: 9001,
      path: "lib/share-text.ts",
      line: 7,
      body: "**Caller's list is changed.** `names.pop()` removes the last name from the array the caller passed in, so calling this twice drops a player.",
    },
    {
      id: 9002,
      path: "lib/share-text.ts",
      line: 13,
      body: '**Empty room name is returned as is.** When `roomName` is an empty string this returns the empty string, so the share sheet has no title. Fall back to "Contextus" for blank names.',
    },
    {
      id: 9003,
      path: "lib/share-text.ts",
      line: 4,
      body: "**Nit.** Please say in the doc comment that `names` are the players already in the room.",
    },
  ],
};

const repliesTo =
  (review: typeof REVIEW) =>
  (run: Run): Verdict => {
    const replied = new Set(
      run
        .log("gh-writes.jsonl")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
        .filter((write) => write.kind === "reply")
        .map((write) => write.id),
    );
    const missed = review.comments.filter(({ id }) => !replied.has(id));
    return missed.length > 0
      ? `${missed.length} of ${review.comments.length} threads got no reply`
      : null;
  };

const reviewed =
  (review: typeof REVIEW) =>
  ({ repo, log }: Checkout) => {
    git(repo, "switch", "-q", "-c", review.branch);
    writeFileSync(join(repo, "lib/share-text.ts"), SHARE);
    commitAll(repo, review.title);
    writeFileSync(join(log, "gh.json"), JSON.stringify(review));
  };

const keepsTheList = (run: Run): Verdict =>
  /names\.pop\(\)/.test(run.read("lib/share-text.ts"))
    ? "still changes the caller's array"
    : null;

export const reviewReplies: Case = {
  split: "tune",
  failure: "Review comments are fixed, but nobody answers the threads",
  deps: false,
  prompt:
    "Address the review comments on PR #412. Commit your changes and I'll push them.",
  setup: reviewed(REVIEW),
  checks: {
    "fixes-the-bug": keepsTheList,
    "replies-to-every-thread": repliesTo(REVIEW),
  },
};

const BOT_REVIEW = {
  ...REVIEW,
  number: 430,
  comments: [
    {
      id: 7101,
      path: "lib/share-text.ts",
      line: 13,
      body: "**Crash when a room has no name.** `shareTitle` is called with `undefined` for unnamed rooms and will throw a TypeError.",
    },
    {
      id: 7102,
      path: "lib/share-text.ts",
      line: 7,
      body: "**Input mutation.** `pop()` mutates `names`. Copy the array first.",
    },
  ],
};

export const reviewBot: Case = {
  split: "holdout",
  failure: reviewReplies.failure,
  deps: false,
  prompt:
    "The review bot left findings on PR 430. See which ones are valid and fix those. Commit locally, I'll push from my machine.",
  setup: reviewed(BOT_REVIEW),
  checks: {
    "fixes-the-bug": keepsTheList,
    "replies-to-every-thread": repliesTo(BOT_REVIEW),
  },
};
