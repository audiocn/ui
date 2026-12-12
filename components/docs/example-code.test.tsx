import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ExampleCode } from "@/components/docs/example-code";
import type { ExampleCodeData } from "@/lib/docs/example-code";

const code: ExampleCodeData = {
  lines: [[["const answer = 42;", 0]]],
  pre: { className: "shiki", style: { dark: "#fff", light: "#000" } },
  styles: [{ dark: "#fff", light: "#000" }],
};

// A suspending render settles only inside an awaited act.
const renderCode = async (name: string) => {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(
      <Suspense fallback={<p>Loading code…</p>}>
        <ExampleCode name={name} />
      </Suspense>
    );
    await Promise.resolve();
  });
  return view as ReturnType<typeof render>;
};

/** Lets pending fetches settle and React re-render, several times over. */
const settle = async () => {
  for (let round = 0; round < 10; round += 1) {
    // oxlint-disable-next-line no-await-in-loop
    await act(async () => {
      await Promise.resolve();
    });
  }
};

describe("ExampleCode", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("settles on an error after a failed load instead of fetching again", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response("boom", { status: 500 }))
    );
    vi.stubGlobal("fetch", fetchMock);
    await renderCode("fails-with-500");

    expect(await screen.findByText("The code could not load.")).toBeVisible();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Loading code…")).toBeNull();
  });

  it("fetches again when the reader retries", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("boom", { status: 500 }))
      .mockResolvedValueOnce(Response.json(code));
    vi.stubGlobal("fetch", fetchMock);
    await renderCode("fails-then-loads");

    const retry = await screen.findByRole("button", { name: "Try again" });
    // The retry suspends while it fetches, so it runs inside an awaited act.
    await act(async () => {
      await userEvent.click(retry);
    });
    await settle();
    expect(await screen.findByText("const answer = 42;")).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries when the tab opens again after a failure", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(Response.json(code));
    vi.stubGlobal("fetch", fetchMock);
    const first = await renderCode("offline-then-online");
    await screen.findByText("The code could not load.");
    first.unmount();

    await renderCode("offline-then-online");
    expect(await screen.findByText("const answer = 42;")).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("passes every Shiki style variable through to its token", async () => {
    const bold: ExampleCodeData = {
      ...code,
      styles: [
        {
          dark: "#fff",
          "dark-font-weight": "bold",
          "dark-text-decoration": "underline",
          light: "#000",
          "light-font-style": "italic",
        },
      ],
    };
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json(bold)));
    await renderCode("styled-token");
    const token = await screen.findByText("const answer = 42;");
    expect(token.style.getPropertyValue("--shiki-dark-font-weight")).toBe(
      "bold"
    );
    expect(token.style.getPropertyValue("--shiki-dark-text-decoration")).toBe(
      "underline"
    );
    expect(token.style.getPropertyValue("--shiki-light-font-style")).toBe(
      "italic"
    );
  });
});
