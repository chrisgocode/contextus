"use client";

import { useState } from "react";

/**
 * What the server sent, until `live` is first `ready`, and `live` from then on.
 * It never goes back to the server's value, even if `live` starts loading again.
 */
export function useUntilLive<T>(
  server: T | undefined,
  live: T,
  ready: boolean,
): T {
  const [wasReady, setWasReady] = useState(ready);
  if (ready && !wasReady) setWasReady(true);
  return ready || wasReady || server === undefined ? live : server;
}
