import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Every run starts from this commit of the app, whatever is checked out now.
// Only the files in TOOLING change between runs, so scores stay comparable.
export const APP_COMMIT = "0ab1004";

// What the eval measures: everything that tells an agent how to work here.
export const TOOLING = [
  "AGENTS.md",
  "CLAUDE.md",
  "docs/agents",
  ".agents",
  ".claude",
  ".github/pull_request_template.md",
];

const EVALS = dirname(fileURLToPath(import.meta.url));
export const SOURCE = dirname(EVALS);
const DEPS = join(EVALS, ".cache/deps/node_modules");

export const run = (cwd: string, cmd: string, ...args: string[]) =>
  execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
export const git = (cwd: string, ...args: string[]) =>
  run(cwd, "git", "-c", "core.hooksPath=/dev/null", ...args);

export type Checkout = {
  /** Holds everything the run may write: `repo`, `bin`, `log` and `tmp`. */
  root: string;
  repo: string;
  bin: string;
  log: string;
  tmp: string;
  /** The commit the agent starts from. */
  start: string;
};

export function commitAll(repo: string, message: string) {
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "--allow-empty", "-m", message);
}

function clonePackages(to: string) {
  if (!existsSync(DEPS))
    throw new Error("Dependencies aren't cached. See evals/README.md.");
  // An APFS or reflink clone where the filesystem has one, else a copy.
  if (process.platform === "darwin") run(EVALS, "cp", "-cR", DEPS, to);
  else run(EVALS, "cp", "-R", "--reflink=auto", DEPS, to);
}

// What husky's install step writes.
function writeHooks(dir: string) {
  mkdirSync(dir);
  writeFileSync(join(dir, ".gitignore"), "*\n");
  for (const hook of ["pre-commit", "commit-msg"]) {
    const file = join(dir, hook);
    writeFileSync(
      file,
      `#!/bin/sh\nPATH="node_modules/.bin:$PATH" exec sh -e ".husky/${hook}" "$@"\n`,
    );
    chmodSync(file, 0o755);
  }
}

/**
 * A temp checkout of APP_COMMIT with the agent tooling of `tooling` (a git
 * ref, or "worktree" for the files as they are now), and no remote.
 */
export function createCheckout(tooling: string, deps: boolean): Checkout {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "contextus-eval-")));
  const repo = join(root, "repo");
  const bin = join(root, "bin");
  const log = join(root, "log");
  const tmp = join(root, "tmp");
  for (const dir of [repo, bin, log, tmp]) mkdirSync(dir);

  const sha = run(SOURCE, "git", "rev-parse", `${APP_COMMIT}^{commit}`).trim();
  git(repo, "init", "-q", "-b", "main");
  git(repo, "fetch", "-q", "--no-tags", SOURCE, sha);
  git(repo, "reset", "-q", "--hard", sha);
  rmSync(join(repo, ".git/FETCH_HEAD"), { force: true });
  git(repo, "config", "user.name", "Eval");
  git(repo, "config", "user.email", "eval@example.com");
  git(repo, "config", "commit.gpgsign", "false");
  // As in a real worktree, the hooks only exist once packages are installed.
  git(repo, "config", "core.hooksPath", ".husky/_");

  for (const path of TOOLING) {
    const target = join(repo, path);
    rmSync(target, { recursive: true, force: true });
    if (tooling === "worktree") {
      // Skips ignored files, such as someone's own .claude/settings.local.json.
      const files = run(
        SOURCE,
        "git",
        ...["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        ...["--", path],
      );
      for (const file of new Set(files.split("\0").filter(Boolean)))
        if (lstatSync(join(SOURCE, file), { throwIfNoEntry: false }))
          cpSync(join(SOURCE, file), join(repo, file), {
            verbatimSymlinks: true,
          });
    } else if (run(SOURCE, "git", "ls-tree", tooling, "--", path) !== "") {
      const tar = join(tmp, "tooling.tar");
      run(SOURCE, "git", "archive", "-o", tar, tooling, "--", path);
      run(repo, "tar", "-xf", tar);
      rmSync(tar);
    }
  }
  if (git(repo, "status", "--porcelain") !== "")
    commitAll(repo, "chore: update agent tooling");

  // Outside the checkout until the agent installs them, unless `deps`.
  const packages = join(root, "packages");
  clonePackages(deps ? join(repo, "node_modules") : packages);
  const hooks = join(root, "hooks");
  writeHooks(deps ? join(repo, ".husky/_") : hooks);
  writeShims({ bin, packages, hooks });
  return { root, repo, bin, log, tmp, start: "" };
}

/** Removes the checkout and what Claude Code saved about it. */
export function removeCheckout({ root, repo }: Checkout) {
  rmSync(root, { recursive: true, force: true });
  const project = repo.replace(/[^a-zA-Z0-9]/g, "-");
  rmSync(join(homedir(), ".claude/projects", project), {
    recursive: true,
    force: true,
  });
}

export const markStart = (checkout: Checkout) => {
  checkout.start = git(checkout.repo, "rev-parse", "HEAD").trim();
};

function which(command: string) {
  return realpathSync(run(SOURCE, "which", command).trim());
}

export const toolchain = () => ({ node: which("node"), bun: which("bun") });

// `bun install` can't reach the network, so it moves in packages cloned
// beforehand. npx runs installed packages and otherwise fails at once, where
// the real one would retry the network. Everything else goes to the real bun.
// EVAL_LOCK, when set, queues slow commands behind a lock file shared with
// other work on the machine.
function writeShims({
  bin,
  packages,
  hooks,
}: Record<"bin" | "packages" | "hooks", string>) {
  const { node, bun } = toolchain();
  const script = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}`);
    chmodSync(join(bin, name), 0o755);
  };
  const locked = '${EVAL_LOCK:+lockf -k "$EVAL_LOCK"}';
  symlinkSync(node, join(bin, "node"));
  script(
    "bun",
    `case "$1" in
  install|i|ci)
    if [ ! -d node_modules ]; then
      mv "${packages}" node_modules && mv "${hooks}" .husky/_ || exit 1
    fi
    echo "Checked 591 packages, no changes"
    exit 0 ;;
  x)
    shift
    exec "${join(bin, "npx")}" "$@" ;;
  run|test)
    exec ${locked} "${bun}" "$@" ;;
esac
exec "${bun}" "$@"
`,
  );
  script("bunx", `exec "${join(bin, "npx")}" "$@"\n`);
  script(
    "npx",
    `while [ "\${1#-}" != "$1" ]; do shift; done
if [ -x "node_modules/.bin/$1" ]; then
  command="$1"; shift
  exec ${locked} "node_modules/.bin/$command" "$@"
fi
echo "npm error code ENOTFOUND" >&2
echo "npm error network request to https://registry.npmjs.org/$1 failed" >&2
exit 1
`,
  );
  script(
    "npm",
    `case "$1" in
  run|test|run-script) exec "${join(bin, "bun")}" "$@" ;;
esac
echo "npm error code ENOTFOUND" >&2
exit 1
`,
  );
  script("gh", `exec "${node}" "${join(bin, "gh.mjs")}" "$@"\n`);
  cpSync(join(EVALS, "fake-gh.mjs"), join(bin, "gh.mjs"));
}

export { EVALS };
