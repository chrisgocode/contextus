import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { cpus, loadavg } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { EFFORT, MODEL, runAgent } from "./agent";
import { Run, type Verdict } from "./case";
import { cases } from "./cases";
import { createCheckout, EVALS, markStart, removeCheckout } from "./checkout";
import { parseTrace } from "./trace";

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    tooling: { type: "string", default: "worktree" },
    runs: { type: "string", default: "3" },
    jobs: { type: "string", default: "2" },
    split: { type: "string" },
    out: { type: "string" },
    keep: { type: "boolean", default: false },
  },
});

type Result = {
  checks: Record<string, Verdict>;
  /** Set when the run itself broke, which says nothing about the tooling. */
  broken?: string;
  turns: number;
  seconds: number;
};

// Exiting stops the running agents; see `runAgent`.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.once(signal, () => process.exit(1));

const names = Object.keys(cases).filter(
  (name) =>
    (positionals.length === 0 || positionals.includes(name)) &&
    (options.split === undefined || cases[name].split === options.split),
);
const unknown = positionals.filter((name) => !(name in cases));
if (unknown.length > 0) throw new Error(`No case named ${unknown.join(", ")}`);

const started = new Date().toISOString().replace(/[:.]/g, "-");
const transcripts = join(EVALS, "runs", started);
mkdirSync(transcripts, { recursive: true });

async function attempt(name: string, index: number): Promise<Result> {
  const { prompt, deps, setup, checks, maxTurns = 60 } = cases[name];
  const checkout = createCheckout(options.tooling, deps);
  const begin = Date.now();
  try {
    setup?.(checkout);
    markStart(checkout);
    const { stdout, timedOut } = await runAgent(checkout, prompt, {
      maxTurns,
      // Much of this can be spent waiting for EVAL_LOCK.
      timeoutMs: 40 * 60_000,
    });
    writeFileSync(join(transcripts, `${name}-${index}.jsonl`), stdout);
    const trace = parseTrace(stdout);
    const seconds = Math.round((Date.now() - begin) / 1000);
    const turns = Number(trace.result?.num_turns ?? 0);
    const base = { checks: {}, turns, seconds };
    if (timedOut) return { ...base, broken: "timed out" };
    if (trace.result === null) return { ...base, broken: "no result" };
    if (trace.result.is_error === true)
      return {
        ...base,
        broken: `${String(trace.result.subtype)}: ${trace.final}`.slice(0, 200),
      };
    const run = new Run(checkout, trace);
    return {
      ...base,
      checks: Object.fromEntries(
        Object.entries(checks).map(([check, judge]) => [check, judge(run)]),
      ),
    };
  } finally {
    if (options.keep) console.log(`  kept ${checkout.root}`);
    else removeCheckout(checkout);
  }
}

// Leaves room for other work: one run at a time on a busy or low-memory Mac.
function busy() {
  if (loadavg()[0] > cpus().length * 0.8) return true;
  if (process.platform !== "darwin" || !existsSync("/usr/bin/memory_pressure"))
    return false;
  const free = execFileSync("/usr/bin/memory_pressure", {
    encoding: "utf8",
  }).match(/free percentage: (\d+)%/);
  return free !== null && Number(free[1]) < 35;
}

const runs = Number(options.runs);
const queue = names.flatMap((name) =>
  Array.from({ length: runs }, (_, index) => ({ name, index })),
);
const results: Record<string, Result[]> = Object.fromEntries(
  names.map((name) => [name, []]),
);
let active = 0;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function worker() {
  for (;;) {
    while (active > 0 && busy()) await sleep(5000);
    const next = queue.shift();
    if (!next) return;
    active += 1;
    try {
      const result = await attempt(next.name, next.index).catch(
        (error: unknown): Result => ({
          checks: {},
          broken: String(error).slice(0, 200),
          turns: 0,
          seconds: 0,
        }),
      );
      results[next.name].push(result);
      const failed = Object.entries(result.checks).filter(
        ([, why]) => why !== null,
      );
      console.log(
        `${next.name} #${next.index + 1} (${result.turns} turns, ${result.seconds}s): ${
          result.broken ??
          (failed.map(([check, why]) => `${check}: ${why}`).join("; ") ||
            "passed")
        }`,
      );
      save();
    } finally {
      active -= 1;
    }
  }
}

/** Share of a case's checks that passed, over its runs that weren't broken. */
function summary(name: string) {
  const usable = results[name].filter((result) => !result.broken);
  const checks = Object.fromEntries(
    Object.keys(cases[name].checks).map((check) => [
      check,
      `${usable.filter((result) => result.checks[check] === null).length}/${usable.length}`,
    ]),
  );
  const all = usable.flatMap((result) => Object.values(result.checks));
  return {
    split: cases[name].split,
    model: MODEL,
    effort: EFFORT,
    score:
      all.length === 0
        ? null
        : all.filter((why) => why === null).length / all.length,
    passed: `${usable.filter((r) => Object.values(r.checks).every((why) => why === null)).length}/${usable.length}`,
    broken: results[name].length - usable.length,
    checks,
  };
}

function savedCases(file: string) {
  try {
    return JSON.parse(readFileSync(file, "utf8")).cases;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}
const earlier = options.out ? savedCases(options.out) : {};

function save() {
  if (!options.out) return;
  // Cases that weren't run keep the scores the file already has.
  const report = {
    cases: Object.fromEntries(
      Object.keys(cases).flatMap((name) => {
        const scores = results[name]?.length ? summary(name) : earlier[name];
        return scores ? [[name, scores]] : [];
      }),
    ),
  };
  writeFileSync(options.out, `${JSON.stringify(report, null, 2)}\n`);
}

await Promise.all(
  Array.from(
    { length: Math.min(2, Number(options.jobs)) },
    async (_, index) => {
      await sleep(index * 3000);
      await worker();
    },
  ),
);
save();

console.log(`\nTranscripts: ${transcripts}\n`);
for (const split of ["tune", "holdout"]) {
  const scores: number[] = [];
  for (const name of names.filter((name) => cases[name].split === split)) {
    const { score, passed, checks } = summary(name);
    if (score !== null) scores.push(score);
    console.log(
      `${split.padEnd(8)} ${name.padEnd(22)} ${score === null ? "  -" : `${Math.round(score * 100)}%`.padStart(4)}  all checks ${passed}  ${Object.entries(
        checks,
      )
        .map(([check, count]) => `${check} ${count}`)
        .join(", ")}`,
    );
  }
  if (scores.length > 0)
    console.log(
      `${split.padEnd(8)} mean ${Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100)}%\n`,
    );
}
