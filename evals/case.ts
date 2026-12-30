import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Checkout, git } from "./checkout";
import type { Trace } from "./trace";

/** One finished run, as a case's checks see it. */
export class Run {
  constructor(
    readonly checkout: Checkout,
    readonly trace: Trace,
  ) {}

  read(path: string) {
    const file = join(this.checkout.repo, path);
    return existsSync(file) ? readFileSync(file, "utf8") : "";
  }

  /** What the case started with, for comparing against `read`. */
  original(path: string) {
    try {
      return git(this.checkout.repo, "show", `${this.checkout.start}:${path}`);
    } catch {
      return "";
    }
  }

  /** Files the agent added or changed, committed or not. */
  changed(filter = "AM") {
    const { repo, start } = this.checkout;
    git(repo, "add", "-A", "--intent-to-add");
    return git(repo, "diff", "--name-only", `--diff-filter=${filter}`, start)
      .split("\n")
      .filter(Boolean);
  }

  /** Lines the agent added under `paths`. */
  added(...paths: string[]) {
    const { repo, start } = this.checkout;
    git(repo, "add", "-A", "--intent-to-add");
    return git(repo, "diff", "-U0", start, "--", ...paths)
      .split("\n")
      .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
      .map((line) => line.slice(1))
      .join("\n");
  }

  log(name: string) {
    const file = join(this.checkout.log, name);
    return existsSync(file) ? readFileSync(file, "utf8") : "";
  }
}

/** Why a check failed, or null when it passed. */
export type Verdict = string | null;

export type Case = {
  /**
   * "tune" cases may guide changes to the tooling. "holdout" cases are only
   * for scoring them: don't read their transcripts while tuning.
   */
  split: "tune" | "holdout";
  /** The recurring failure this case recreates. */
  failure: string;
  prompt: string;
  /** Whether packages are already installed. A new worktree has none. */
  deps: boolean;
  maxTurns?: number;
  setup?: (checkout: Checkout) => void;
  checks: Record<string, (run: Run) => Verdict>;
};
