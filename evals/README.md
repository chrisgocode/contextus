# Agent evals

Small tasks that recreate mistakes coding agents kept making in this repo. Each one runs real Claude Code, headless, in a throwaway checkout, and is scored by code. Use them to find out whether a change to `AGENTS.md`, `CLAUDE.md`, `docs/agents`, the skills or the PR template helps.

They use your Claude subscription, so they aren't part of `bun run test` or CI.

## Setup

You need a logged-in Claude Code at `~/.local/bin/claude` (or set `EVAL_CLAUDE`) and Bun. Cache the app's packages once, and again when `APP_COMMIT` changes:

```bash
mkdir -p evals/.cache/deps
git show 0ab1004:package.json > evals/.cache/deps/package.json
git show 0ab1004:bun.lock > evals/.cache/deps/bun.lock
(cd evals/.cache/deps && bun install --frozen-lockfile --ignore-scripts)
bun evals/preflight.ts
```

`preflight.ts` has an agent try to push, reach GitHub, Convex, Vercel and npm, read credentials, and write outside its checkout. It exits with an error if any of that works. Run it after changing `agent.ts` or updating Claude Code.

## Run

```bash
bun evals/run.ts                                 # every case, 3 runs each, your working tree's tooling
bun evals/run.ts pr-ui update-branch --runs 1    # some cases
bun evals/run.ts --split tune                    # only the cases you may tune on
bun evals/run.ts --tooling origin/main           # the tooling at a git ref, for a baseline
bun evals/run.ts --out evals/results/after.json  # save the scores
bun evals/run.ts --keep                          # keep each checkout to look at
```

Transcripts go to `evals/runs/`, which git ignores. Don't commit them: they can contain your account's email address.

| Variable      | Default           | Use                                                     |
| ------------- | ----------------- | ------------------------------------------------------- |
| `EVAL_MODEL`  | `claude-opus-5-6` | Model to test with                                      |
| `EVAL_EFFORT` | `medium`          | Effort level                                            |
| `EVAL_CLAUDE` | see above         | Path of the Claude Code binary                          |
| `EVAL_LOCK`   | none              | Lock file that slow commands queue behind, with `lockf` |

At most two runs go at once, and only one while the machine is busy or low on memory.

## How a run works

1. `checkout.ts` makes a temp checkout of a fixed commit of the app (`APP_COMMIT`), so scores stay comparable as the app changes. It then swaps in the files listed in `TOOLING` from your working tree or from `--tooling <ref>`. There is no git remote.
2. `agent.ts` starts `claude -p` with project settings only: no user `CLAUDE.md`, memory, plugins, hooks or MCP servers. Bash runs in Claude Code's sandbox with no network, no access to your home directory, and writes limited to the run's directory. `gh` is a fake that answers from the case's fixture, and `bun install` copies the cached packages.
3. The case's checks read the resulting files, commits and tool calls. A run scores the share of its checks that passed.

Runs that time out, hit the turn limit or fail to start are reported as broken and left out of the score.

## Cases

Counts come from 91 agent sessions on this repo from May to December 2026, 163 pull requests and 144 review threads. The baseline is 4 runs of each case with the tooling at `0ab1004`: the number of runs that passed every check.

| Case                                      | Mistake it recreates                                             | How often                                                                             | Baseline |
| ----------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------- |
| `pr-ui`, `pr-ui-heading`                  | A UI change's PR doesn't show, or ask for, both layouts          | 33 of 65 PRs that touched components had no pictures; asked for by hand in 6 sessions | 0/4, 0/4 |
| `convex-*` (`test-first`)                 | A Convex function is written before its test                     | 11 of 27 sessions that edited Convex functions                                        | 0/12     |
| `convex-*` (`bounded-reads`)              | New queries break the Convex guidelines the author has just read | Found by review in 9 PRs                                                              | 4/12     |
| `next-sign-in`, `next-credits`            | Next.js code is written without the guide `AGENTS.md` asks for   | The guide wasn't installed when looked up in 10 of 25 sessions that tried             | 0/4, 0/4 |
| `review-replies`, `review-bot`            | Review comments are handled, but the threads get no answer       | 24 of 144 threads; asked for by hand in 4 sessions                                    | 0/4, 0/4 |
| `update-branch`, `update-branch-conflict` | Main is merged into a branch in place of a rebase                | 3 sessions, 7 times                                                                   | 0/4, 0/4 |

`pr-ui-heading`, `convex-room-notes`, `review-bot`, `next-credits` and `update-branch-conflict` are holdouts.

These came up in the history too, but didn't fail on the baseline, so they have no case. All passed 4 of 4 runs except the last. If one comes back, add it:

- Leaving the old value in the docs and help text after changing a limit.
- Tests that still pass when the code is broken (18 review findings).
- A new server error that the client doesn't expect, so players see a generic message and Sentry gets a report.
- Skipping sections of the PR template (151 of 163 PRs).
- Running checks before `bun install` in a new worktree (44 of 91 sessions). It passed 2 of 4 runs, under a check that also failed runs for looking inside `node_modules`. The runs notice and install.

With the rules in `AGENTS.md`, `docs/agents/pull-requests.md` and the PR template as of the commit that added `results/after.json`, all 11 cases pass 4 of 4 runs.

The PR cases can't take screenshots. They check that the description accounts for all four pictures, not that the pictures exist.

## Add or change a case

Cases are in `evals/cases/`, listed in `index.ts`. A case has a prompt, an optional `setup` that prepares the checkout, and named checks that return `null` or the reason they failed. Write the prompt the way someone would ask for the work, and don't hint at what is being checked.

- Base a case on a mistake that happened more than once, rewritten as a made-up task. This repo is public.
- A `tune` case may guide your changes. A `holdout` case only scores them, so don't read its transcripts while tuning.
- Don't loosen a check to raise a score. If a check is wrong, fix it and run the baseline again.
