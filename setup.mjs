/**
 * This script runs `npx @convex-dev/auth` to help with setting up
 * environment variables for Convex Auth.
 *
 * You can safely delete it and remove it from package.json scripts.
 */

import fs from "fs";
import { parse as parseEnvFile } from "dotenv";
import { spawnSync } from "child_process";

let config;
try {
  config = parseEnvFile(fs.readFileSync(".env.local"));
} catch (error) {
  if (error.code === "ENOENT") {
    // Something is off, skip the script.
    process.exit(0);
  }
  throw error;
}

const runOnceWorkflow = process.argv.includes("--once");

if (runOnceWorkflow && config.SETUP_SCRIPT_RAN !== undefined) {
  // The script has already ran once, skip.
  process.exit(0);
}

const result = spawnSync("npx", ["@convex-dev/auth", "--skip-git-check"], {
  stdio: "inherit",
});

// Only a finished setup counts as run; a failed one is tried again next time.
if (runOnceWorkflow && result.status === 0) {
  fs.writeFileSync(".env.local", `\nSETUP_SCRIPT_RAN=1\n`, { flag: "a" });
}

// The status is null when npx could not start or was killed.
process.exit(result.status ?? 1);
