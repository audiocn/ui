import { expect, test } from "@playwright/test";

const path = "/labs/mixing-desk";
test.use({
  launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  viewport: { height: 962, width: 1650 },
});

test("enters only on request, plays, mixes and exits", async ({ page }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.location().url.includes("/_vercel/")
    ) {
      errors.push(message.text());
    }
  });
  page.on("request", (request) => {
    if (request.url().includes("/walzer/")) {
      requests.push(request.url());
    }
  });
  await page.addInitScript(() => {
    window.audioContextsMade = 0;
    window.AudioContext = class extends AudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        window.audioContextsMade += 1;
      }
    };
  });
  await page.goto(path);
  const enter = page.getByRole("button", { name: /Enter/u });
  await enter.hover();
  await enter.focus();
  expect(await page.evaluate(() => window.audioContextsMade)).toBe(0);
  expect(requests).toEqual([]);
  await enter.click();
  const canvas = page.locator("main canvas");
  await expect(canvas).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(() => canvas.evaluate((node) => Number(node.dataset.frames)), {
      timeout: 15_000,
    })
    .toBeGreaterThan(1);
  expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(
    true
  );
  expect(await page.evaluate(() => window.audioContextsMade)).toBe(1);
  expect(requests.length).toBeGreaterThan(0);
  await expect
    .poll(() => canvas.evaluate((node) => Number(node.dataset.peak)))
    .toBeGreaterThan(-55);
  const status = page.locator("[data-state=playing]");
  await expect(status).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.locator("[data-state=paused]")).toBeVisible();
  await page.keyboard.press("Home");
  const bar = page.getByTestId("bar");
  await expect(bar).toHaveText("01.1");
  await page.keyboard.press("]");
  await expect(bar).toHaveText("02.1");
  await page.keyboard.press("[");
  await expect(bar).toHaveText("01.1");
  await page.keyboard.press("Space");
  await expect(status).toBeVisible();
  // First cap at unity for each layout in this fixed viewport.
  const gains = page.locator('fieldset input[aria-label$=" volume"]');
  const count = await gains.count();
  const x =
    new Map([
      [10, 219],
      [4, 476],
      [1, 635],
    ]).get(count) ?? 0;
  await page.mouse.move(x, 475);
  await expect(page.locator("main output")).toContainText("volume");
  await page.mouse.down();
  await page.mouse.move(x - 14, 598, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => Number(await gains.first().inputValue()))
    .toBeLessThan(-5);
  await page.getByRole("button", { name: /Exit/u }).click();
  await expect(enter).toBeVisible();
  await expect(canvas).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("offers the docs mix without WebGL", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value(this: HTMLCanvasElement, ...args: unknown[]) {
        if (args[0] === "webgl2") {
          return null;
        }
        return Reflect.apply(original, this, args);
      },
    });
  });
  await page.goto(path);
  await expect(page.getByText("This desk needs WebGL 2.")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open the 2D mix set" })
  ).toHaveAttribute("href", "/docs/blocks/mix-set");
  await expect(page.getByRole("button", { name: /Enter/u })).toHaveCount(0);
});
