import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PostHogIdentity } from "@/components/PostHogIdentity";

const analytics = vi.hoisted(() => ({
  identify: vi.fn(),
  reset: vi.fn(),
  userState: "anonymous",
  get_property: (name: string) =>
    name === "$user_state" ? analytics.userState : undefined,
  auth: { isAuthenticated: true, isLoading: false },
  ready: Promise.resolve(),
  register: vi.fn(),
  user: { _id: "guest-1", isAnonymous: true },
  // Set to run against a real PostHog client instead of the fields above.
  client: null as null | (typeof import("posthog-js"))["default"],
}));

vi.mock("@/lib/use-session-auth", () => ({
  useSessionAuth: () => analytics.auth,
}));
vi.mock("convex/react", () => ({
  useQuery: () => analytics.user,
}));
vi.mock("@/lib/posthog-client", async (importOriginal) => {
  const { resetPosthog } =
    await importOriginal<typeof import("@/lib/posthog-client")>();
  return {
    resetPosthog,
    get posthogReady() {
      return analytics.ready.then(() => analytics.client ?? analytics);
    },
  };
});

it("identifies Guests and accounts by Convex ID, then resets on sign-out", async () => {
  analytics.identify.mockClear();
  analytics.reset.mockClear();
  analytics.auth.isAuthenticated = true;
  analytics.user = { _id: "guest-1", isAnonymous: true };
  analytics.userState = "anonymous";
  const { rerender } = render(<PostHogIdentity />);
  await waitFor(() =>
    expect(analytics.identify).toHaveBeenCalledWith("guest-1", {
      is_guest: true,
    }),
  );

  analytics.user = { _id: "account-2", isAnonymous: false };
  rerender(<PostHogIdentity />);
  await waitFor(() =>
    expect(analytics.identify).toHaveBeenCalledWith("account-2", {
      is_guest: false,
    }),
  );
  expect(analytics.reset).not.toHaveBeenCalled();

  analytics.userState = "identified";
  analytics.auth.isAuthenticated = false;
  rerender(<PostHogIdentity />);
  await waitFor(() => expect(analytics.reset).toHaveBeenCalledOnce());
});

it("resets an identity persisted from an earlier page load when signed out", async () => {
  analytics.reset.mockClear();
  analytics.auth.isAuthenticated = false;
  analytics.userState = "identified";
  render(<PostHogIdentity />);
  await waitFor(() => expect(analytics.reset).toHaveBeenCalledOnce());
});

it("keeps the deployment environment on events after a reset", async () => {
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_ENVIRONMENT", "preview");
  const { default: posthog } = await import("posthog-js");
  posthog.init("test-token", {
    persistence: "memory",
    capture_pageview: false,
    autocapture: false,
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    before_send: () => null,
  });
  posthog.register({ deployment_environment: "preview" });
  posthog.identify("guest-1");
  analytics.client = posthog;
  analytics.auth.isAuthenticated = false;

  render(<PostHogIdentity />);
  await waitFor(() =>
    expect(posthog.get_property("$user_state")).toBe("anonymous"),
  );

  expect(posthog.get_property("deployment_environment")).toBe("preview");
});

it("keeps an anonymous visitor's distinct ID when signed out", async () => {
  analytics.reset.mockClear();
  analytics.auth.isAuthenticated = false;
  analytics.userState = "anonymous";
  render(<PostHogIdentity />);
  await Promise.resolve();
  await Promise.resolve();
  expect(analytics.reset).not.toHaveBeenCalled();
});

beforeEach(() => {
  analytics.identify.mockClear();
  analytics.reset.mockClear();
  analytics.auth = { isAuthenticated: true, isLoading: false };
  analytics.user = { _id: "guest-1", isAnonymous: true };
  analytics.userState = "anonymous";
  analytics.ready = Promise.resolve();
  analytics.client = null;
});

it("does not reset a newly signed-in identity when readiness was delayed", async () => {
  let ready!: () => void;
  analytics.ready = new Promise<void>((resolve) => {
    ready = resolve;
  });
  analytics.auth.isAuthenticated = false;
  analytics.userState = "identified";
  const { rerender } = render(<PostHogIdentity />);
  analytics.auth.isAuthenticated = true;
  rerender(<PostHogIdentity />);
  await act(async () => {
    ready();
  });
  expect(analytics.reset).not.toHaveBeenCalled();
  expect(analytics.identify).toHaveBeenCalledExactlyOnceWith("guest-1", {
    is_guest: true,
  });
});

it.each(["sign-out", "account", "loading"])(
  "discards a delayed Guest identify after %s",
  async (next) => {
    let ready!: () => void;
    analytics.ready = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const { rerender } = render(<PostHogIdentity />);
    if (next === "sign-out") analytics.auth.isAuthenticated = false;
    if (next === "account")
      analytics.user = { _id: "account-2", isAnonymous: false };
    if (next === "loading") analytics.auth.isLoading = true;
    rerender(<PostHogIdentity />);
    await act(async () => {
      ready();
    });
    if (next === "account") {
      expect(analytics.identify).toHaveBeenCalledExactlyOnceWith("account-2", {
        is_guest: false,
      });
    } else {
      expect(analytics.identify).not.toHaveBeenCalled();
    }
  },
);

it.each([true, false])(
  "cancels delayed identity work on unmount (authenticated: %s)",
  async (authenticated) => {
    let ready!: () => void;
    analytics.ready = new Promise<void>((resolve) => {
      ready = resolve;
    });
    analytics.auth.isAuthenticated = authenticated;
    analytics.userState = "identified";
    const { unmount } = render(<PostHogIdentity />);
    unmount();
    await act(async () => {
      ready();
    });
    expect(analytics.reset).not.toHaveBeenCalled();
    expect(analytics.identify).not.toHaveBeenCalled();
  },
);

it("does not re-identify the same viewer on repeated query results", async () => {
  const { rerender } = render(<PostHogIdentity />);
  await waitFor(() => expect(analytics.identify).toHaveBeenCalledOnce());
  analytics.user = { _id: "guest-1", isAnonymous: true };
  rerender(<PostHogIdentity />);
  await act(async () => {});
  expect(analytics.identify).toHaveBeenCalledOnce();
});

it("cancels a delayed reset while authentication is loading", async () => {
  let ready!: () => void;
  analytics.ready = new Promise<void>((resolve) => {
    ready = resolve;
  });
  analytics.auth.isAuthenticated = false;
  analytics.userState = "identified";
  const { rerender } = render(<PostHogIdentity />);
  analytics.auth.isLoading = true;
  rerender(<PostHogIdentity />);
  await act(async () => {
    ready();
  });
  expect(analytics.reset).not.toHaveBeenCalled();
});
