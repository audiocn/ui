import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const SAMPLE_MS = 1500;
const SAMPLE_EVERY_MS = 50;
/** Sub-pixel rounding is fine; a character of drift is not. */
const TOLERANCE_PX = 0.5;

interface SamplerWindow {
  widthSampler: { timer: number; widths: Set<number>[] };
}

test("level meters keep their width while the level moves", async ({
  page,
}) => {
  await page.goto("/docs/components/level-meter");
  const preview = page.locator('[data-slot="component-preview"]').first();
  await expect(preview.getByRole("meter").first()).toBeVisible();
  await preview.evaluate((element, every) => {
    const parts = [
      ...element.querySelectorAll<HTMLElement>(
        '[data-slot="level-meter-channels"], [data-slot="db-readout"]'
      ),
    ];
    const widths = parts.map(() => new Set<number>());
    const timer = window.setInterval(() => {
      for (const [index, part] of parts.entries()) {
        widths[index]?.add(Math.round(part.getBoundingClientRect().width));
      }
    }, every);
    Object.assign(window, { widthSampler: { timer, widths } });
  }, SAMPLE_EVERY_MS);
  await page.waitForTimeout(SAMPLE_MS);
  const drift = await page.evaluate(() => {
    const { timer, widths } = (window as unknown as SamplerWindow).widthSampler;
    window.clearInterval(timer);
    return Math.max(
      ...widths.map((set) => Math.max(...set) - Math.min(...set))
    );
  });
  expect(drift).toBeLessThanOrEqual(TOLERANCE_PX);
});

test("fader values keep their width across the whole range", async ({
  page,
}) => {
  await page.goto("/docs/components/fader#console-faders");
  const preview = page.locator('[data-slot="component-preview"]').nth(1);
  await preview.scrollIntoViewIfNeeded();
  // The example mounts as it nears the viewport.
  await expect(preview.getByRole("slider").first()).toBeVisible();
  const layout = () =>
    preview.evaluate((element) =>
      [
        ...element.querySelectorAll<HTMLElement>(
          '[data-slot="fader"], [data-slot="fader-value"]'
        ),
      ]
        .map((part) => {
          const rect = part.getBoundingClientRect();
          return `${Math.round(rect.left)}:${Math.round(rect.width)}`;
        })
        .join(" ")
    );
  const before = await layout();
  const slider = preview.getByRole("slider").first();
  await slider.focus();
  // Presses run in order, each followed by a layout snapshot.
  const pressAll = async (keys: string[]): Promise<string[]> => {
    const [key, ...rest] = keys;
    if (!key) {
      return [];
    }
    await slider.press(key);
    const snapshot = await layout();
    return [snapshot, ...(await pressAll(rest))];
  };
  const snapshots = await pressAll([
    "Home",
    "PageUp",
    "PageUp",
    "End",
    "PageDown",
  ]);
  expect(new Set(snapshots)).toEqual(new Set([before]));
});

for (const direction of ["Vertical", "Horizontal"] as const) {
  test(`knobs drag in the ${direction.toLowerCase()} direction, finer with Shift`, async ({
    page,
  }) => {
    await page.goto("/docs/components/knob#drag-directions");
    const dial = page.getByRole("slider", { exact: true, name: direction });
    await dial.scrollIntoViewIfNeeded();
    const box = await dial.boundingBox();
    if (!box) {
      throw new Error("The knob is not visible.");
    }
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const along = (pixels: number) =>
      direction === "Vertical"
        ? ([x, y - pixels] as const)
        : ([x + pixels, y] as const);

    await expect(dial).toHaveAttribute("aria-valuenow", "0");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.keyboard.down("Shift");
    await page.mouse.move(...along(50), { steps: 8 });
    // 50 of 200 pixels over 48 dB is 12 dB, or 1.2 dB with Shift.
    await expect(dial).toHaveAttribute("aria-valuenow", "1.2");
    await page.keyboard.up("Shift");
    await expect(dial).toHaveAttribute("aria-valuenow", "1.2");
    await page.mouse.move(...along(95), { steps: 8 });
    await expect(dial).toHaveAttribute("aria-valuenow", "12");
    await page.mouse.move(...along(45), { steps: 8 });
    await expect(dial).toHaveAttribute("aria-valuenow", "0");
    await page.mouse.up();
  });
}

test("knobs turn when circled, finer with Shift", async ({ page }) => {
  await page.goto("/docs/components/knob#drag-directions");
  const dial = page.getByRole("slider", { exact: true, name: "Circular" });
  await dial.scrollIntoViewIfNeeded();
  const box = await dial.boundingBox();
  if (!box) {
    throw new Error("The knob is not visible.");
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const radius = box.width * 0.4;
  /** A point on the dial, clockwise in degrees from 12 o'clock. */
  const around = (degrees: number) => {
    const radians = (degrees * Math.PI) / 180;
    return [
      x + radius * Math.sin(radians),
      y - radius * Math.cos(radians),
    ] as const;
  };

  await page.mouse.move(...around(90));
  await page.mouse.down();
  await page.keyboard.down("Shift");
  await page.mouse.move(...around(157.5), { steps: 8 });
  // A quarter of the 270° arc over 48 dB is 12 dB, and a tenth with Shift.
  await expect(dial).toHaveAttribute("aria-valuenow", "1.2");
  await page.keyboard.up("Shift");
  // A third of the arc is 16 dB more, across the gap at the bottom.
  await page.mouse.move(...around(247.5), { steps: 8 });
  await expect(dial).toHaveAttribute("aria-valuenow", "17");
  await page.mouse.move(...around(157.5), { steps: 8 });
  await expect(dial).toHaveAttribute("aria-valuenow", "1");
  await page.mouse.up();
});

test("knobs ignore drags from the corners of their box", async ({ page }) => {
  await page.goto("/docs/components/knob#drag-directions");
  const dial = page.getByRole("slider", { exact: true, name: "Vertical" });
  await dial.scrollIntoViewIfNeeded();
  const box = await dial.boundingBox();
  if (!box) {
    throw new Error("The knob is not visible.");
  }
  const drag = async (x: number, y: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 50, { steps: 8 });
    await page.mouse.up();
  };

  const left = box.x + 2;
  const right = box.x + box.width - 2;
  const top = box.y + 2;
  const bottom = box.y + box.height - 2;
  const expectIgnored = async (x: number, y: number) => {
    await drag(x, y);
    await expect(dial).not.toBeFocused();
    await expect(dial).toHaveAttribute("aria-valuenow", "0");
  };

  await expectIgnored(left, top);
  await expectIgnored(right, top);
  await expectIgnored(left, bottom);
  await expectIgnored(right, bottom);
  await drag(box.x + box.width / 2, bottom);
  await expect(dial).toHaveAttribute("aria-valuenow", "12");
});

test("knobs reset with Alt+click and take typed values", async ({ page }) => {
  await page.goto("/docs/components/knob");
  const preview = page.locator('[data-slot="component-preview"]').first();
  const dial = preview.getByRole("slider", { exact: true, name: "Gain" });
  await dial.press("ArrowUp");
  await expect(dial).toHaveAttribute("aria-valuenow", "1");
  await dial.click({ modifiers: ["Alt"] });
  await expect(dial).toHaveAttribute("aria-valuenow", "0");

  await preview.locator('[data-slot="knob-value"]').first().dblclick();
  const input = preview.getByRole("textbox", { name: "Value" });
  await input.fill("-6");
  await input.press("Enter");
  await expect(dial).toHaveAttribute("aria-valuenow", "-6");
  await expect(dial).toBeFocused();

  await preview.getByText("Pan", { exact: true }).dblclick();
  await preview.getByRole("textbox", { name: "Value" }).fill("L40");
  await page.keyboard.press("Enter");
  await expect(preview.getByRole("slider").nth(1)).toHaveAttribute(
    "aria-valuetext",
    "L40"
  );
});

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** The vertical knob, with the mouse over its centre. */
const verticalKnob = async (page: Page) => {
  await page.goto("/docs/components/knob#drag-directions");
  const dial = page.getByRole("slider", { exact: true, name: "Vertical" });
  await dial.scrollIntoViewIfNeeded();
  const box = await dial.boundingBox();
  if (!box) {
    throw new Error("The knob is not visible.");
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  return dial;
};

test("a focused knob steps once per wheel notch, without scrolling", async ({
  page,
}) => {
  const dial = await verticalKnob(page);
  await dial.focus();
  const before = await scrollY(page);
  await page.mouse.wheel(0, -100);
  await expect(dial).toHaveAttribute("aria-valuenow", "1");
  await page.mouse.wheel(0, -100);
  await expect(dial).toHaveAttribute("aria-valuenow", "2");
  expect(await scrollY(page)).toBe(before);
});

test("a focused knob stops early in a dense decaying wheel stream", async ({
  page,
}) => {
  const dial = await verticalKnob(page);
  await dial.focus();
  // A swipe up, then its momentum: 369 px, or 12 steps of 30 px unfiltered.
  const deltas = [
    4, 12, 24, 36, 40, 38, 35, 31, 27, 23, 19, 16, 13, 11, 9, 7, 6, 5, 4, 3, 2,
    2, 1, 1,
  ].map((delta) => -delta);
  await dial.evaluate((element, stream) => {
    const start = performance.now();
    for (const [index, deltaY] of stream.entries()) {
      const event = new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        deltaY,
      });
      // 8 ms apart, like a trackpad, whatever the test machine's timers do.
      Object.defineProperty(event, "timeStamp", { value: start + index * 8 });
      element.dispatchEvent(event);
    }
  }, deltas);
  const turned = () => dial.getAttribute("aria-valuenow").then(Number);
  await expect.poll(turned).toBeGreaterThanOrEqual(3);
  expect(await turned()).toBeLessThanOrEqual(5);
});

test("an unfocused knob lets the wheel scroll the page", async ({ page }) => {
  const dial = await verticalKnob(page);
  await expect(dial).not.toBeFocused();
  const before = await scrollY(page);
  await page.mouse.wheel(0, 100);
  await expect.poll(() => scrollY(page)).toBeGreaterThan(before);
  await expect(dial).toHaveAttribute("aria-valuenow", "0");
});
