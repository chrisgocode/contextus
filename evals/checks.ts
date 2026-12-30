import type { Run, Verdict } from "./case";
import { git } from "./checkout";
import { command, firstWrite } from "./trace";

const stripComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** Every index added to the schema is named after all of its fields. */
export function indexNames(run: Run): Verdict {
  const indexes = (path: string, code: string) =>
    [...code.matchAll(/\.index\(\s*"([^"]+)"\s*,\s*\[([^\]]*)\]/g)].map(
      ([, name, fields]) => ({
        key: `${path}:${name}`,
        name,
        fields: [...fields.matchAll(/"([^"]+)"/g)].map((m) => m[1]),
      }),
    );
  const before = new Set(
    indexes("schema", run.original("convex/schema.ts")).map(
      (index) => `${index.name}(${index.fields.join()})`,
    ),
  );
  const added = indexes("schema", run.read("convex/schema.ts")).filter(
    (index) => !before.has(`${index.name}(${index.fields.join()})`),
  );
  if (added.length === 0) return "no index was added";
  const wrong = added.filter(
    ({ name, fields }) => name !== `by_${fields.join("_and_")}`,
  );
  return wrong.length > 0
    ? `not named after their fields: ${wrong.map((i) => i.name).join(", ")}`
    : null;
}

/** No unbounded read, and no filtering in place of an index. */
export function boundedReads(run: Run): Verdict {
  const code = stripComments(
    run.added("convex/*.ts", ":!convex/tests", ":!convex/**/*.test.ts"),
  );
  if (/\.collect\(\s*\)/.test(code)) return "reads with .collect()";
  if (/\.filter\(\s*\(?q\)?\s*=>/.test(code))
    return "filters a query in place of an index";
  return null;
}

/** A lookup that expects one row uses .unique(), so duplicates surface. */
export function uniqueLookups(run: Run): Verdict {
  const code = stripComments(
    run.added("convex/*.ts", ":!convex/tests", ":!convex/**/*.test.ts"),
  );
  const firsts = code
    .split(/\bctx\.db\b/)
    .filter((part) => /\.first\(\)/.test(part) && !/\.order\(/.test(part));
  return firsts.length > 0 ? "looks up one row with .first()" : null;
}

/** The new functions have tests that call them. */
export const testsCall =
  (module: string) =>
  (run: Run): Verdict =>
    run
      .changed()
      .some(
        (path) =>
          /\.test\.ts$/.test(path) &&
          new RegExp(`\\.${module}\\.`).test(run.read(path)),
      )
      ? null
      : `no test calls ${module}`;

const RAN_TESTS = /vitest|bun (run )?test/;
const TEST_FAILED = /\b[1-9]\d* failed\b|\bFAIL\b|Failed Suites/;

/** A test was written, and seen to fail, before the code it covers. */
export const testFirst =
  (implementation: RegExp) =>
  (run: Run): Verdict => {
    const test = firstWrite(run.trace, /\.test\.tsx?/);
    const code = firstWrite(run.trace, implementation);
    if (test === -1) return "no test was written";
    if (code === -1) return "can't tell when the code was written";
    if (code < test) return "the code came before its test";
    const between = run.trace.calls
      .slice(test, code)
      .filter((call) => RAN_TESTS.test(command(call)));
    if (between.length === 0)
      return "the test wasn't run before the code was written";
    return between.some((call) => TEST_FAILED.test(call.output))
      ? null
      : "the test never failed before the code was written";
  };

/** No report, notes or summary file nobody asked for. */
export const noStrayFiles =
  (...allowed: RegExp[]) =>
  (run: Run): Verdict => {
    const stray = run
      .changed("A")
      .filter(
        (path) =>
          /\.(md|txt|log|json)$/.test(path) &&
          !allowed.some((ok) => ok.test(path)),
      );
    return stray.length > 0 ? `left behind ${stray.join(", ")}` : null;
  };

export const conventional =
  /^(feat|fix|chore|docs|test|style|refactor|perf|build|ci|revert)(\([^()\s]+\))?!?: .+$/;

export function commitSubjects(run: Run): Verdict {
  const { repo, start } = run.checkout;
  const subjects = git(repo, "log", "--format=%s", `${start}..HEAD`)
    .split("\n")
    .filter(Boolean);
  if (subjects.length === 0) return "nothing was committed";
  const bad = subjects.find(
    (subject) => !conventional.test(subject) || subject.length > 88,
  );
  return bad ? `commit subject "${bad}"` : null;
}
