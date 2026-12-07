import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BrandAssetsMenu } from "@/components/brand-assets-menu";

const { contentImports, toastError } = vi.hoisted(() => ({
  contentImports: { count: 0 },
  toastError: vi.fn(),
}));

// The lazily loaded items fail to load, as offline or after a deploy.
vi.mock("@/components/brand-assets-menu-content", () => {
  contentImports.count += 1;
  throw new Error("Failed to load chunk");
});

vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

/** Lets the failed import settle and React re-render. */
const settle = async () => {
  for (let round = 0; round < 10; round += 1) {
    // oxlint-disable-next-line no-await-in-loop
    await act(async () => {
      await Promise.resolve();
    });
  }
};

describe("BrandAssetsMenu when its items fail to load", () => {
  it("keeps the page, closes the menu and says so", async () => {
    render(
      <main>
        <BrandAssetsMenu>
          <a href="#home">audiocn</a>
        </BrandAssetsMenu>
        <h1>Still here</h1>
      </main>
    );
    const logo = screen.getByRole("link", { name: "audiocn" });

    // A preload that fails must not surface as an unhandled rejection.
    fireEvent.pointerEnter(logo);
    await settle();

    await act(async () => {
      fireEvent.contextMenu(logo, { clientX: 10, clientY: 10 });
      await Promise.resolve();
    });
    await settle();

    expect(screen.getByRole("heading", { name: "Still here" })).toBeVisible();
    expect(screen.getByRole("link", { name: "audiocn" })).toBeVisible();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(contentImports.count).toBeGreaterThan(0);
  });
});
