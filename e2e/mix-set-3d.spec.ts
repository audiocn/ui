import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { PerspectiveCamera, Vector3 } from "three";

import { view } from "../app/labs/mixing-desk/camera";
import {
  bay,
  dialY,
  low,
  pitch,
  stripX,
  travel,
  switchY,
} from "../app/labs/mixing-desk/print";

declare global {
  interface Window {
    deskSignal: () => number;
    deskDisposed: boolean;
    deskMeter: number;
  }
}

// Project the actual layout, including the 4- and 1-strip fallbacks.
const deskPoints = async (page: Page) => {
  const bounds = await page.locator("main canvas").boundingBox();
  if (!bounds) {
    throw new Error("Missing desk");
  }
  const { x: left, y: top, width, height } = bounds;
  const span = (await page.locator("fieldset").count()) * pitch + 4.35;
  const camera = new PerspectiveCamera(31, width / height, 0.1, 100);
  const lens = view(camera, span, () => {});
  lens.resize({ height, left, top, width });
  lens.animate(0, true, false);
  const at = (x: number, y: number, z: number): [number, number] => {
    const point = new Vector3(x, y, z).project(camera);
    return [
      left + ((point.x + 1) * width) / 2,
      top + ((1 - point.y) * height) / 2,
    ];
  };
  const strip = stripX(span, 0);
  return {
    gain: at(strip - 0.025, low + travel * 0.75, 0.25),
    intensity: at(bay(span) - 0.71, 0.29, 0.38),
    mute: at(bay(span) + 1.04, switchY, 0.2),
    pan: at(strip, dialY, 0.38),
    play: at(bay(span) - 0.267, -1.309, 0.2),
    seek: at(bay(span) - 0.71, -3.12, 0.02),
  };
};

const path = "/labs/mixing-desk";
test.use({
  deviceScaleFactor: 0.6,
  hasTouch: true,
  launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  reducedMotion: "reduce",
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
    window.deskDisposed = false;
    window.deskMeter = 0;
    // Observe the actual LED uniforms and speaker signal without production probes.
    const levels = new WeakSet<WebGLUniformLocation>();
    const gl = WebGL2RenderingContext.prototype;
    gl.getUniformLocation = new Proxy(gl.getUniformLocation, {
      apply(fn, context, args) {
        const location = Reflect.apply(fn, context, args);
        if (location && args[1] === "levels") {
          levels.add(location);
        }
        return location;
      },
    });
    gl.uniform2fv = new Proxy(gl.uniform2fv, {
      apply(fn, context, args) {
        if (levels.has(args[0])) {
          window.deskMeter = Math.max(window.deskMeter, args[1][0], args[1][1]);
        }
        return Reflect.apply(fn, context, args);
      },
    });
    AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, {
      apply(fn, node, args) {
        if (args[0] instanceof AudioDestinationNode) {
          const meter = new AnalyserNode(node.context);
          Reflect.apply(fn, node, [meter]);
          const samples = new Float32Array(meter.fftSize);
          window.deskSignal = () => {
            meter.getFloatTimeDomainData(samples);
            return Math.max(...samples);
          };
        }
        return Reflect.apply(fn, node, args);
      },
    });
    MessagePort.prototype.postMessage = new Proxy(
      MessagePort.prototype.postMessage,
      {
        apply(fn, port, args) {
          if (args[0]?.type === "dispose") {
            window.deskDisposed = true;
          }
          return Reflect.apply(fn, port, args);
        },
      }
    );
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
  await expect(canvas).toHaveAttribute("aria-busy", "false", {
    timeout: 20_000,
  });
  expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(
    true
  );
  expect(await page.evaluate(() => window.audioContextsMade)).toBe(1);
  expect(requests.length).toBeGreaterThan(0);
  await expect
    .poll(() => page.evaluate(() => window.deskMeter))
    .toBeGreaterThan(0.1);
  const signal = () => page.evaluate(() => window.deskSignal());
  await expect.poll(signal).toBeGreaterThan(0.001);
  const points = await deskPoints(page);
  await page.mouse.click(...points.mute);
  await expect.poll(signal).toBeLessThan(0.0001);
  await page.mouse.click(...points.mute);
  await expect.poll(signal).toBeGreaterThan(0.001);
  const status = page.locator("[data-state=playing]");
  await expect(status).toBeVisible();
  const bar = page.getByTestId("bar");
  await expect(bar).not.toHaveText("01.1");
  await page.keyboard.press("Space");
  await expect(page.locator("[data-state=paused]")).toBeVisible();
  await page.keyboard.press("Home");
  await expect(bar).toHaveText("01.1");
  await page.keyboard.press("]");
  await expect(bar).toHaveText("02.1");
  await page.keyboard.press("[");
  await expect(bar).toHaveText("01.1");
  await page.mouse.click(...points.seek);
  await expect(bar).not.toHaveText("01.1");
  await page.keyboard.press("Home");
  await page.keyboard.press("]");
  await expect(bar).toHaveText("02.1");

  const gain = page.locator('fieldset input[aria-label$=" volume"]').first();
  const output = page.locator("main output");
  const [x, y] = points.gain;
  await page.mouse.move(x, y);
  await expect(output).toContainText("volume");
  await page.mouse.down();
  await page.mouse.move(x, y + 98);
  await expect
    .poll(async () => Number(await gain.inputValue()))
    .toBeLessThan(-5);
  await expect(output).toContainText(
    (await gain.getAttribute("aria-valuetext")) ?? "missing"
  );
  await page.mouse.up();
  const level = Number(await gain.inputValue());
  await page.mouse.down();
  await page.mouse.move(x, y + 134);
  await page.mouse.up();
  await expect
    .poll(async () => Number(await gain.inputValue()))
    .toBeLessThan(level);
  const saved = await gain.inputValue();

  const pan = page.locator('fieldset input[aria-label$=" pan"]').first();
  const [px, py] = points.pan;
  await page.mouse.move(px, py);
  await page.mouse.down();
  await page.mouse.move(px, py - 40);
  await page.mouse.up();
  await expect(pan).toHaveValue("0.5");
  await page.mouse.dblclick(px, py);
  await expect(pan).toHaveValue("0");
  await page.mouse.click(...points.play);
  await expect(status).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator("summary")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(gain).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(gain).toBeHidden();
  await page.keyboard.press("Escape");
  await expect
    .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(false);
  await expect(gain).toHaveValue(saved);
  await expect(status).toBeVisible();
  expect(await page.evaluate(() => window.deskDisposed)).toBe(false);
  await page.getByRole("button", { name: /Exit/u }).click();
  await expect(enter).toBeVisible();
  await expect(canvas).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.deskDisposed)).toBe(true);
  expect(errors).toEqual([]);
});

test("recovers graphics in the same mix and leaves fullscreen before docs", async ({
  page,
}) => {
  await page.goto("/mix-set-3d");
  await expect(page).toHaveURL(path);
  await page.getByRole("button", { name: /Enter/u }).click();
  const canvas = page.locator("main canvas");
  await expect(canvas).toHaveAttribute("aria-busy", "false", {
    timeout: 25_000,
  });
  await page.keyboard.press("Home");
  await expect(page.locator("[data-state=paused]")).toBeVisible();
  const points = await deskPoints(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number[]) =>
    cdp.send("Input.dispatchTouchEvent", {
      touchPoints: x.map((clientX, id) => ({ id, x: clientX, y: 490 })),
      type,
    });
  await touch("touchStart", [515, 1135]);
  await touch("touchMove", [710, 940]);
  await touch("touchEnd", []);
  const output = page.locator("main output");
  await page.mouse.move(...points.play);
  await expect(output).not.toContainText("Play");
  await page.getByRole("button", { name: "Fit" }).tap();
  await page.mouse.move(...points.intensity);
  await expect(output).toContainText("Intensity");
  await page.mouse.move(...points.play);
  await expect(output).toHaveText("Play");
  await canvas.evaluate((node: HTMLCanvasElement) =>
    node.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext()
  );
  const fit = page.getByRole("button", { name: "Fit" });
  await expect(page.getByText("Graphics interrupted")).toBeVisible();
  await expect(fit).toHaveCount(0);
  await expect(output).toHaveCount(0);
  await page.getByRole("button", { name: "Retry graphics" }).click();
  await expect(canvas).toHaveAttribute("aria-busy", "false", {
    timeout: 20_000,
  });
  await expect(fit).toBeVisible();
  await expect(page.locator("[data-state=paused]")).toBeVisible();
  await page.getByRole("link", { name: /2D mix set/u }).click();
  await expect(page).toHaveURL("/docs/blocks/mix-set");
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
});

test("shows no pan or zoom controls when the song fails to load", async ({
  page,
}) => {
  await page.route("**/walzer/**", (route) => route.abort());
  await page.goto(path);
  await page.getByRole("button", { name: /Enter/u }).click();
  await expect(page.locator("[data-state=error]")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator("main canvas")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Fit" })).toHaveCount(0);
  await expect(page.locator("main output")).toHaveCount(0);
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
