import { describe, expect, it } from "vitest";

import { GET } from "./route";

const get = (name: string) =>
  GET(new Request(`http://localhost/example-code/${name}`), {
    params: Promise.resolve({ name }),
  });

describe("/example-code/[name]", () => {
  it("serves a known example's highlighted code", async () => {
    const response = await get("level-meter-demo");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.lines.length).toBeGreaterThan(0);
  });

  it("answers 404, not 500, for an unknown example", async () => {
    const response = await get("no-such-example");
    expect(response.status).toBe(404);
  });

  it("answers 404 for names outside the example pattern", async () => {
    const response = await get("..%2Fpackage");
    expect(response.status).toBe(404);
  });
});
