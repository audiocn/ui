import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  GPUI_READY_TIMEOUT_MS,
  GpuiPreview,
  resolveGpuiDemoRoot,
} from "@/components/docs/gpui-preview";

let resolvedTheme = "light";
vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme }),
}));

const box = () =>
  document.querySelector<HTMLElement>("[data-slot='gpui-preview']");
const frame = () => document.querySelector("iframe");

const sayReady = () => {
  const iframe = frame();
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "audiocn-gpui:ready" },
        source: iframe?.contentWindow ?? null,
      })
    );
  });
};

/** light → dark → light, as the theme toggle does. */
const toggleThemeTwice = (rerender: (ui: ReactNode) => void) => {
  resolvedTheme = "dark";
  rerender(<GpuiPreview demo="knob" demoRoot="/gpui" />);
  expect(frame()?.getAttribute("src")).toContain("theme=dark");
  resolvedTheme = "light";
  rerender(<GpuiPreview demo="knob" demoRoot="/gpui" />);
  expect(frame()?.getAttribute("src")).toContain("theme=light");
};

describe("resolveGpuiDemoRoot", () => {
  it("is null when unset or empty, and drops trailing slashes", () => {
    // oxlint-disable-next-line unicorn/no-useless-undefined
    expect(resolveGpuiDemoRoot(undefined)).toBeNull();
    expect(resolveGpuiDemoRoot("  ")).toBeNull();
    expect(resolveGpuiDemoRoot("/gpui/")).toBe("/gpui");
    expect(resolveGpuiDemoRoot("https://demos.example/abc//")).toBe(
      "https://demos.example/abc"
    );
  });
});

describe("GpuiPreview", () => {
  afterEach(() => {
    vi.useRealTimers();
    resolvedTheme = "light";
  });

  it("without a demo root, loads nothing and points at the code", () => {
    render(<GpuiPreview demo="knob" demoRoot={null} />);
    expect(frame()).toBeNull();
    expect(box()).toHaveAttribute("data-status", "unavailable");
    expect(screen.getByText(/not in this build/u)).toBeInTheDocument();
  });

  it("loads the demo from the root with its theme and variant", () => {
    render(<GpuiPreview demo="knob" demoRoot="/gpui" variant="metal" />);
    const src = new URL(frame()?.getAttribute("src") ?? "", "https://x.test");
    expect(src.pathname).toBe("/gpui/index.html");
    expect(src.searchParams.get("demo")).toBe("knob");
    expect(src.searchParams.get("variant")).toBe("metal");
    expect(box()).toHaveAttribute("data-status", "loading");
  });

  it("shows the demo once it says it's ready", () => {
    render(<GpuiPreview demo="knob" demoRoot="/gpui" />);
    const iframe = frame();
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "audiocn-gpui:ready" },
          source: iframe?.contentWindow ?? null,
        })
      );
    });
    expect(box()).toHaveAttribute("data-status", "ready");
  });

  it("gives up when the page loads but the demo never starts", () => {
    vi.useFakeTimers();
    render(<GpuiPreview demo="knob" demoRoot="/missing" />);
    const iframe = frame();
    if (!iframe) {
      throw new Error("expected an iframe");
    }
    fireEvent.load(iframe);
    act(() => {
      vi.advanceTimersByTime(GPUI_READY_TIMEOUT_MS);
    });
    expect(box()).toHaveAttribute("data-status", "failed");
    expect(frame()).toBeNull();
    expect(screen.getByText(/didn't load/u)).toBeInTheDocument();
  });

  it("says the demo didn't load as soon as the gallery reports an error", () => {
    render(<GpuiPreview demo="not-deployed-yet" demoRoot="/gpui" />);
    const iframe = frame();
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { message: "unknown demo", type: "audiocn-gpui:error" },
          source: iframe?.contentWindow ?? null,
        })
      );
    });
    expect(box()).toHaveAttribute("data-status", "failed");
    expect(frame()).toBeNull();
    expect(screen.getByText(/didn't load/u)).toBeInTheDocument();
  });

  it("sandboxes the demo to scripts and its own origin, and lets it take focus", () => {
    render(<GpuiPreview demo="knob" demoRoot="https://demos.example/ui" />);
    expect(frame()).toHaveAttribute(
      "sandbox",
      "allow-scripts allow-same-origin"
    );
    expect(frame()).toHaveAttribute("allow", "focus-without-user-activation");
  });

  it("ignores messages from other frames", () => {
    render(<GpuiPreview demo="knob" demoRoot="/gpui" />);
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "audiocn-gpui:ready" },
          source: window,
        })
      );
    });
    expect(box()).toHaveAttribute("data-status", "loading");
  });

  it("a demo shown before starts over as loading when its theme comes back", () => {
    const { rerender } = render(<GpuiPreview demo="knob" demoRoot="/gpui" />);
    sayReady();
    expect(box()).toHaveAttribute("data-status", "ready");
    toggleThemeTwice(rerender);
    // A fresh iframe: the overlay stays until this one says it's ready.
    expect(box()).toHaveAttribute("data-status", "loading");
    sayReady();
    expect(box()).toHaveAttribute("data-status", "ready");
  });

  it("a demo that failed is tried again when its theme comes back", () => {
    vi.useFakeTimers();
    const { rerender } = render(<GpuiPreview demo="knob" demoRoot="/gpui" />);
    const first = frame();
    if (!first) {
      throw new Error("expected an iframe");
    }
    fireEvent.load(first);
    act(() => {
      vi.advanceTimersByTime(GPUI_READY_TIMEOUT_MS);
    });
    expect(box()).toHaveAttribute("data-status", "failed");
    toggleThemeTwice(rerender);
    expect(box()).toHaveAttribute("data-status", "loading");
    expect(frame()).not.toBeNull();
  });

  it("waits for the new iframe's load before timing out again", () => {
    vi.useFakeTimers();
    const { rerender } = render(<GpuiPreview demo="knob" demoRoot="/gpui" />);
    const first = frame();
    if (!first) {
      throw new Error("expected an iframe");
    }
    fireEvent.load(first);
    toggleThemeTwice(rerender);
    act(() => {
      vi.advanceTimersByTime(GPUI_READY_TIMEOUT_MS * 2);
    });
    expect(box()).toHaveAttribute("data-status", "loading");
  });
});
