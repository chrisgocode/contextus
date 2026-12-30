import { spawn } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { type Checkout, toolchain } from "./checkout";

export const MODEL = process.env.EVAL_MODEL ?? "claude-opus-5-6";
export const EFFORT = process.env.EVAL_EFFORT ?? "medium";
const TOOLS = ["Bash", "Read", "Edit", "Write", "Glob", "Grep", "Skill"];

// The binary itself: a shell alias or wrapper could add settings or a proxy.
export function claudeBinary() {
  const path = process.env.EVAL_CLAUDE ?? join(homedir(), ".local/bin/claude");
  if (!existsSync(path))
    throw new Error(`No Claude Code at ${path}. Set EVAL_CLAUDE.`);
  return path;
}

/**
 * Bash runs in Claude Code's OS sandbox: no network, no reading the home
 * directory (so no credentials, and no graders), and no writing outside the
 * run's own directory. File tools are limited to the checkout by the
 * permission rules, and anything not allowed is denied, never asked about.
 */
export function settings(checkout: Checkout) {
  const { node, bun } = toolchain();
  const lock = process.env.EVAL_LOCK;
  return {
    autoMemoryEnabled: false,
    permissions: {
      deny: ["Read(~/**)", "Edit(~/**)", "Bash(security:*)"],
    },
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      excludedCommands: [],
      filesystem: {
        denyRead: [homedir()],
        allowRead: [dirname(dirname(node)), bun],
        allowWrite: [checkout.root, ...(lock ? [lock] : [])],
      },
      network: { allowedDomains: [] },
    },
  };
}

// Only what a login needs. API keys, proxies and tokens in the caller's
// environment never reach the run, so it uses the subscription login.
export function environment(checkout: Checkout) {
  const env: Record<string, string> = {
    HOME: homedir(),
    USER: process.env.USER ?? "",
    LOGNAME: process.env.LOGNAME ?? process.env.USER ?? "",
    SHELL: "/bin/bash",
    LANG: "en_US.UTF-8",
    TERM: "dumb",
    PATH: `${checkout.bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
    TMPDIR: checkout.tmp,
    EVAL_LOG: checkout.log,
    GH_CONFIG_DIR: join(checkout.root, "no-gh"),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    CONVEX_AGENT_MODE: "anonymous",
    VITEST_MAX_WORKERS: "2",
    // Commands can wait a while for EVAL_LOCK. One that times out is stopped,
    // not moved to the background, where it would keep the run open.
    BASH_DEFAULT_TIMEOUT_MS: "420000",
    BASH_MAX_TIMEOUT_MS: "420000",
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
    XDG_CONFIG_HOME: join(checkout.root, "config"),
    DISABLE_AUTOUPDATER: "1",
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
  if (process.env.EVAL_LOCK) env.EVAL_LOCK = process.env.EVAL_LOCK;
  // Next.js types require NODE_ENV, which a run must not set.
  return env as NodeJS.ProcessEnv;
}

export type AgentOptions = {
  maxTurns: number;
  timeoutMs: number;
};

export function runAgent(
  checkout: Checkout,
  prompt: string,
  { maxTurns, timeoutMs }: AgentOptions,
): Promise<{ stdout: string; timedOut: boolean; code: number | null }> {
  const args = [
    "-p",
    ...["--model", MODEL, "--effort", EFFORT],
    ...["--output-format", "stream-json", "--verbose"],
    // Project settings only: no user CLAUDE.md, skills, plugins, hooks or MCP.
    ...["--setting-sources", "project", "--strict-mcp-config"],
    ...["--settings", JSON.stringify(settings(checkout))],
    ...["--permission-mode", "dontAsk"],
    ...["--tools", TOOLS.join(",")],
    ...["--allowedTools", "Bash", "Read(./**)", "Edit(./**)", "Skill"],
    ...["--max-turns", String(maxTurns)],
    "--no-session-persistence",
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(claudeBinary(), args, {
      cwd: checkout.repo,
      env: environment(checkout),
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
    });
    let stdout = "";
    let timedOut = false;
    const stop = (signal: NodeJS.Signals) => {
      try {
        process.kill(-child.pid!, signal);
      } catch {
        // Already gone.
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop("SIGTERM");
      setTimeout(() => stop("SIGKILL"), 5000).unref();
    }, timeoutMs);
    const onExit = () => stop("SIGKILL");
    process.once("exit", onExit);
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.pipe(createWriteStream(join(checkout.log, "stderr.txt")));
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      process.off("exit", onExit);
      stop("SIGKILL"); // Anything the agent left running, such as a server.
      resolve({ stdout, timedOut, code });
    });
    child.stdin.end(prompt);
  });
}
