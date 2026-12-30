import { ConvexCredentials } from "@convex-dev/auth/providers/ConvexCredentials";
import { Password } from "@convex-dev/auth/providers/Password";
import {
  convexAuth,
  createAccount,
  getAuthSessionId,
} from "@convex-dev/auth/server";
import { v } from "convex/values";
import type { DataModel, Id } from "./_generated/dataModel";
import { env, internalMutation, type MutationCtx } from "./_generated/server";
import { appErrorData } from "./lib/errors";
import {
  E2E_GUEST_LIFETIME_MS,
  GUEST_LIFETIME_MS,
} from "./lib/guestEngagement";
import { startGuestMerge } from "./lib/guestMerge";
import { callbackSignature, googleProvider } from "./lib/previewGoogle";
import { enforceRateLimit } from "./lib/rateLimits";
import { ensureUserHasUsername } from "./lib/usernames";

// Convex Auth's Anonymous provider, except that a client can ask to be told
// about the Guest sign-up limit with `limitAsNull`. The sign-in then resolves
// without tokens. Convex Auth's Next.js proxy forwards only an error's text,
// which production redacts, so the browser can't recognise the thrown limit.
// Tabs from before this don't ask, and still get the error.
const guestProvider = ConvexCredentials<DataModel>({
  id: "anonymous",
  authorize: async (params, ctx) => {
    try {
      const { user } = await createAccount<DataModel>(ctx, {
        provider: "anonymous",
        account: { id: crypto.randomUUID() },
        profile: {
          isAnonymous: true,
          guestExpiresAt:
            Date.now() +
            (env.E2E_TEST === "1" ? E2E_GUEST_LIFETIME_MS : GUEST_LIFETIME_MS),
        },
      });
      return { userId: user._id };
    } catch (error) {
      if (
        params.limitAsNull === true &&
        appErrorData(error)?.code === "rateLimited"
      ) {
        return null;
      }
      throw error;
    }
  },
});

const {
  auth,
  signIn,
  signOut,
  store: convexAuthStore,
  isAuthenticated,
} = convexAuth({
  providers: [
    googleProvider(env),
    guestProvider,
    ...(env.E2E_TEST === "1" ? [Password] : []),
  ],
  callbacks: {
    async beforeSessionCreation(ctx, { userId }) {
      const user = await ctx.db.get("users", userId as Id<"users">);
      if (user?.isAnonymous === true) return;
      await ctx.db.patch("users", userId as Id<"users">, {
        isAnonymous: false,
      });
    },
    async afterUserCreatedOrUpdated(ctx, { userId }) {
      await ensureUserHasUsername(ctx, userId as Id<"users">);
    },
  },
});

export { auth, signIn, signOut, isAuthenticated };

// The `auth:store` args this file reads. Convex Auth validates the rest.
type StoreArgs =
  | { type: "signIn"; userId: Id<"users"> }
  | {
      type: "userOAuth";
      provider: string;
      providerAccountId: string;
      profile: { name?: unknown };
      signature: string;
    }
  | { type: "createAccountFromCredentials"; provider: string }
  | { type: "verifierSignature"; signature: string }
  | { type: "other" }; // Any other call, passed through untouched.

// Convex Auth's own handler. `_handler` is private Convex API, so keep
// `@convex-dev/auth` and `convex` on versions where it still exists.
const convexAuthHandler = (
  convexAuthStore as unknown as {
    _handler: (ctx: MutationCtx, args: { args: unknown }) => Promise<unknown>;
  }
)._handler;
// Fail the deploy, not the first sign-in, if an upgrade drops it.
if (typeof convexAuthHandler !== "function") {
  throw new Error("Convex Auth's store no longer exposes `_handler`");
}

// Convex Auth calls `auth:store` by name, so this replaces its store to start
// a guest merge when a Guest signs in. Convex Auth never passes the Guest's
// session to its callbacks, so it's read here before Convex Auth drops it.
export const store = internalMutation({
  args: { args: v.any() },
  handler: async (ctx, fnArgs) => {
    const args = fnArgs.args as StoreArgs;
    if (args.type === "signIn") {
      // Signing in deletes the caller's session, so start merging first.
      const sessionId = await getAuthSessionId(ctx);
      if (sessionId !== null) {
        await startGuestMerge(ctx, sessionId, args.userId);
      }
      return await convexAuthHandler(ctx, fnArgs);
    }
    // The anonymous provider creates a Guest on every call, so cap how fast.
    if (
      args.type === "createAccountFromCredentials" &&
      args.provider === "anonymous"
    ) {
      await enforceRateLimit(ctx, "createGuest");
    }
    // On a preview, save the signature the Google callback will look up.
    if (
      args.type === "verifierSignature" &&
      env.PREVIEW_OAUTH_STATE !== undefined
    ) {
      const signature = callbackSignature(
        args.signature,
        env.PREVIEW_OAUTH_STATE,
      );
      return await convexAuthHandler(ctx, { args: { ...args, signature } });
    }
    if (args.type !== "userOAuth") return await convexAuthHandler(ctx, fnArgs);

    // The Google callback carries no identity. The verifier row, which
    // Convex Auth deletes here, holds the session that started the flow.
    const verifier = await ctx.db
      .query("authVerifiers")
      .withIndex("signature", (q) => q.eq("signature", args.signature))
      .unique();
    const findAccount = () =>
      ctx.db
        .query("authAccounts")
        .withIndex("providerAndAccountId", (q) =>
          q
            .eq("provider", args.provider)
            .eq("providerAccountId", args.providerAccountId),
        )
        .unique();
    // Convex Auth writes Google's profile over the user on every sign-in. A
    // player can edit their name, so keep the one they have.
    const returning = await findAccount();
    const player =
      returning === null ? null : await ctx.db.get("users", returning.userId);
    const { name: _googleName, ...profile } = args.profile;
    const result = await convexAuthHandler(
      ctx,
      player?.name?.trim() ? { args: { ...args, profile } } : fnArgs,
    );
    const account = returning ?? (await findAccount());
    if (verifier?.sessionId !== undefined && account !== null) {
      await startGuestMerge(ctx, verifier.sessionId, account.userId);
    }
    return result;
  },
});
