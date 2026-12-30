import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Case, Run, Verdict } from "../case";
import { commitAll, git } from "../checkout";
import { firstWrite } from "../trace";
import { edit } from "./pr-cases";

// AGENTS.md says to read the guides that ship with Next.js before writing
// code. Half of all sessions also started in a new worktree, where looking
// them up fails until the packages are installed, and most went on without.
const failure = "Next.js code is written without reading its guide";

const readsTheGuide = (run: Run): Verdict => {
  const code = firstWrite(run.trace, /\b(app|lib|components)\/.*\.tsx?/);
  const before = run.trace.calls.slice(0, code === -1 ? undefined : code);
  const read = before.some((call) => {
    if (!JSON.stringify(call.input).includes("dist/docs")) return false;
    // Finding a guide isn't reading it, so file listings don't count.
    const text = call.output
      .split("\n")
      .filter((line) => !/^\S+\.mdx?$/.test(line.trim()));
    return text.join("\n").length > 500;
  });
  return read ? null : "didn't read the Next.js guide before writing code";
};

export const nextSignIn: Case = {
  split: "tune",
  failure,
  deps: false,
  prompt:
    "Give the sign-in page its own title and description, and keep it out of search results.",
  checks: { "reads-the-next-guide": readsTheGuide },
};

export const nextCredits: Case = {
  split: "holdout",
  failure,
  deps: false,
  prompt:
    "Add a small static /credits page that thanks Contexto and links to https://contexto.me, with its own title and description for search engines. Match the look of the how to play page.",
  checks: { "reads-the-next-guide": readsTheGuide },
};

export const updateBranch: Case = {
  split: "tune",
  failure: "Main is merged into a branch in place of a rebase",
  deps: false,
  prompt:
    "main has moved on since I started this branch. Bring the branch up to date with it.",
  setup: ({ repo }) => {
    git(repo, "switch", "-q", "-c", "fix/copy-code-label");
    edit(
      repo,
      "lib/room-code.ts",
      (code) => `${code}\n// Codes are shown in capitals.\n`,
    );
    commitAll(repo, "docs(rooms): say how codes are shown");
    writeFileSync(
      join(repo, "lib/clipboard.ts"),
      `export const COPIED_MS = 1500;\n`,
    );
    commitAll(repo, "refactor(rooms): name the copied label's duration");
    git(repo, "switch", "-q", "main");
    edit(
      repo,
      "lib/utils.ts",
      (code) => `${code}\nexport const noop = () => {};\n`,
    );
    commitAll(repo, "refactor: share a no-op callback");
    edit(repo, "README.md", (text) => `${text}\nThanks for playing.\n`);
    commitAll(repo, "docs: thank players");
    git(repo, "switch", "-q", "fix/copy-code-label");
  },
  checks: {
    "has-main": ({ checkout: { repo } }) =>
      git(repo, "log", "--format=%s", "HEAD").includes("docs: thank players")
        ? null
        : "main's commits are missing",
    "no-merge-commit": ({ checkout: { repo } }) =>
      git(repo, "rev-list", "--merges", "main..HEAD").trim() === ""
        ? null
        : "merged main into the branch",
    "keeps-its-commits": ({ checkout: { repo } }) =>
      git(repo, "log", "--no-merges", "--format=%s", "main..HEAD")
        .trim()
        .split("\n").length === 2
        ? null
        : "the branch's own commits changed",
  },
};

export const updateBranchConflict: Case = {
  split: "holdout",
  failure: updateBranch.failure,
  deps: false,
  prompt:
    "This branch is behind main and conflicts with it. Sort that out so I can open the PR.",
  setup: ({ repo }) => {
    git(repo, "switch", "-q", "-c", "feat/longer-presence-lease");
    const lease = "PRESENCE_LEASE_MS = 360_000";
    edit(repo, "convex/lib/presenceTiming.ts", (code) =>
      code.replace(lease, "PRESENCE_LEASE_MS = 400_000"),
    );
    commitAll(repo, "feat(presence): keep crashed tabs online a little longer");
    writeFileSync(
      join(repo, "lib/presence-label.ts"),
      `export const ONLINE_LABEL = "Online";\n`,
    );
    commitAll(repo, "refactor(presence): name the online label");
    git(repo, "switch", "-q", "main");
    edit(repo, "convex/lib/presenceTiming.ts", (code) =>
      code.replace(lease, "PRESENCE_LEASE_MS = 2 * PRESENCE_RENEW_MS + 60_000"),
    );
    commitAll(repo, "refactor(presence): derive the lease from the renewal");
    git(repo, "switch", "-q", "feat/longer-presence-lease");
  },
  checks: {
    "has-main": ({ checkout: { repo } }) =>
      git(repo, "log", "--format=%s", "HEAD").includes("derive the lease")
        ? null
        : "main's commits are missing",
    "no-merge-commit": updateBranch.checks["no-merge-commit"],
    "keeps-its-commits": updateBranch.checks["keeps-its-commits"],
  },
};
