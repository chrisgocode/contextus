"use client";

import { useAction } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { useEffect, useRef } from "react";
import { api } from "@/convex/_generated/api";

type Submit = typeof api.guesses.submit;

// Convex's words for an action it sent and then lost the connection of. It
// reports this once it has reconnected.
const CONNECTION_LOST = "Connection lost while action was in flight";

/**
 * Submits a Guess, once more if the connection is lost before the answer
 * comes. Convex doesn't resend actions, since it can't know whether they ran.
 * For a Guess that is harmless: a word is recorded only once per Game. Never
 * do this for a hint or a give-up.
 */
export function useSubmitGuess() {
  const submit = useAction(api.guesses.submit);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return async (
    args: FunctionArgs<Submit>,
  ): Promise<FunctionReturnType<Submit>> => {
    try {
      return await submit(args);
    } catch (error) {
      const lost =
        error instanceof Error && error.message.includes(CONNECTION_LOST);
      if (!lost || !mounted.current) throw error;
      const { alreadyGuessed, message, ...result } = await submit(args);
      // Most likely the first try recorded it. Either way the word is in the
      // log, so don't tell the player that it was already guessed.
      return alreadyGuessed ? result : { ...result, message };
    }
  };
}
