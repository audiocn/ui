import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { holdDemoActions } from "@/lib/docs/hold-demo-actions";
import { createDemoAudioGate } from "@/lib/docs/use-demo-audio";

/** Lets the replay's two animation frames and its promise run. */
const flush = async () => {
  await vi.advanceTimersByTimeAsync(100);
};

const setup = () => {
  const root = document.createElement("div");
  root.innerHTML = `
    <button type="button" data-testid="play">Play</button>
    <button type="button" aria-keyshortcuts="1">Airhorn</button>
    <input aria-label="Name" />
  `;
  document.body.append(root);
  const gate = createDemoAudioGate();
  const audioReady = gate.need();
  const hurry = vi.fn();
  const cleanup = holdDemoActions(root, gate, hurry);
  const [play, pad] = root.querySelectorAll("button");
  const input = root.querySelector("input");
  if (!(play && pad && input)) {
    throw new Error("Fixture is missing its controls");
  }
  const clicks = vi.fn();
  play.addEventListener("click", clicks);
  const keys = vi.fn();
  root.addEventListener("keydown", (event) => keys(event.key));
  return {
    audioReady,
    cleanup,
    clicks,
    gate,
    hurry,
    input,
    keys,
    pad,
    play,
    root,
  };
};

describe("holdDemoActions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("holds a press made before the audio is ready, then runs it once", async () => {
    const { audioReady, clicks, gate, hurry, play } = setup();
    play.click();
    expect(clicks).not.toHaveBeenCalled();
    expect(hurry).toHaveBeenCalledTimes(1);
    expect(gate.waiting).toBe(true);

    // A second press while waiting doesn't queue another.
    play.click();
    expect(hurry).toHaveBeenCalledTimes(1);

    audioReady();
    await flush();
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(gate.waiting).toBe(false);
  });

  it("holds Enter on a control and runs it as a press, keeping focus there", async () => {
    const { audioReady, clicks, play } = setup();
    play.focus();
    play.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Enter",
      })
    );
    audioReady();
    await flush();
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(play);
  });

  it("holds a hotkey and sends it again when the audio is ready", async () => {
    const { audioReady, keys, pad } = setup();
    pad.focus();
    pad.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "1",
      })
    );
    expect(keys).not.toHaveBeenCalled();
    audioReady();
    await flush();
    expect(keys).toHaveBeenCalledWith("1");
  });

  it("leaves typing, Tab and ready demos alone", async () => {
    const { audioReady, clicks, hurry, input, keys, play } = setup();
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "1",
      })
    );
    play.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Tab",
      })
    );
    expect(keys).toHaveBeenCalledTimes(2);
    expect(hurry).not.toHaveBeenCalled();

    audioReady();
    await flush();
    play.click();
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it("hurries the audio when the demo is focused or pointed at", () => {
    const { hurry, play, root } = setup();
    play.focus();
    root.dispatchEvent(new Event("pointerover"));
    expect(hurry).toHaveBeenCalledTimes(2);
  });
});
