import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ExampleRenderer } from "@/components/docs/example-renderer";

vi.mock("@/components/docs/example-registry", () => ({
  examples: { "demo-example": () => <p>Demo example</p> },
}));

/** An IntersectionObserver that never reports the preview in view. */
class NeverIntersecting {
  observe = vi.fn();
  disconnect = vi.fn();
}

const preview = () =>
  document.querySelector<HTMLElement>("[data-slot='component-preview']");

describe("ExampleRenderer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mounts the example straight away without IntersectionObserver", async () => {
    // Removes the global, as in an old browser.
    // oxlint-disable-next-line unicorn/no-useless-undefined
    vi.stubGlobal("IntersectionObserver", undefined);
    render(<ExampleRenderer name="demo-example" />);
    expect(await screen.findByText("Demo example")).toBeVisible();
    expect(preview()).toHaveAttribute("aria-busy", "false");
  });

  it("waits for the viewport, and is marked busy until then", () => {
    vi.stubGlobal("IntersectionObserver", NeverIntersecting);
    render(<ExampleRenderer name="demo-example" />);
    expect(screen.queryByText("Demo example")).toBeNull();
    expect(preview()).toHaveAttribute("aria-busy", "true");
  });

  // Last: printing mounts every preview for the rest of the page's life.
  it("mounts every preview before the page prints", async () => {
    vi.stubGlobal("IntersectionObserver", NeverIntersecting);
    render(<ExampleRenderer name="demo-example" />);
    expect(screen.queryByText("Demo example")).toBeNull();

    act(() => {
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect(await screen.findByText("Demo example")).toBeVisible();
  });
});
