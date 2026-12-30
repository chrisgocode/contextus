import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import type { BrowserContext } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import { withoutDeployKey } from "../scripts/local-convex-env.mjs";

function convexUrl() {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new Error("Missing NEXT_PUBLIC_CONVEX_URL");
  return url;
}

export function convexClient() {
  return new ConvexHttpClient(convexUrl());
}

// The Convex Auth access token the app stored for this browser context, or
// null when it is signed out. The cookie gets a `__Host-` prefix off localhost.
export async function authToken(context: BrowserContext) {
  const cookies = await context.cookies();
  return (
    cookies.find((cookie) => cookie.name.endsWith("__convexAuthJWT"))?.value ??
    null
  );
}

// A client that calls Convex as the user signed in to this browser context.
export async function clientFor(context: BrowserContext) {
  const token = await authToken(context);
  if (token === null) return null;
  const client = convexClient();
  client.setAuth(token);
  return client;
}

// The admin key of the local backend at `url`, which `convex dev` keeps in the
// project's state directory. Null when the app under test uses any other
// deployment, so the key only ever goes to the backend it belongs to.
function localAdminKey(url: string) {
  let config: { adminKey?: unknown; ports?: { cloud?: unknown } };
  try {
    config = JSON.parse(
      readFileSync(".convex/local/default/config.json", "utf8"),
    );
  } catch {
    return null;
  }
  if (url !== `http://127.0.0.1:${String(config.ports?.cloud)}`) return null;
  return typeof config.adminKey === "string" ? config.adminKey : null;
}

// Internal, so it needs admin access. A local backend gets a plain HTTP call:
// starting the CLI for each purge takes CPU from the browsers under test.
// Anywhere else it runs through the CLI, never with a deploy key, which could
// aim it at production. The CLI picks its own deployment, so the mutation
// refuses unless it's the one the app under test uses.
export async function purgeAccount(email: string) {
  const deploymentUrl = convexUrl();
  const args = { email, deploymentUrl };
  const adminKey = localAdminKey(deploymentUrl);
  if (adminKey === null) {
    await promisify(execFile)(
      "npx",
      ["convex", "run", "e2eCleanup:purgeAccount", JSON.stringify(args)],
      { env: withoutDeployKey(process.env) },
    );
    return;
  }

  const response = await fetch(`${deploymentUrl}/api/mutation`, {
    method: "POST",
    headers: {
      Authorization: `Convex ${adminKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      path: "e2eCleanup:purgeAccount",
      args,
      format: "json",
    }),
  });
  const body = await response.text();
  // A failed mutation can answer 200 with an error status in the body.
  const result: { status?: unknown } = response.ok ? JSON.parse(body) : {};
  if (result.status !== "success") {
    throw new Error(
      `Purging ${email} failed (HTTP ${response.status}): ${body}`,
    );
  }
}

// Ends every room this context's user hosts, so a failed test can't leave
// rooms active.
export async function endHostedRooms(context: BrowserContext) {
  const client = await clientFor(context);
  if (client === null) return;
  const [user, rooms] = await Promise.all([
    client.query(api.users.getUser, {}),
    client.query(api.rooms.listMine, {}),
  ]);
  if (user === null) return;
  await Promise.all(
    rooms
      .filter((room) => room.hostUserId === user._id)
      .map((room) => client.mutation(api.rooms.endRoom, { roomId: room._id })),
  );
}
