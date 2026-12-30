/** What the home header offers the viewer, or null while that is unknown. */
export type Account =
  | { kind: "signIn" }
  | { kind: "profile"; username: string | null }
  | null;

/** `user` is what `users.getUser` returned for a signed-in viewer. */
export function accountOf(
  user: { isAnonymous: boolean; username: string | null } | null,
): Account {
  // The session is gone. StaleSessionSignOut reloads the page signed out.
  if (user === null) return null;
  // Guests need a way back to their account.
  if (user.isAnonymous) return { kind: "signIn" };
  return { kind: "profile", username: user.username };
}
