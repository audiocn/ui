import { expect, test } from "@playwright/test";

import { countMountedPreviews, mountPreviews, PREVIEW } from "./previews";

test("mountPreviews renders every example before it returns", async ({
  page,
}) => {
  // Ten previews, most of them below the fold.
  await page.goto("/docs/components/level-meter");
  const total = await page.locator(PREVIEW).count();
  expect(total).toBeGreaterThan(5);
  await mountPreviews(page);
  expect(await countMountedPreviews(page)).toBe(total);
});
