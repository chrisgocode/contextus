import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useUntilLive } from "@/lib/use-until-live";

type Props = { server?: string; live: string | undefined; ready: boolean };
const renderUntilLive = (initialProps: Props) =>
  renderHook(
    function Value({ server, live, ready }: Props) {
      return useUntilLive<string | undefined>(server, live, ready);
    },
    { initialProps },
  );

it("returns the server's value until the live one is ready, and never after", () => {
  const { result, rerender } = renderUntilLive({
    server: "server",
    live: undefined,
    ready: false,
  });
  expect(result.current).toBe("server");

  rerender({ server: "server", live: "live", ready: true });
  expect(result.current).toBe("live");

  // Such as auth loading again after a sign-out.
  rerender({ server: "server", live: undefined, ready: false });
  expect(result.current).toBeUndefined();
});

it("returns the live value when the server sent none", () => {
  const { result } = renderUntilLive({ live: "loading", ready: false });
  expect(result.current).toBe("loading");
});
