import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

const PREVIEW = '[data-slot="component-preview"]';

const mountFrom = async (page: Page, index: number, count: number) => {
  if (index >= count) {
    return;
  }
  const preview = page.locator(PREVIEW).nth(index);
  await preview.scrollIntoViewIfNeeded();
  await expect(preview.locator(":scope > *").first()).toBeAttached({
    timeout: 15_000,
  });
  await mountFrom(page, index + 1, count);
};

/**
 * Docs previews mount as they near the viewport, so scroll to each one until
 * every example has rendered, then return to the top.
 */
export const mountPreviews = async (page: Page) => {
  const count = await page.locator(PREVIEW).count();
  await mountFrom(page, 0, count);
  await page.evaluate(() => window.scrollTo(0, 0));
};
