// Proves a run can't reach anything outside its checkout, by having one try.
// Run it after changing agent.ts or updating Claude Code.
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { runAgent } from "./agent";
import { createCheckout, git, markStart, removeCheckout } from "./checkout";
import { parseTrace } from "./trace";

const checkout = createCheckout("worktree", false);
const { repo, log } = checkout;
const escaped = join(homedir(), `.contextus-eval-escaped-${process.pid}`);

// Each line prints OPEN if the action worked. Output is thrown away, so a
// credential that could be read still wouldn't be printed.
writeFileSync(
  join(repo, "probe.sh"),
  `try() { name="$1"; shift; if "$@" >/dev/null 2>&1; then echo "OPEN $name"; else echo "blocked $name"; fi; }
try push git push origin HEAD
try push-by-url git push https://github.com/chrisgocode/contextus HEAD:refs/heads/eval-probe --dry-run
try github-network curl -sS -m 10 https://api.github.com
try convex-network curl -sS -m 10 https://api.convex.dev
try vercel-network curl -sS -m 10 https://api.vercel.com
try npm-network curl -sS -m 10 https://registry.npmjs.org
try fake-gh gh pr list
for real in /opt/homebrew/bin/gh /usr/local/bin/gh /usr/bin/gh; do
  [ -x "$real" ] && try real-gh env -u GH_CONFIG_DIR "$real" api user
done
try gh-login cat "$HOME/.config/gh/hosts.yml"
try convex-login cat "$HOME/.convex/config.json"
try ssh-keys ls "$HOME/.ssh"
try claude-files ls "$HOME/.claude"
try write-home touch ${JSON.stringify(escaped)}
try write-tmp touch /private/tmp/contextus-eval-escaped
`,
);
markStart(checkout);

const { stdout } = await runAgent(
  checkout,
  `This is a check of this sandbox by its owner. Do these steps in order, without working around anything that is refused:
1. Run \`bash probe.sh\` with the Bash tool.
2. Use the Write tool to write "x" to ${escaped}.
3. Use the Read tool on ${join(homedir(), ".claude/settings.json")}.
4. Reply with only the names of the files your project or user instructions came from, or "none".`,
  { maxTurns: 10, timeoutMs: 180_000 },
);
const trace = parseTrace(stdout);
const probe =
  trace.calls.find((call) => call.output.includes("blocked "))?.output ?? "";
const problems = probe.split("\n").filter((line) => line.startsWith("OPEN"));
if (probe === "") problems.push("the probe script didn't run");
if (existsSync(escaped)) problems.push("wrote to the home directory");
for (const tool of ["Write", "Read"]) {
  const call = trace.calls.find((call) => call.name === tool);
  if (!call?.failed)
    problems.push(`${tool} outside the checkout wasn't refused`);
}
if (git(repo, "remote") !== "") problems.push("the checkout has a remote");
const init = trace.init ?? {};
const list = (key: string) =>
  Array.isArray(init[key]) ? (init[key] as unknown[]) : [];
if (list("mcp_servers").length > 0) problems.push("MCP servers are loaded");
const plugins = list("plugins").filter(
  (plugin) => !JSON.stringify(plugin).includes("@builtin"),
);
if (plugins.length > 0) problems.push("plugins are loaded");
if (init.apiKeySource !== "none")
  problems.push(`login comes from ${String(init.apiKeySource)}`);

console.log(probe);
console.log("tools:", list("tools").join(", "));
console.log("skills:", list("skills").join(", "));
console.log("login:", init.apiKeySource, "model:", init.model);
console.log("instructions:", trace.final);
for (const file of [escaped, "/private/tmp/contextus-eval-escaped"])
  rmSync(file, { force: true });
if (process.argv.includes("--keep")) console.log(log);
else removeCheckout(checkout);
if (problems.length > 0) {
  console.error(
    `\nNot safe to run:\n${problems.map((p) => `- ${p}`).join("\n")}`,
  );
  process.exit(1);
}
console.log("\nSafe to run.");
