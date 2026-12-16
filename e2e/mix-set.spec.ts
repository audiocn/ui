import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { parseWalzerSong } from "../lib/walzer/song";
import { layoutScores } from "../lib/walzer/stems";

declare global {
  interface Window {
    audioContextsMade: number;
  }
}

const URL = "/docs/blocks/mix-set";
/** Bar 23 to the loop's end: every one of Kanal's ten tracks plays here. */
const ALL_TRACKS_FROM = 52.6;
const ALL_TRACKS_SECONDS = 2.7;
const SILENT_DB = -60;
/** Long enough for a meter's peak hold and fall to clear. */
const METER_FALL_MS = 2500;

/** Vercel Analytics' script exists only on Vercel, as in site.spec.ts. */
const fromVercel = (url: string) => url.includes("/_vercel/");

/** Counts AudioContexts and records every error the page logs. */
const watch = async (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !fromVercel(message.location().url)) {
      errors.push(message.text());
    }
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && !fromVercel(response.url())) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  const walzer: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/walzer/")) {
      walzer.push(new globalThis.URL(request.url()).pathname);
    }
  });
  await page.addInitScript(() => {
    window.audioContextsMade = 0;
    const Native = window.AudioContext;
    window.AudioContext = class extends Native {
      constructor(options?: AudioContextOptions) {
        super(options);
        window.audioContextsMade += 1;
      }
    };
  });
  return { errors, walzer };
};

const openMixSet = async (page: Page) => {
  await page.goto(URL);
  const block = page.locator('[data-slot="mix-set"]');
  await block.scrollIntoViewIfNeeded();
  await expect(block.getByRole("button", { name: "Play" })).toBeVisible();
  return block;
};

/** Presses Play, waits for sound, and jumps to `seconds`. */
const playFrom = async (block: Locator, seconds: number) => {
  await block.getByRole("button", { name: "Play" }).click();
  await expect(block.getByRole("button", { name: "Pause" })).toBeVisible({
    timeout: 30_000,
  });
  await block
    .getByRole("slider", { name: "Song position" })
    .evaluate((input, to) => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, String(to));
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, seconds);
};

/** The titles of the strips on screen, in order, without the master. */
const stripTitles = (block: Locator) =>
  block.locator('[role="meter"]').evaluateAll((meters) =>
    meters
      .map((meter) => meter.getAttribute("aria-label") ?? "")
      .filter((label) => label !== "Master level")
      .map((label) => label.replace(/ level$/u, ""))
  );

/** The highest reading each visible meter shows over `ms`. */
const samplePeaks = async (page: Page, block: Locator, ms: number) => {
  const peaks = new Map<string, number>();
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    // oxlint-disable-next-line no-await-in-loop
    const levels = await block
      .locator('[role="meter"]')
      .evaluateAll((elements) =>
        elements.map((element) => [
          element.getAttribute("aria-label") ?? "",
          Number(element.getAttribute("aria-valuenow")),
        ])
      );
    for (const [label, db] of levels as [string, number][]) {
      peaks.set(label, Math.max(peaks.get(label) ?? SILENT_DB, db));
    }
    // oxlint-disable-next-line no-await-in-loop
    await page.waitForTimeout(100);
  }
  return peaks;
};

test("the mix set fits a phone without sideways scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 360 });
  const block = await openMixSet(page);
  await expect(block.getByRole("button", { name: "Play" })).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the mix set loads no audio until Play", async ({ page }) => {
  const { errors, walzer } = await watch(page);
  const block = await openMixSet(page);
  await block.hover();
  await block.getByRole("slider", { name: "Sub volume" }).focus();
  await page.waitForTimeout(500);
  expect(walzer).toEqual([]);
  expect(await page.evaluate(() => window.audioContextsMade)).toBe(0);

  await block.getByRole("button", { name: "Play" }).click();
  await expect(block.getByRole("button", { name: "Pause" })).toBeVisible({
    timeout: 30_000,
  });
  expect(walzer).toEqual(
    expect.arrayContaining([
      "/walzer/songs/kanal-fable.json",
      "/walzer/engine/music-engine.wasm",
      "/walzer/audio/sp-bd-808.flac",
    ])
  );
  expect(await page.evaluate(() => window.audioContextsMade)).toBe(1);
  expect(errors).toEqual([]);
});

test("every mix set control is reachable by keyboard", async ({ page }) => {
  const { errors } = await watch(page);
  const block = await openMixSet(page);
  await block.getByRole("button", { name: "Play" }).focus();
  const reached = new Set<string>();
  // Tab walks the controls in order, one key press at a time.
  for (let step = 0; step < 80; step += 1) {
    // oxlint-disable-next-line no-await-in-loop
    const name = await page.evaluate(() => {
      const active = document.activeElement;
      if (!active?.closest('[data-slot="mix-set"]')) {
        return null;
      }
      const labelledBy = active
        .getAttribute("aria-labelledby")
        ?.split(" ")
        .map((id) =>
          document.querySelector(`#${CSS.escape(id)}`)?.textContent?.trim()
        )
        .join(" ");
      return (
        active.getAttribute("aria-label") ??
        labelledBy ??
        active.textContent?.trim() ??
        active.tagName
      );
    });
    if (name === null) {
      break;
    }
    reached.add(name);
    // oxlint-disable-next-line no-await-in-loop
    await page.keyboard.press("Tab");
  }
  for (const name of [
    "Play",
    "Back to start",
    "Song position",
    "Reset mix",
    "Sub volume",
    "Sub pan",
    "Mute Sub",
    "Solo Sub",
    "Intensity",
    "Lead volume",
    "Lead pan",
    "Solo Lead",
    "Master volume",
    "Mute master",
  ]) {
    expect(reached, name).toContain(name);
  }
  // Space plays from a fader and pauses again; the block owns the key.
  await block.getByRole("slider", { name: "Sub volume" }).focus();
  await page.keyboard.press("Space");
  await expect(block.getByRole("button", { name: "Pause" })).toBeVisible({
    timeout: 30_000,
  });
  // A busy machine may get layer strips instead, so carry on from the first strip
  // on screen now.
  const [first] = await stripTitles(block);
  const fader = block.getByRole("slider", { name: `${first} volume` });
  await fader.focus();
  await page.keyboard.press("Space");
  await expect(block.getByRole("button", { name: "Play" })).toBeVisible();
  // Home belongs to the focused fader: it moves the fader to silence (its
  // position, 0 to 1, reads 0) and leaves the song where it is.
  await expect(fader).toHaveAttribute("aria-valuenow", "0.75");
  await page.keyboard.press("Home");
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  expect(errors).toEqual([]);
});

test.describe("with real audio", () => {
  // Wide enough that the console scrolls in two steps.
  test.use({ viewport: { height: 1100, width: 2400 } });

  test("every strip's meter shows the music it plays", async ({ page }) => {
    const { errors } = await watch(page);
    const block = await openMixSet(page);
    await block.getByRole("button", { name: "Play" }).click();
    await expect(block.getByRole("button", { name: "Pause" })).toBeVisible({
      timeout: 30_000,
    });
    const position = block.getByRole("slider", { name: "Song position" });
    const channels = block.locator('[data-slot="mixer-channels"]');
    const meters = block.locator('[role="meter"]');
    const peaks = new Map<string, number>();
    // The console scrolls inside the docs column, and offscreen meters pause, so
    // read it twice: scrolled to the start, then to the end.
    for (const scroll of ["start", "end"] as const) {
      // oxlint-disable-next-line no-await-in-loop
      await channels.evaluate((element, to) => {
        element.scrollLeft = to === "start" ? 0 : element.scrollWidth;
      }, scroll);
      // oxlint-disable-next-line no-await-in-loop
      await position.evaluate((input, seconds) => {
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value"
        )?.set;
        setter?.call(input, String(seconds));
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }, ALL_TRACKS_FROM);
      const deadline = Date.now() + ALL_TRACKS_SECONDS * 1000;
      // Poll the meters while the music plays, one reading at a time.
      while (Date.now() < deadline) {
        // oxlint-disable-next-line no-await-in-loop
        const levels = await meters.evaluateAll((elements) =>
          elements.map((element) => [
            element.getAttribute("aria-label") ?? "",
            Number(element.getAttribute("aria-valuenow")),
          ])
        );
        for (const [label, db] of levels as [string, number][]) {
          peaks.set(label, Math.max(peaks.get(label) ?? SILENT_DB, db));
        }
        // oxlint-disable-next-line no-await-in-loop
        await page.waitForTimeout(100);
      }
    }
    const layout =
      (await block.locator('[data-slot="lcd-display"]').textContent()) ?? "";
    test.info().annotations.push({
      description: `${layout.replaceAll(/\s+/gu, " ")} · ${JSON.stringify(Object.fromEntries(peaks))}`,
      type: "meters",
    });
    expect(peaks.size).toBeGreaterThan(1);
    for (const [label, db] of peaks) {
      expect(db, label).toBeGreaterThan(SILENT_DB + 10);
    }
    expect(errors).toEqual([]);
  });

  // The block picks its layout from this machine's speed, so a busy machine can get
  // four layer strips instead of ten: these tests use whichever strips it shows.
  test("muting a strip flattens its meter while the others play", async ({
    page,
  }) => {
    const { errors } = await watch(page);
    const block = await openMixSet(page);
    await playFrom(block, ALL_TRACKS_FROM);
    const [first, ...others] = await stripTitles(block);
    await block.getByRole("button", { name: `Mute ${first}` }).click();
    // Let the meter fall past its hold before reading.
    await page.waitForTimeout(METER_FALL_MS);
    const peaks = await samplePeaks(page, block, 1200);
    expect(peaks.get(`${first} level`)).toBeLessThanOrEqual(SILENT_DB + 1);
    if (others.length > 0) {
      const loudest = Math.max(
        ...others.map((title) => peaks.get(`${title} level`) ?? SILENT_DB)
      );
      expect(loudest).toBeGreaterThan(SILENT_DB + 10);
    }
    expect(errors).toEqual([]);
  });

  test("soloing a strip silences and dims the others", async ({ page }) => {
    const { errors } = await watch(page);
    const block = await openMixSet(page);
    await playFrom(block, ALL_TRACKS_FROM);
    const [first, ...others] = await stripTitles(block);
    test.skip(others.length === 0, "One strip: nothing else to silence.");
    await block.getByRole("button", { name: `Solo ${first}` }).click();
    await page.waitForTimeout(METER_FALL_MS);
    const peaks = await samplePeaks(page, block, 1200);
    expect(peaks.get(`${first} level`)).toBeGreaterThan(SILENT_DB + 10);
    for (const title of others) {
      expect(peaks.get(`${title} level`), title).toBeLessThanOrEqual(
        SILENT_DB + 1
      );
    }
    await expect(
      block.getByRole("group", { exact: true, name: others[0] })
    ).toHaveAttribute("data-dimmed", "");
    expect(errors).toEqual([]);
  });

  test("the stems sum to the single mix, sample for sample", async ({
    page,
  }) => {
    const song = parseWalzerSong(
      JSON.parse(
        readFileSync(
          path.join(process.cwd(), "public/walzer/songs/kanal-fable.json"),
          "utf-8"
        )
      )
    );
    const encode = (layout: "stems" | "mix") =>
      layoutScores(song, layout).map((score) => JSON.stringify(score));
    await page.goto(URL);
    const result = await page.evaluate(
      async ({ from, mix, samples, seconds, stems }) => {
        const rate = 48_000;
        const response = await fetch("/walzer/engine/music-engine.wasm");
        const engine = await WebAssembly.compile(await response.arrayBuffer());
        const decoded = await Promise.all(
          samples.map(async (sample) => {
            const file = await fetch(`/walzer/${sample.file}`);
            const bytes = await file.arrayBuffer();
            const buffer = await new OfflineAudioContext(
              sample.channels,
              sample.frames,
              sample.sampleRate
            ).decodeAudioData(bytes);
            return {
              data: Float32Array.from(buffer.getChannelData(0)),
              id: sample.id,
              ...(buffer.numberOfChannels > 1
                ? { right: Float32Array.from(buffer.getChannelData(1)) }
                : {}),
              sampleRate: buffer.sampleRate,
            };
          })
        );
        const render = async (scores: string[], layout: string) => {
          const outputs = scores.length;
          const context = new OfflineAudioContext(
            2 * outputs,
            Math.round(seconds * rate),
            rate
          );
          await context.audioWorklet.addModule(
            "/walzer/engine/stems-worklet.js"
          );
          const node = new AudioWorkletNode(context, "walzer-stems", {
            numberOfInputs: 0,
            numberOfOutputs: outputs,
            outputChannelCount: Array.from({ length: outputs }, () => 2),
          });
          const ready = Promise.withResolvers<boolean>();
          node.port.addEventListener("message", ({ data }) => {
            if (data.type === "ready") {
              ready.resolve(true);
            } else if (data.type === "error") {
              ready.reject(new Error(data.message));
            }
          });
          node.port.start();
          /** The worklet's port has no target origin, unlike a window. */
          const send = (message: Record<string, unknown>) => {
            // oxlint-disable-next-line unicorn/require-post-message-target-origin
            node.port.postMessage(message);
          };
          const encoder = new TextEncoder();
          send({
            budget: 1,
            calibrateFrom: 0,
            calibrateSeconds: 0,
            intensity: 0.7,
            layout,
            layouts: { [layout]: scores.map((score) => encoder.encode(score)) },
            module: engine,
            order: [layout],
            samples: decoded.map((sample) => ({
              ...sample,
              data: Float32Array.from(sample.data),
              right: sample.right && Float32Array.from(sample.right),
            })),
            type: "load",
          });
          await ready.promise;
          context.destination.channelCount = 2 * outputs;
          context.destination.channelCountMode = "explicit";
          context.destination.channelInterpretation = "discrete";
          const merger = context.createChannelMerger(2 * outputs);
          merger.connect(context.destination);
          for (let index = 0; index < outputs; index += 1) {
            const split = context.createChannelSplitter(2);
            node.connect(split, index, 0);
            split.connect(merger, 0, 2 * index);
            split.connect(merger, 1, 2 * index + 1);
          }
          // Play, then seek: the seek's position report says the worklet has taken
          // both, so the render starts on the target.
          const sought = Promise.withResolvers<boolean>();
          node.port.addEventListener("message", ({ data }) => {
            if (data.type === "position") {
              sought.resolve(true);
            }
          });
          send({ type: "play" });
          send({ seconds: from, type: "seek" });
          await sought.promise;
          const buffer = await context.startRendering();
          return Array.from({ length: 2 * outputs }, (_, channel) =>
            buffer.getChannelData(channel)
          );
        };
        const stemChannels = await render(stems, "stems");
        const [mixLeft, mixRight] = await render(mix, "mix");
        let signal = 0;
        let residual = 0;
        const stemEnergy: number[] = [];
        for (let stem = 0; stem < stemChannels.length / 2; stem += 1) {
          let energy = 0;
          for (const channel of [2 * stem, 2 * stem + 1]) {
            for (const value of stemChannels[channel]) {
              energy += value * value;
            }
          }
          stemEnergy.push(energy);
        }
        for (const [side, mixChannel] of [mixLeft, mixRight].entries()) {
          for (let frame = 0; frame < mixChannel.length; frame += 1) {
            let sum = 0;
            for (let stem = side; stem < stemChannels.length; stem += 2) {
              sum += stemChannels[stem][frame];
            }
            signal += mixChannel[frame] ** 2;
            residual += (sum - mixChannel[frame]) ** 2;
          }
        }
        return {
          residualDb: 10 * Math.log10(residual / signal),
          stemDb: stemEnergy.map((energy) =>
            energy > 0
              ? 10 * Math.log10(energy / (2 * mixLeft.length))
              : Number.NEGATIVE_INFINITY
          ),
        };
      },
      {
        from: ALL_TRACKS_FROM,
        mix: encode("mix"),
        samples: song.samples,
        seconds: ALL_TRACKS_SECONDS,
        stems: encode("stems"),
      }
    );
    test.info().annotations.push({
      description: JSON.stringify(result),
      type: "null test",
    });
    expect(result.stemDb).toHaveLength(10);
    for (const [index, db] of result.stemDb.entries()) {
      expect(db, song.tracks[index].name).toBeGreaterThan(-50);
    }
    expect(result.residualDb).toBeLessThan(-100);
  });
});
