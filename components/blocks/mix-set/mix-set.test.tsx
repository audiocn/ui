import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MixSet } from "@/components/blocks/mix-set/mix-set";
import type { MixSetProps } from "@/components/blocks/mix-set/mix-set";
import { AudioContextProvider } from "@/hooks/use-audio-context";
import type { MixerState } from "@/hooks/use-mixer";
import { createFrameEmitter } from "@/lib/audio/frame-source";
import type { createMixSetGraph } from "@/lib/mix-set/graph";
import type { EnginePosition } from "@/lib/walzer/engine-host";
import type { StemLayout } from "@/lib/walzer/stems";
import { createFakeAudioContext } from "@/test/fake-audio";

interface GraphModule {
  createMixSetGraph: typeof createMixSetGraph;
}

interface FakeEngine {
  position: ReturnType<typeof createFrameEmitter<EnginePosition>>;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  seek: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  /** Makes the engine fail the way a worklet error after loading does. */
  fail: (message: string) => void;
}

const control = vi.hoisted(() => ({
  /** Every state the graphs were told to apply, newest last. */
  applied: [] as MixerState[],
  engines: [] as FakeEngine[],
  /** While set, loads wait until the test calls it. */
  hold: null as null | { release: () => void; promise: Promise<boolean> },
  layout: "stems" as StemLayout,
  load: vi.fn(),
}));

vi.mock("@/lib/mix-set/graph", async (importOriginal) => {
  const actual = await importOriginal<GraphModule>();
  return {
    ...actual,
    createMixSetGraph: (
      ...args: Parameters<typeof actual.createMixSetGraph>
    ) => {
      const graph = actual.createMixSetGraph(...args);
      return {
        ...graph,
        apply: (state: MixerState) => {
          control.applied.push(state);
          graph.apply(state);
        },
      };
    },
  };
});

vi.mock("@/lib/walzer/engine-host", async () => {
  const { layoutOutputs } = await import("@/lib/walzer/stems");
  const { KANAL_FABLE } = await import("@/lib/mix-set/kanal-fable");
  const song = {
    score: { master: undefined },
    tracks: KANAL_FABLE.tracks.map((track) => ({
      intensity: KANAL_FABLE.layers[track.layer].intensity,
      name: track.id,
    })),
  };
  return {
    loadWalzerEngine: control.load.mockImplementation(async () => {
      await control.hold?.promise;
      const listeners = new Set<() => void>();
      let status = "paused";
      let failure: string | null = null;
      const set = (next: string) => {
        status = next;
        for (const listener of listeners) {
          listener();
        }
      };
      const engine = {
        costs: {},
        currentPosition: () => ({ loop: 0, playing: false, seconds: 0 }),
        dispose: vi.fn(),
        fail: (message: string) => {
          failure = message;
          set("error");
        },
        getError: () => failure,
        getStatus: () => status,
        layout: control.layout,
        node: { connect: vi.fn(), disconnect: vi.fn() },
        outputs: layoutOutputs(song, control.layout),
        pause: vi.fn(() => set("paused")),
        play: vi.fn(() => set("playing")),
        position: createFrameEmitter<EnginePosition>(),
        seek: vi.fn(),
        setIntensity: vi.fn(),
        song,
        subscribeStatus: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
      control.engines.push(engine);
      return engine;
    }),
  };
});

const renderMixSet = (props: MixSetProps = {}) => {
  const audio = createFakeAudioContext();
  render(
    <AudioContextProvider context={audio.context}>
      <MixSet {...props} />
    </AudioContextProvider>
  );
  return audio;
};

/** Holds every load until `release()`. */
const holdLoads = () => {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  control.hold = { promise, release: () => resolve(true) };
  return control.hold;
};

const pressPlay = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await Promise.resolve();
  });
};

const engine = () => {
  const latest = control.engines.at(-1);
  if (!latest) {
    throw new Error("No engine has loaded.");
  }
  return latest;
};

const channel = (state: MixerState | undefined, id: string) =>
  state?.channels.find((item) => item.id === id);

afterEach(() => {
  control.load.mockClear();
  control.layout = "stems";
  control.applied = [];
  control.engines = [];
  control.hold = null;
  vi.unstubAllGlobals();
});

describe("MixSet", () => {
  it("lays out every track's strip and fetches nothing before Play", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    renderMixSet();
    for (const title of ["Sub", "Pad", "Seq", "Kick", "Bell", "Lead"]) {
      expect(
        screen.getByRole("slider", { name: `${title} volume` })
      ).toBeVisible();
    }
    expect(screen.getByRole("slider", { name: "Master volume" })).toBeVisible();
    fireEvent.pointerEnter(screen.getByRole("region"));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(control.load).not.toHaveBeenCalled();
    expect(screen.getByText(/Kanal \(Fable\) from/u)).toBeVisible();
  });

  it("loads the engine on Play and plays once it is ready", async () => {
    renderMixSet();
    await pressPlay();
    expect(await screen.findByRole("button", { name: "Pause" })).toBeVisible();
    expect(control.load).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ layout: "auto", songId: "kanal-fable" })
    );
  });

  it("plays and pauses with Space anywhere in the block but a button", async () => {
    renderMixSet();
    const fader = screen.getByRole("slider", { name: "Sub volume" });
    await act(async () => {
      fireEvent.keyDown(fader, { key: " " });
      await Promise.resolve();
    });
    expect(await screen.findByRole("button", { name: "Pause" })).toBeVisible();
    fireEvent.keyDown(screen.getByRole("button", { name: "Pause" }), {
      key: " ",
    });
    expect(screen.getByRole("button", { name: "Pause" })).toBeVisible();
    // A held Space repeats; only the first press toggles.
    act(() => {
      fireEvent.keyDown(fader, { key: " ", repeat: true });
    });
    expect(screen.getByRole("button", { name: "Pause" })).toBeVisible();
    act(() => {
      fireEvent.keyDown(fader, { key: " " });
    });
    expect(screen.getByRole("button", { name: "Play" })).toBeVisible();
  });

  it("shows one strip per layer when the device takes the layers layout", async () => {
    control.layout = "groups";
    renderMixSet();
    await pressPlay();
    expect(
      await screen.findByRole("slider", { name: "Drums volume" })
    ).toBeVisible();
    expect(screen.queryByRole("slider", { name: "Kick volume" })).toBeNull();
    expect(screen.getByText("4 layers")).toBeVisible();
  });

  it("shows a forced layout's strips from the start", () => {
    renderMixSet({ layout: "groups" });
    expect(screen.getByRole("slider", { name: "Drums volume" })).toBeVisible();
    expect(screen.queryByRole("slider", { name: "Kick volume" })).toBeNull();
  });

  it("keeps the layers audible when a hidden strip was soloed", async () => {
    control.layout = "groups";
    renderMixSet();
    fireEvent.click(screen.getByRole("button", { name: "Solo Sub" }));
    await pressPlay();
    const drums = await screen.findByRole("group", { name: "Drums" });
    expect(drums).not.toHaveAttribute("data-dimmed");
    const applied = control.applied.at(-1);
    expect(channel(applied, "sub")).toBeUndefined();
    expect(applied?.channels.some((item) => item.solo)).toBe(false);
  });

  it("hears mixer edits made while the engine loads", async () => {
    const hold = holdLoads();
    renderMixSet();
    await pressPlay();
    fireEvent.click(screen.getByRole("button", { name: "Mute Sub" }));
    await act(async () => {
      hold.release();
      await Promise.resolve();
    });
    await screen.findByRole("button", { name: "Pause" });
    expect(channel(control.applied.at(-1), "sub")?.muted).toBe(true);
  });

  it("loads once however fast Play is pressed", async () => {
    const hold = holdLoads();
    renderMixSet();
    act(() => {
      const play = screen.getByRole("button", { name: "Play" });
      fireEvent.click(play);
      fireEvent.click(play);
    });
    await act(async () => {
      hold.release();
      await Promise.resolve();
    });
    await screen.findByRole("button", { name: "Pause" });
    expect(control.load).toHaveBeenCalledTimes(1);
  });

  it("says so when the engine fails after loading", async () => {
    renderMixSet();
    await pressPlay();
    await screen.findByRole("button", { name: "Pause" });
    act(() => engine().fail("out of memory"));
    expect(screen.getByRole("alert")).toHaveTextContent("out of memory");
    expect(screen.getByRole("button", { name: "Play" })).toBeVisible();
  });

  it("jumps where the slider was moved before Play", async () => {
    renderMixSet();
    fireEvent.change(screen.getByRole("slider", { name: "Song position" }), {
      target: { value: "12" },
    });
    await pressPlay();
    await screen.findByRole("button", { name: "Pause" });
    expect(engine().seek).toHaveBeenCalledWith(12);
  });

  it("ignores secondary presses and leaves the fill under the thumb while dragging", async () => {
    renderMixSet();
    await pressPlay();
    await screen.findByRole("button", { name: "Pause" });
    const slider = screen.getByRole("slider", { name: "Song position" });
    fireEvent.pointerDown(slider, { button: 2, isPrimary: true, pointerId: 1 });
    fireEvent.pointerUp(slider, { button: 2, isPrimary: true, pointerId: 1 });
    expect(engine().seek).not.toHaveBeenCalled();
    fireEvent.pointerDown(slider, { button: 0, isPrimary: true, pointerId: 1 });
    fireEvent.change(slider, { target: { value: "20" } });
    const fill = slider.previousElementSibling?.firstElementChild;
    const before = fill?.getAttribute("style");
    expect(before).toContain("scaleX");
    act(() => engine().position.emit({ loop: 0, playing: true, seconds: 1 }));
    expect(fill?.getAttribute("style")).toBe(before);
  });

  it("ends a drag that the browser cancels, and seeks again after it", async () => {
    renderMixSet();
    await pressPlay();
    await screen.findByRole("button", { name: "Pause" });
    const slider = screen.getByRole("slider", { name: "Song position" });
    fireEvent.pointerDown(slider, { button: 0, isPrimary: true, pointerId: 1 });
    fireEvent.change(slider, { target: { value: "20" } });
    expect(engine().seek).not.toHaveBeenCalled();
    fireEvent.pointerCancel(slider, { pointerId: 1 });
    fireEvent.change(slider, { target: { value: "8" } });
    expect(engine().seek).toHaveBeenLastCalledWith(8);
  });

  it("jumps when a drag ends off the slider", async () => {
    renderMixSet();
    await pressPlay();
    await screen.findByRole("button", { name: "Pause" });
    const slider = screen.getByRole("slider", { name: "Song position" });
    fireEvent.pointerDown(slider, { button: 0, isPrimary: true, pointerId: 1 });
    fireEvent.change(slider, { target: { value: "30" } });
    fireEvent.lostPointerCapture(slider, { pointerId: 1 });
    expect(engine().seek).toHaveBeenLastCalledWith(30);
  });

  it("steps a bar with Page Up on the position slider", async () => {
    renderMixSet();
    await pressPlay();
    await screen.findByRole("button", { name: "Pause" });
    fireEvent.keyDown(screen.getByRole("slider", { name: "Song position" }), {
      key: "PageUp",
    });
    expect(engine().seek).toHaveBeenLastCalledWith(
      expect.closeTo((4 * 60) / 104, 6)
    );
  });

  it("puts the master back at its headroom on a double-click", () => {
    renderMixSet();
    const master = screen.getByRole("group", { name: "Master" });
    const fader = screen.getByRole("slider", { name: "Master volume" });
    fireEvent.keyDown(fader, { key: "End" });
    expect(master).toHaveTextContent("+6.0 dB");
    const thumb = master.querySelector('[data-slot="fader-thumb"]');
    if (!thumb) {
      throw new Error("The master fader has no thumb.");
    }
    fireEvent.doubleClick(thumb);
    expect(master).toHaveTextContent("−2.0 dB");
  });

  it("links the notices under base, in a new tab", () => {
    renderMixSet({ base: "/assets/walzer/" });
    expect(screen.getByRole("link", { name: "licence" })).toHaveAttribute(
      "href",
      "/assets/walzer/LICENSE.txt"
    );
    expect(screen.getByRole("link", { name: "notices" })).toHaveAttribute(
      "target",
      "_blank"
    );
  });
});
