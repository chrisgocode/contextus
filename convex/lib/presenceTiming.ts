// Shared by the server and the browser. A tab that closes normally goes offline
// at once whatever these are; they only decide how long a crashed or frozen tab
// still shows as online, against what every open tab costs to keep.
export const PRESENCE_RENEW_MS = 150_000;
// Two renewals plus slack, so one lost renewal doesn't flicker anyone offline.
export const PRESENCE_LEASE_MS = 360_000;
