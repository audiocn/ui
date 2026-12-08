import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { PREVIEW } from "./previews";

declare global {
  interface Window {
    demoAudioPlays: {
      kind: "buffer" | "media";
      size: number;
      length?: number;
    }[];
    demoAudioRenders: number;
    preparingShown: boolean;
  }
}

/** Every docs demo whose audio is synthesised, and the control that starts it. */
const DEMOS = [
  { index: 0, name: "Play", url: "/docs/components/audio-player" },
  { index: 1, name: "Play", url: "/docs/components/audio-player" },
  { index: 0, name: "Play", url: "/docs/blocks/music-player" },
  { index: 1, name: "Play", url: "/docs/blocks/music-player" },
  { index: 0, name: /^Airhorn/u, url: "/docs/blocks/soundboard" },
  { index: 0, name: /^Airhorn/u, url: "/docs/components/sound-pad" },
  { index: 1, name: /^Airhorn/u, url: "/docs/components/sound-pad" },
  { index: 0, name: "Play music", url: "/docs/blocks/system-audio-mixer" },
  { index: 1, name: "Play music", url: "/docs/blocks/system-audio-mixer" },
  { index: 0, name: "Play", url: "/docs/components/waveform" },
] as const;

/** Real demo tracks are 44.1 kHz; their silent stand-ins are 8 kHz. */
const REAL_TRACK_BYTES = 600_000;
const AUDIO_TIMEOUT_MS = 15_000;
const MAX_TABS = 40;

/**
 * Records what the page plays, and whether the preview said it was preparing.
 * With `stallIdle`, idle callbacks never run and no render can finish before
 * the first press or tap, so every action here arrives before the audio is
 * ready: the case the preview has to hold and replay.
 */
const instrument = async (
  page: Page,
  { stallIdle }: { stallIdle: boolean }
) => {
  await page.addInitScript((stall) => {
    window.demoAudioPlays = [];
    window.demoAudioRenders = 0;
    window.preparingShown = false;
    if (stall) {
      window.requestIdleCallback = () => 0;
      window.cancelIdleCallback = () => {
        // Nothing was scheduled.
      };
    }
    const { play: originalPlay } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function play() {
      const { src } = this;
      fetch(src)
        .then((response) => response.blob())
        .then((blob) => {
          window.demoAudioPlays.push({ kind: "media", size: blob.size });
        })
        .catch(() => {
          // Not a blob URL.
        });
      return originalPlay.call(this);
    };
    const Offline = window.OfflineAudioContext;
    const { start: originalStart } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function start(
      ...args: Parameters<AudioBufferSourceNode["start"]>
    ) {
      // Sources inside the offline renders are the synthesis, not playback.
      if (!(this.context instanceof Offline)) {
        // Audible: the real sound, not its silent stand-in.
        const samples = this.buffer?.getChannelData(0) ?? new Float32Array();
        window.demoAudioPlays.push({
          kind: "buffer",
          length: samples.length,
          size: samples.some((sample) => sample !== 0) ? 1 : 0,
        });
      }
      return originalStart.apply(this, args);
    };
    const { startRendering: originalStartRendering } = Offline.prototype;
    // oxlint-disable-next-line promise/avoid-new
    const firstAction = new Promise<void>((resolve) => {
      for (const type of ["keydown", "pointerdown"]) {
        window.addEventListener(
          type,
          (event) => {
            const { key } = event as KeyboardEvent;
            // Any press or key but moving focus.
            if (type === "pointerdown" || !["Shift", "Tab"].includes(key)) {
              resolve();
            }
          },
          true
        );
      }
    });
    Offline.prototype.startRendering = async function startRendering() {
      window.demoAudioRenders += 1;
      if (stall) {
        await firstAction;
      }
      return await originalStartRendering.call(this);
    };
    new MutationObserver(() => {
      if (
        document
          .querySelector('[data-slot="demo-audio-status"]:not(:empty)')
          ?.textContent?.includes("Preparing audio")
      ) {
        window.preparingShown = true;
      }
    }).observe(document, {
      characterData: true,
      childList: true,
      subtree: true,
    });
  }, stallIdle);
};

/** Real audio played: a full-rate track, or a sound that isn't silent. */
const playedRealAudio = (page: Page) =>
  page.evaluate(
    (realTrackBytes) =>
      window.demoAudioPlays.some(({ kind, size }) =>
        kind === "media" ? size > realTrackBytes : size > 0
      ),
    REAL_TRACK_BYTES
  );

const tabTo = async (page: Page, target: Locator, left: number) => {
  if (await target.evaluate((element) => element === document.activeElement)) {
    return;
  }
  expect(left, "the demo's control is reachable with Tab").toBeGreaterThan(0);
  await page.keyboard.press("Tab");
  await tabTo(page, target, left - 1);
};

const previewOf = (page: Page, index: number) =>
  page.locator(PREVIEW).nth(index);

const controlOf = (page: Page, index: number, name: string | RegExp) =>
  previewOf(page, index).getByRole("button", { name }).first();

test.describe("gated demos, audio not ready yet", () => {
  for (const demo of DEMOS) {
    test(`${demo.url} preview ${demo.index + 1} starts from the keyboard with one press`, async ({
      page,
    }) => {
      await instrument(page, { stallIdle: true });
      await page.goto(demo.url);
      const preview = previewOf(page, demo.index);
      await preview.scrollIntoViewIfNeeded();
      const control = controlOf(page, demo.index, demo.name);
      await expect(control).toBeEnabled();
      await expect(preview).toHaveAttribute("data-demo-audio", "preparing");

      // From the tab above the preview, Tab reaches the control.
      await page
        .getByRole("tab", { exact: true, name: "Preview" })
        .nth(demo.index)
        .focus();
      await tabTo(page, control, MAX_TABS);
      await expect(preview).toHaveAttribute("data-demo-audio", "preparing");
      await page.keyboard.press("Enter");

      await expect
        .poll(() => playedRealAudio(page), { timeout: AUDIO_TIMEOUT_MS })
        .toBe(true);
      // Acting before the audio was ready says so while it prepares.
      expect(await page.evaluate(() => window.preparingShown)).toBe(true);
      await expect(preview).toHaveAttribute("data-demo-audio", "ready");
      await expect(
        preview.locator('[data-slot="demo-audio-status"]')
      ).toBeEmpty();
    });
  }
});

test.describe("gated demos on touch", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { height: 844, width: 390 },
  });

  for (const demo of DEMOS) {
    test(`${demo.url} preview ${demo.index + 1} starts with a single tap`, async ({
      page,
    }) => {
      await instrument(page, { stallIdle: true });
      await page.goto(demo.url);
      await previewOf(page, demo.index).scrollIntoViewIfNeeded();
      const control = controlOf(page, demo.index, demo.name);
      await control.scrollIntoViewIfNeeded();
      await expect(previewOf(page, demo.index)).toHaveAttribute(
        "data-demo-audio",
        "preparing"
      );
      await control.tap();
      await expect
        .poll(() => playedRealAudio(page), { timeout: AUDIO_TIMEOUT_MS })
        .toBe(true);
      expect(await page.evaluate(() => window.preparingShown)).toBe(true);
    });
  }
});

test("demo audio is prepared once the demo nears view, without any input", async ({
  page,
}) => {
  await instrument(page, { stallIdle: false });
  // Start at the bottom of the page: the demo isn't near view yet.
  await page.goto("/docs/blocks/music-player#files");
  await page.waitForLoadState("load");
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.demoAudioRenders)).toBe(0);

  const preview = previewOf(page, 0);
  await preview.scrollIntoViewIfNeeded();
  await expect(preview).toHaveAttribute("data-demo-audio", "ready", {
    timeout: AUDIO_TIMEOUT_MS,
  });
  expect(await page.evaluate(() => window.demoAudioRenders)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.demoAudioPlays)).toEqual([]);
  expect(await page.evaluate(() => window.preparingShown)).toBe(false);
});

test("the preparing status is a live region from the start", async ({
  page,
}) => {
  await page.goto("/docs/components/audio-player");
  // In the accessibility tree while empty, so its first words are announced.
  await expect(previewOf(page, 0).getByRole("status")).toHaveCount(1);
});

test("a drum roll pressed before its audio is ready still plays", async ({
  page,
}) => {
  await instrument(page, { stallIdle: true });
  await page.goto("/docs/components/sound-pad");
  const preview = previewOf(page, 1);
  await preview.scrollIntoViewIfNeeded();
  const drumRoll = preview.getByRole("button", { name: /^Drum roll/u });
  await expect(drumRoll).toHaveAttribute("data-mode", "hold");
  await expect(preview).toHaveAttribute("data-demo-audio", "preparing");
  await drumRoll.click();
  await expect
    .poll(() => playedRealAudio(page), { timeout: AUDIO_TIMEOUT_MS })
    .toBe(true);
});

test("a soundboard hotkey pressed outside the preview waits for the real sound", async ({
  page,
}) => {
  await instrument(page, { stallIdle: true });
  await page.goto("/docs/blocks/soundboard");
  const preview = previewOf(page, 0);
  await expect(preview.locator("[data-sound-pad]").first()).toBeVisible();
  await expect(preview).toHaveAttribute("data-demo-audio", "preparing");
  // Focus on the page, not in the preview: the board's hotkeys are page-wide.
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await page.keyboard.press("1");
  await expect
    .poll(() => playedRealAudio(page), { timeout: AUDIO_TIMEOUT_MS })
    .toBe(true);
  expect(await page.evaluate(() => window.preparingShown)).toBe(true);
  // The silent stand-in never played (a one-sample buffer is the audio
  // context's own unlock).
  expect(
    await page.evaluate(() =>
      window.demoAudioPlays.filter(
        ({ kind, length = 0, size }) =>
          kind === "buffer" && size === 0 && length > 1
      )
    )
  ).toEqual([]);
});
