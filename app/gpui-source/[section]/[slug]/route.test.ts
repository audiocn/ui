import { describe, expect, it } from "vitest";

import { gpuiSourceUrl } from "@/lib/docs/gpui-source";

import { GET, generateStaticParams } from "./route";

const get = (section: string, slug: string) =>
  GET(new Request(`http://localhost/gpui-source/${section}/${slug}`), {
    params: Promise.resolve({ section, slug }),
  });

describe("/gpui-source/[section]/[slug]", () => {
  it("serves a component's Rust module as plain text", async () => {
    const response = await get("components", "knob");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/plain");
    expect(await response.text()).toContain("pub struct Knob");
  });

  it("serves hooks from their mapped module", async () => {
    const response = await get("hooks", "use-tap-tempo");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("TapTempo");
  });

  it("answers 404 for unknown pages and names outside the pattern", async () => {
    const responses = await Promise.all([
      get("components", "no-such-component"),
      get("hooks", "use-nothing"),
      get("components", "..%2F..%2Fpackage"),
      get("concepts", "theming"),
    ]);
    expect(responses.map((response) => response.status)).toEqual([
      404, 404, 404, 404,
    ]);
  });

  it("covers every GPUI component, block and hook page, and each file exists", async () => {
    const params = await generateStaticParams();
    const sections = new Set(params.map((param) => param.section));
    expect(sections).toEqual(new Set(["components", "blocks", "hooks"]));
    expect(params.length).toBeGreaterThanOrEqual(26 + 6);
    const responses = await Promise.all(
      params.map(({ section, slug }) => get(section, slug))
    );
    const missing = params.filter(
      (_, index) => responses[index].status !== 200
    );
    expect(missing).toEqual([]);
  });

  it("is what the docs pages link to, on this site", () => {
    expect(gpuiSourceUrl("/docs/gpui/components/knob")).toBe(
      "/gpui-source/components/knob"
    );
    expect(gpuiSourceUrl("/docs/gpui/concepts/theming")).toBeUndefined();
  });
});
