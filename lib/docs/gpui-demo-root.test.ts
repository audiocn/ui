// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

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

/** `next.config.ts`'s demo root, read fresh under the current env. */
const loadEnv = async () => {
  vi.resetModules();
  const { default: config } = await import("@/next.config");
  return config.env?.NEXT_PUBLIC_GPUI_DEMO_ROOT;
};

describe("next.config", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("gives a Vercel build the GitHub Pages demos", async () => {
    vi.stubEnv("VERCEL", "1");
    // oxlint-disable-next-line unicorn/no-useless-undefined
    vi.stubEnv("NEXT_PUBLIC_GPUI_DEMO_ROOT", undefined);
    expect(await loadEnv()).toBe(GPUI_PAGES_DEMO_ROOT);
  });

  it("passes an explicit demo root through", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("NEXT_PUBLIC_GPUI_DEMO_ROOT", "/gpui");
    expect(await loadEnv()).toBe("/gpui");
  });
});
