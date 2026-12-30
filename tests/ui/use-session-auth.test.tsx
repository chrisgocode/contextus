import { act, render, renderHook, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ConvexClientProvider from "@/components/ConvexClientProvider";
import { useSessionAuth } from "@/lib/use-session-auth";

const mocks = vi.hoisted(() => ({
  auth: { isLoading: false, isAuthenticated: true },
  staleSession: undefined as string | null | undefined,
  asked: false,
  token: null as string | null,
  setAuth: vi.fn(),
  fetchToken: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("convex/react", () => ({
  ConvexReactClient: class {
    setAuth(...args: unknown[]) {
      mocks.setAuth(...args);
    }
  },
  useConvexAuth: () => mocks.auth,
  useQuery: (_: unknown, args: unknown) => {
    mocks.asked = args !== "skip";
    return mocks.asked ? mocks.staleSession : undefined;
  },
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

function tokenFor(sessionId: string, issued = 0) {
  return `h.${btoa(JSON.stringify({ sub: `user|${sessionId}`, iat: issued }))}.s`;
}

const loading = { isLoading: true, isAuthenticated: false };
const signedOut = { isLoading: false, isAuthenticated: false };
const signedIn = { isLoading: false, isAuthenticated: true };

const inCookie = (sessionId: string | null) =>
  mocks.fetch.mockImplementation(async () => Response.json({ sessionId }));

function renderAuth() {
  return renderHook(() => useSessionAuth(), { wrapper: ConvexClientProvider });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth = { isLoading: false, isAuthenticated: true };
  mocks.staleSession = undefined;
  mocks.token = tokenFor("guest");
  mocks.fetchToken.mockResolvedValue(null);
  vi.stubGlobal("fetch", mocks.fetch);
  inCookie("guest");
});

describe("useSessionAuth", () => {
  it("asks about the session before Convex accepts the token, and waits for both", () => {
    mocks.auth = { isLoading: true, isAuthenticated: false };
    const { result, rerender } = renderAuth();
    expect(mocks.asked).toBe(true);

    mocks.staleSession = null;
    rerender();
    expect(result.current).toEqual(loading);
    mocks.auth = { isLoading: false, isAuthenticated: true };
    rerender();
    expect(result.current).toEqual(signedIn);
  });

  it("keeps loading until the session is checked", () => {
    const { result } = renderAuth();

    expect(result.current).toEqual(loading);
  });

  it.each([true, false])(
    "follows Convex without a token (loading: %s)",
    (isLoading) => {
      mocks.token = null;
      mocks.auth = { isLoading, isAuthenticated: false };

      const { result } = renderAuth();

      expect(result.current).toEqual({ isLoading, isAuthenticated: false });
    },
  );

  it("is signed out once the cookie holds the deleted session too", async () => {
    mocks.staleSession = "guest";
    const { result } = renderAuth();
    expect(result.current).toEqual({ ...loading, sessionEnded: true });

    await waitFor(() => expect(result.current).toEqual(signedOut));
    // Refreshing would clear the cookies.
    expect(mocks.fetchToken).not.toHaveBeenCalled();
  });

  it("moves to the cookie's newer session without signing out first", async () => {
    const seen: unknown[] = [];
    mocks.staleSession = "guest";
    inCookie("account");
    const { rerender } = renderHook(() => seen.push(useSessionAuth()), {
      wrapper: ConvexClientProvider,
    });
    mocks.fetchToken.mockImplementation(async () => {
      mocks.token = tokenFor("account");
      rerender();
    });
    await waitFor(() => expect(mocks.setAuth).toHaveBeenCalledTimes(2));
    expect(mocks.fetchToken).toHaveBeenCalledExactlyOnceWith({
      forceRefreshToken: true,
    });

    mocks.staleSession = null;
    rerender();

    expect(seen.at(-1)).toEqual(signedIn);
    expect(seen).not.toContainEqual(signedOut);
  });

  it("is signed out when the newer session can't be fetched", async () => {
    mocks.staleSession = "guest";
    inCookie("account");
    mocks.fetchToken.mockRejectedValue(new TypeError("Failed to fetch"));

    const { result } = renderAuth();

    await waitFor(() => expect(result.current).toEqual(signedOut));
  });

  it("ignores an answer about the session before this one", async () => {
    mocks.staleSession = "guest";
    const { result, rerender } = renderAuth();
    await waitFor(() => expect(result.current).toEqual(signedOut));

    mocks.token = tokenFor("new-guest");
    rerender();

    expect(result.current).toEqual(loading);
  });

  it("is signed out while the cookie can't be read, and checks again later", async () => {
    mocks.staleSession = "guest";
    mocks.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = renderAuth();
    await waitFor(() => expect(result.current).toEqual(signedOut));

    inCookie("account");
    act(() => void window.dispatchEvent(new Event("online")));

    await waitFor(() => expect(mocks.fetchToken).toHaveBeenCalled());
  });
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
