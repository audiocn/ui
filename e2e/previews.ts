import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

export const PREVIEW = '[data-slot="component-preview"]';

/**
 * A mounted example: any child of the preview but its demo-audio status,
 * which every preview has from the start.
 */
export const EXAMPLE = ':scope > :not([data-slot="demo-audio-status"])';
const AUDIO_TIMEOUT_MS = 15_000;

/** Previews whose example has rendered, not just their status line. */
export const countMountedPreviews = (page: Page) =>
  page
    .locator(PREVIEW)
    .evaluateAll(
      (previews) =>
        previews.filter((preview) =>
          [...preview.children].some(
            (child) =>
              (child as HTMLElement).dataset.slot !== "demo-audio-status"
          )
        ).length
    );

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
  await expect(preview.locator(EXAMPLE).first()).toBeAttached({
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
  // Every preview has rendered its example, none was skipped.
  expect(await countMountedPreviews(page)).toBe(count);
  if (options.arm) {
    await expect(
      page.locator(`${PREVIEW}[data-demo-audio="preparing"]`)
    ).toHaveCount(0, { timeout: AUDIO_TIMEOUT_MS });
    await expect(page.locator("[data-sound-pad][data-loading]")).toHaveCount(
      0,
      { timeout: AUDIO_TIMEOUT_MS }
    );
  }
  await page.evaluate(() => window.scrollTo(0, 0));
};
