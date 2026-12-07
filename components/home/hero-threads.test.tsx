import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HeroThreads } from "@/components/home/hero-threads";

// The real component needs WebGL; record the props it would get instead.
const { FakeThreads, webThreads } = vi.hoisted(() => {
  const record = vi.fn();
  const Fake = (props: { className?: string }) => {
    record(props);
    return <div className={props.className} data-testid="threads" />;
  };
  return { FakeThreads: Fake, webThreads: record };
});

vi.mock("next/dynamic", () => ({ default: () => FakeThreads }));
vi.mock("@/lib/idle", () => ({ useIdle: () => true }));

const prefersReducedMotion = (reduce: boolean) => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: vi.fn(),
    matches: reduce && query === "(prefers-reduced-motion: reduce)",
    removeEventListener: vi.fn(),
  }));
};

describe("HeroThreads", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    webThreads.mockClear();
  });

  it("fades the threads in", () => {
    prefersReducedMotion(false);
    const { getByTestId } = render(<HeroThreads />);
    expect(getByTestId("threads")).toHaveClass("animate-in", "fade-in");
  });

  it("shows the threads without a fade under reduced motion", () => {
    prefersReducedMotion(true);
    const { getByTestId } = render(<HeroThreads />);
    expect(getByTestId("threads")).not.toHaveClass("animate-in");
    expect(getByTestId("threads")).not.toHaveClass("fade-in");
    expect(webThreads).toHaveBeenLastCalledWith(
      expect.objectContaining({ speed: 0 })
    );
  });
});
