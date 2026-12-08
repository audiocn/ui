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

  it("never runs a held press twice when its own click comes after the audio", async () => {
    const { audioReady, clicks, play } = setup();
    play.dispatchEvent(
      new MouseEvent("pointerdown", {
        bubbles: true,
        button: 0,
        cancelable: true,
      })
    );
    // The audio is ready before the reader lets go.
    audioReady();
    await flush();
    expect(clicks).toHaveBeenCalledTimes(1);
    // Their release and its native click arrive now.
    play.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    play.click();
    expect(clicks).toHaveBeenCalledTimes(1);

    // The next press is a press again.
    await vi.advanceTimersByTimeAsync(200);
    play.click();
    expect(clicks).toHaveBeenCalledTimes(2);
  });

  it("presses a hold-mode pad for as long as the reader held it", async () => {
    const root = document.createElement("div");
    root.innerHTML =
      '<button type="button" data-mode="hold">Drum roll</button>';
    document.body.append(root);
    const gate = createDemoAudioGate();
    const audioReady = gate.need();
    holdDemoActions(root, gate, vi.fn());
    const pad = root.querySelector("button") as HTMLButtonElement;
    const events: string[] = [];
    for (const type of ["pointerdown", "pointerup", "click"]) {
      pad.addEventListener(type, () => events.push(type));
    }

    pad.dispatchEvent(
      new MouseEvent("pointerdown", {
        bubbles: true,
        button: 0,
        cancelable: true,
      })
    );
    await vi.advanceTimersByTimeAsync(300);
    pad.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    events.length = 0;

    audioReady();
    await flush();
    expect(events).toEqual(["pointerdown"]);
    await vi.advanceTimersByTimeAsync(300);
    expect(events).toEqual(["pointerdown", "pointerup"]);
  });

  it("holds a page-wide hotkey pressed outside the preview", async () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <div data-slot="sound-pad-grid" data-hotkeys="global">
        <button type="button" aria-keyshortcuts="1">Airhorn</button>
      </div>`;
    document.body.append(root);
    const gate = createDemoAudioGate();
    const audioReady = gate.need();
    const hurry = vi.fn();
    holdDemoActions(root, gate, hurry);
    // The grid's own listener, on the document as with hotkeyScope="global".
    const heard = vi.fn();
    const listen = (event: KeyboardEvent) => heard(event.key);
    document.addEventListener("keydown", listen);
    try {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "1",
        })
      );
      expect(heard).not.toHaveBeenCalled();
      expect(hurry).toHaveBeenCalledTimes(1);
      expect(gate.waiting).toBe(true);

      audioReady();
      await flush();
      expect(heard).toHaveBeenCalledWith("1");
    } finally {
      document.removeEventListener("keydown", listen);
    }
  });

  it("leaves a focus-scope grid's keys outside the preview alone", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <div data-slot="sound-pad-grid" data-hotkeys="focus">
        <button type="button" aria-keyshortcuts="1">Airhorn</button>
      </div>`;
    document.body.append(root);
    const gate = createDemoAudioGate();
    gate.need();
    const hurry = vi.fn();
    holdDemoActions(root, gate, hurry);
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "1",
      })
    );
    expect(hurry).not.toHaveBeenCalled();
  });
});

/** A hold-mode pad (the drum roll) in a preview whose audio isn't ready. */
const holdPad = () => {
  const root = document.createElement("div");
  root.innerHTML = '<button type="button" data-mode="hold">Drum roll</button>';
  document.body.append(root);
  const gate = createDemoAudioGate();
  const audioReady = gate.need();
  const cleanup = holdDemoActions(root, gate, vi.fn());
  const pad = root.querySelector("button") as HTMLButtonElement;
  const events: string[] = [];
  for (const type of ["pointerdown", "pointerup"]) {
    // The reader's own release goes to the window, so these are the replay's.
    pad.addEventListener(type, () => events.push(type));
  }
  return { audioReady, cleanup, events, pad };
};

describe("holdDemoActions edge cases", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("lets go of a hold-mode pad released while the replay waits for React", async () => {
    const { audioReady, events, pad } = holdPad();
    pad.dispatchEvent(
      new MouseEvent("pointerdown", {
        bubbles: true,
        button: 0,
        cancelable: true,
      })
    );
    events.length = 0;
    // The audio is ready, and the reader lets go before the replay's two
    // frames have passed.
    audioReady();
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    await flush();
    expect(events).toEqual(["pointerdown"]);
    await vi.advanceTimersByTimeAsync(300);
    expect(events).toEqual(["pointerdown", "pointerup"]);
  });

  it("drops a pending release when the preview goes away", async () => {
    const { audioReady, cleanup, events, pad } = holdPad();
    pad.dispatchEvent(
      new MouseEvent("pointerdown", {
        bubbles: true,
        button: 0,
        cancelable: true,
      })
    );
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    events.length = 0;
    audioReady();
    await flush();
    expect(events).toEqual(["pointerdown"]);
    cleanup();
    await vi.advanceTimersByTimeAsync(300);
    expect(events).toEqual(["pointerdown"]);
  });

  it("finds a control again when it re-rendered before the replay", async () => {
    const root = document.createElement("div");
    root.innerHTML = '<div><button type="button">Play</button></div>';
    document.body.append(root);
    const gate = createDemoAudioGate();
    const audioReady = gate.need();
    holdDemoActions(root, gate, vi.fn());
    const before = root.querySelector("button") as HTMLButtonElement;
    before.click();

    // React swaps the button for a new one in the same place.
    const after = document.createElement("button");
    after.type = "button";
    after.textContent = "Play";
    const clicks = vi.fn();
    after.addEventListener("click", clicks);
    before.replaceWith(after);

    audioReady();
    await flush();
    expect(clicks).toHaveBeenCalledTimes(1);
  });
});

describe("createDemoAudioGate", () => {
  it("tells subscribers when a later hook starts preparing again", () => {
    const gate = createDemoAudioGate();
    const listener = vi.fn();
    gate.subscribe(listener);
    gate.need()();
    expect(gate.ready).toBe(true);
    listener.mockClear();
    gate.need();
    expect(gate.ready).toBe(false);
    expect(listener).toHaveBeenCalled();
  });
});
