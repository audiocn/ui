import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MixSet } from "@/components/blocks/mix-set/mix-set";
import { AudioContextProvider } from "@/hooks/use-audio-context";
import { createFrameEmitter } from "@/lib/audio/frame-source";
import type { EnginePosition } from "@/lib/walzer/engine-host";
import type { StemLayout } from "@/lib/walzer/stems";
import { createFakeAudioContext } from "@/test/fake-audio";

const engineControl = vi.hoisted(() => ({
  layout: "stems" as StemLayout,
  load: vi.fn(),
}));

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
    loadWalzerEngine: engineControl.load.mockImplementation(() => {
      const listeners = new Set<() => void>();
      let status = "paused";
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
        getStatus: () => status,
        layout: engineControl.layout,
        node: { connect: vi.fn(), disconnect: vi.fn() },
        outputs: layoutOutputs(song, engineControl.layout),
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
      return Promise.resolve(engine);
    }),
  };
});

const renderMixSet = () => {
  const audio = createFakeAudioContext();
  render(
    <AudioContextProvider context={audio.context}>
      <MixSet />
    </AudioContextProvider>
  );
  return audio;
};

afterEach(() => {
  engineControl.load.mockClear();
  engineControl.layout = "stems";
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
    expect(engineControl.load).not.toHaveBeenCalled();
    expect(screen.getByText(/Kanal \(Fable\) from/u)).toBeVisible();
  });

  it("loads the engine on Play and plays once it is ready", async () => {
    renderMixSet();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Play" }));
      await Promise.resolve();
    });
    expect(await screen.findByRole("button", { name: "Pause" })).toBeVisible();
    expect(engineControl.load).toHaveBeenCalledWith(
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
    act(() => {
      fireEvent.keyDown(fader, { key: " " });
    });
    expect(screen.getByRole("button", { name: "Play" })).toBeVisible();
  });

  it("shows one strip per layer when the device takes the layers layout", async () => {
    engineControl.layout = "groups";
    renderMixSet();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Play" }));
      await Promise.resolve();
    });
    expect(
      await screen.findByRole("slider", { name: "Drums volume" })
    ).toBeVisible();
    expect(screen.queryByRole("slider", { name: "Kick volume" })).toBeNull();
    expect(screen.getByText("4 layers")).toBeVisible();
  });
});
