import { describe, expect, it } from "vitest";

import { resolveGpuiDemoRoot } from "@/components/docs/gpui-preview";
import {
  GPUI_PAGES_DEMO_ROOT,
  gpuiDemoRootForBuild,
} from "@/lib/docs/gpui-demo-root";

describe("gpuiDemoRootForBuild", () => {
  it("gives a Vercel build live GPUI demos without any env setup", () => {
    // Production shipped every GPUI preview as "not in this build" because
    // nothing set a demo root there.
    const root = resolveGpuiDemoRoot(gpuiDemoRootForBuild({ VERCEL: "1" }));
    expect(root).toBe(GPUI_PAGES_DEMO_ROOT);
  });

  it("serves the demos from GitHub Pages over HTTPS", () => {
    expect(GPUI_PAGES_DEMO_ROOT).toMatch(/^https:\/\/[^/]+\.github\.io\/ui$/u);
  });

  it("keeps an explicit demo root, and lets an empty one turn them off", () => {
    expect(
      gpuiDemoRootForBuild({ NEXT_PUBLIC_GPUI_DEMO_ROOT: "/gpui", VERCEL: "1" })
    ).toBe("/gpui");
    expect(
      resolveGpuiDemoRoot(
        gpuiDemoRootForBuild({ NEXT_PUBLIC_GPUI_DEMO_ROOT: "", VERCEL: "1" })
      )
    ).toBeNull();
  });

  it("leaves a local build without live demos", () => {
    expect(resolveGpuiDemoRoot(gpuiDemoRootForBuild({}))).toBeNull();
  });
});
