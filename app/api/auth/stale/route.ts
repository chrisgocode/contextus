// Tabs opened before #158 was fixed still ask here to be signed
// out, and reload once this succeeds. The reload is all they need, so it
// leaves the auth cookies alone. Safe to delete once those tabs are gone.
export function POST() {
  return new Response(null, { status: 204 });
}
