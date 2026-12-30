import { render, renderHook } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ConvexClientProvider from "@/components/ConvexClientProvider";
import { useSessionAuth } from "@/lib/use-session-auth";

const mocks = vi.hoisted(() => ({
  auth: { isLoading: false, isAuthenticated: true },
  staleSession: undefined as string | null | undefined,
  token: null as string | null,
  setAuth: vi.fn(),
  fetchToken: vi.fn(),
}));

vi.mock("convex/react", () => ({
  ConvexReactClient: class {
    setAuth(...args: unknown[]) {
      mocks.setAuth(...args);
    }
  },
  useConvexAuth: () => mocks.auth,
  useQuery: (_: unknown, args: unknown) =>
    args === "skip" ? undefined : mocks.staleSession,
}));
vi.mock("@convex-dev/auth/react", () => ({ useAuthToken: () => mocks.token }));
vi.mock("@convex-dev/auth/nextjs", () => ({
  // Like the real one, sets auth once and not again for a new token.
  ConvexAuthNextjsProvider: ({
    client,
    children,
  }: {
    client: { setAuth: (fetchToken: unknown) => void };
    children: React.ReactNode;
  }) => {
    useEffect(() => client.setAuth(mocks.fetchToken), [client]);
    return children;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth = { isLoading: false, isAuthenticated: true };
  mocks.staleSession = undefined;
});

function tokenFor(sessionId: string, issued = 0) {
  return `h.${btoa(JSON.stringify({ sub: `user|${sessionId}`, iat: issued }))}.s`;
}

describe("useSessionAuth", () => {
  it.each([
    ["loads until the session is checked", undefined, true, false],
    ["signs in a live session", null, false, true],
    ["treats a deleted session as signed out", "guest-session", false, false],
  ])("%s", (_, staleSession, isLoading, isAuthenticated) => {
    mocks.staleSession = staleSession;

    const { result } = renderHook(() => useSessionAuth());

    expect(result.current).toEqual({ isLoading, isAuthenticated });
  });

  it.each([true, false])(
    "follows Convex without a token (loading: %s)",
    (isLoading) => {
      mocks.auth = { isLoading, isAuthenticated: false };

      const { result } = renderHook(() => useSessionAuth());

      expect(result.current).toEqual({ isLoading, isAuthenticated: false });
    },
  );
});

describe("ConvexClientProvider", () => {
  it("sends the token of a session that replaces another, and no other token", () => {
    mocks.token = tokenFor("guest-1");
    const { rerender } = render(
      <ConvexClientProvider>{null}</ConvexClientProvider>,
    );
    const show = (token: string | null) => {
      mocks.token = token;
      rerender(<ConvexClientProvider>{null}</ConvexClientProvider>);
    };
    show(tokenFor("guest-1", 1)); // refreshed
    expect(mocks.setAuth).toHaveBeenCalledTimes(1);

    show(tokenFor("guest-2"));
    expect(mocks.setAuth).toHaveBeenCalledTimes(2);
    expect(mocks.setAuth).toHaveBeenLastCalledWith(mocks.fetchToken);

    // Convex Auth handles signing out and in again.
    show(null);
    show(tokenFor("guest-3"));
    expect(mocks.setAuth).toHaveBeenCalledTimes(2);
  });
});
