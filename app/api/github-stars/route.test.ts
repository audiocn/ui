import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/github-stars/route";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /api/github-stars", () => {
  it("returns the star count with hourly public caching on success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          Response.json({ stargazers_count: 323 }, { status: 200 })
        )
      )
    );

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "public, s-maxage=3600, stale-while-revalidate=86400"
    );
    expect(await response.json()).toEqual({ stargazersCount: 323 });
  });

  it("returns null with Cache-Control: no-store when GitHub fails or rate-limits", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(new Response("rate limited", { status: 403 }))
      )
    );

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ stargazersCount: null });
  });
});
