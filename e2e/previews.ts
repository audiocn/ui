import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

export const PREVIEW = '[data-slot="component-preview"]';

/** The placeholders demos show until their synthesised audio is ready. */
const PREPARING = /^Preparing (?:tracks|sounds)…$/u;
const AUDIO_TIMEOUT_MS = 15_000;

interface MountOptions {
  /** Also reach for each demo, so its demo audio renders, and wait for it. */
  arm?: boolean;
}

const mountFrom = async (
  page: Page,
  index: number,
  count: number,
  { arm = false }: MountOptions
) => {
  if (index >= count) {
    return;
  }
  const preview = page.locator(PREVIEW).nth(index);
  await preview.scrollIntoViewIfNeeded();
  await expect(preview.locator(":scope > *").first()).toBeAttached({
    timeout: AUDIO_TIMEOUT_MS,
  });
  if (arm) {
    // A pointer passing over the demo is what readies its audio.
    await preview.dispatchEvent("pointerover");
  }
  await mountFrom(page, index + 1, count, { arm });
};

/**
 * Docs previews mount as they near the viewport, so scroll to each one until
 * every example has rendered, then return to the top. With `arm`, every demo
 * also renders its audio, so the page looks as it does once someone uses it.
 */
export const mountPreviews = async (page: Page, options: MountOptions = {}) => {
  const count = await page.locator(PREVIEW).count();
  await mountFrom(page, 0, count, options);
  if (options.arm) {
    await expect(page.getByText(PREPARING)).toHaveCount(0, {
      timeout: AUDIO_TIMEOUT_MS,
    });
    await expect(page.locator("[data-sound-pad][data-loading]")).toHaveCount(
      0,
      { timeout: AUDIO_TIMEOUT_MS }
    );
  }
  await page.evaluate(() => window.scrollTo(0, 0));
};
