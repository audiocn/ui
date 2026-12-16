import { describe, expect, it, vi } from "vitest";

import {
  createPositionSource,
  loadWalzerEngine,
  SEEK_INTERVAL_MS,
} from "@/lib/walzer/engine-host";
import type { LoadWalzerEngineOptions } from "@/lib/walzer/engine-host";
import { SONG_FORMAT } from "@/lib/walzer/song";
import type { WalzerSong } from "@/lib/walzer/song";

const SONG: WalzerSong = {
  bars: 2,
  bpm: 120,
  format: SONG_FORMAT,
  id: "demo",
  samples: [
    {
      channels: 1,
      file: "audio/kick.flac",
      frames: 4,
      id: "kick",
      license: "CC0-1.0",
      sampleRate: 44_100,
    },
  ],
  score: {
    bars: 2,
    bpm: 120,
    buses: [{}],
    events: [
      { d: 0.1, src: { sample: "kick" }, t: 0, track: 0 },
      { d: 0.5, src: { wave: "sawtooth" }, t: 0.5, track: 1 },
    ],
    seconds: 4,
    tracks: [{ name: "kick" }, { intensity: 0.5, name: "bass" }],
    version: 2,
  },
  seconds: 4,
  title: "Demo",
  tracks: [
    { intensity: 0, name: "kick" },
    { intensity: 0.5, name: "bass" },
  ],
  walzer: "abc",
};

type Listener = (event: MessageEvent) => void;

interface LoadMessage {
  type: "load";
  layouts: Record<string, Uint8Array[]>;
  samples: { data: Float32Array }[];
  [key: string]: unknown;
}

/** What the worklet answers to `load`: `ready`, an error, or nothing yet. */
const readyFor = (layout: string) => ({
  costs: { stems: 0.2 },
  layout,
  loopSeconds: 4,
  type: "ready",
});

const report = (seconds: number, time: number, playing = true) => ({
  loop: 0,
  playing,
  seconds,
  time,
  type: "position" as const,
});

/** A worklet node whose port answers `load` the way the stems worklet does. */
const setup = (loadReply: Record<string, unknown> | null) => {
  const listeners = new Set<Listener>();
  /** Delivers a message from the worklet to the host. */
  const receive = (data: Record<string, unknown>) => {
    for (const listener of listeners) {
      listener({ data } as MessageEvent);
    }
  };
  const port = {
    addEventListener: (_type: string, listener: Listener) => {
      listeners.add(listener);
    },
    close: vi.fn(),
    listeners,
    postMessage: vi.fn(
      (message: Record<string, unknown>, _transfer?: Transferable[]) => {
        if (message.type === "load" && loadReply) {
          queueMicrotask(() => receive(loadReply));
        }
      }
    ),
    receive,
    removeEventListener: (_type: string, listener: Listener) => {
      listeners.delete(listener);
    },
    start: vi.fn(),
  };
  const node = { disconnect: vi.fn(), port };
  const context = {
    audioWorklet: { addModule: vi.fn(() => Promise.resolve()) },
    currentTime: 0,
  };
  const requested: string[] = [];
  const options: LoadWalzerEngineOptions = {
    compile: vi.fn(() => Promise.resolve({} as WebAssembly.Module)),
    createNode: vi.fn(() => node as unknown as AudioWorkletNode),
    decode: vi.fn((sample) =>
      Promise.resolve({
        data: new Float32Array(sample.frames),
        id: sample.id,
        sampleRate: sample.sampleRate,
      })
    ),
    fetch: vi.fn((url: string | URL | Request) => {
      requested.push(String(url));
      const body = String(url).endsWith(".json")
        ? new TextEncoder().encode(JSON.stringify(SONG))
        : new Uint8Array(8);
      return Promise.resolve(new Response(body));
    }) as unknown as typeof fetch,
    songId: "demo",
  };
  return { context, node, options, port, requested };
};

describe("loadWalzerEngine", () => {
  it("loads the song, samples, engine and worklet from the Walzer base", async () => {
    const { context, options, requested } = setup(readyFor("stems"));
    await loadWalzerEngine(context as unknown as BaseAudioContext, options);
    expect(requested).toEqual(
      expect.arrayContaining([
        "/walzer/songs/demo.json",
        "/walzer/engine/music-engine.wasm",
        "/walzer/audio/kick.flac",
      ])
    );
    expect(context.audioWorklet.addModule).toHaveBeenCalledWith(
      "/walzer/engine/stems-worklet.js"
    );
  });

  it("opens one stereo output per track", async () => {
    const { context, options } = setup(readyFor("stems"));
    await loadWalzerEngine(context as unknown as BaseAudioContext, options);
    expect(options.createNode).toHaveBeenCalledWith(context, {
      numberOfInputs: 0,
      numberOfOutputs: 2,
      outputChannelCount: [2, 2],
    });
  });

  it("sends every layout to time and transfers the samples", async () => {
    const { context, options, port } = setup(readyFor("stems"));
    await loadWalzerEngine(context as unknown as BaseAudioContext, {
      ...options,
      budget: 0.3,
    });
    const [[sent, transfer]] = port.postMessage.mock.calls;
    const message = sent as LoadMessage;
    expect(message).toMatchObject({
      budget: 0.3,
      intensity: 0.7,
      layout: "auto",
      order: ["stems", "groups", "mix"],
      type: "load",
    });
    expect(message.layouts.stems).toHaveLength(2);
    expect(message.layouts.groups).toHaveLength(2);
    expect(message.layouts.mix).toHaveLength(1);
    const stem = JSON.parse(new TextDecoder().decode(message.layouts.stems[1]));
    expect(stem.master.limiter).toBe("none");
    expect(transfer).toEqual([message.samples[0].data.buffer]);
  });

  it("sends only a forced layout", async () => {
    const { context, options, port } = setup(readyFor("mix"));
    const engine = await loadWalzerEngine(
      context as unknown as BaseAudioContext,
      { ...options, layout: "mix" }
    );
    const [[sent]] = port.postMessage.mock.calls;
    const message = sent as LoadMessage;
    expect(Object.keys(message.layouts)).toEqual(["mix"]);
    expect(engine.layout).toBe("mix");
    expect(engine.outputs).toEqual([{ id: "mix", tracks: [0, 1] }]);
  });

  it("reports the layout the worklet chose", async () => {
    const { context, options } = setup(readyFor("groups"));
    const engine = await loadWalzerEngine(
      context as unknown as BaseAudioContext,
      options
    );
    expect(engine.layout).toBe("groups");
    expect(engine.outputs.map(({ id }) => id)).toEqual(["layer-1", "layer-2"]);
    expect(engine.costs).toEqual({ stems: 0.2 });
  });

  it("turns transport calls into worklet messages", async () => {
    const { context, options, port } = setup(readyFor("stems"));
    const engine = await loadWalzerEngine(
      context as unknown as BaseAudioContext,
      options
    );
    const listener = vi.fn();
    engine.subscribeStatus(listener);
    engine.play();
    engine.seek(12.5);
    engine.setIntensity(1.4);
    engine.pause();
    const sent = port.postMessage.mock.calls
      .slice(1)
      .map(([message]) => message);
    expect(sent).toEqual([
      { type: "play" },
      { seconds: 12.5, seekId: 1, type: "seek" },
      { type: "intensity", value: 1 },
      { type: "pause" },
    ]);
    // Pause shows at once: a suspended context never runs the worklet's fade.
    expect(engine.getStatus()).toBe("paused");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("keeps play and pause in order however fast they come", async () => {
    const { context, options } = setup(readyFor("stems"));
    const engine = await loadWalzerEngine(
      context as unknown as BaseAudioContext,
      options
    );
    engine.play();
    engine.pause();
    engine.play();
    expect(engine.getStatus()).toBe("playing");
  });

  it("reports a worklet failure after loading instead of playing on in silence", async () => {
    const { context, options, port } = setup(readyFor("stems"));
    const engine = await loadWalzerEngine(
      context as unknown as BaseAudioContext,
      options
    );
    const listener = vi.fn();
    engine.subscribeStatus(listener);
    engine.play();
    port.receive({ message: "out of memory", type: "error" });
    expect(engine.getStatus()).toBe("error");
    expect(engine.getError()).toBe("out of memory");
    expect(listener).toHaveBeenCalledTimes(2);
    engine.play();
    expect(engine.getStatus()).toBe("playing");
    expect(engine.getError()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("merges a burst of seeks into the first and the last", async () => {
    vi.useFakeTimers();
    try {
      const { context, options, port } = setup(readyFor("stems"));
      const engine = await loadWalzerEngine(
        context as unknown as BaseAudioContext,
        options
      );
      for (const seconds of [1, 2, 3, 4, 5]) {
        engine.seek(seconds);
      }
      engine.seek(Number.NaN);
      port.receive({ ...report(1, 0), seekId: 1 });
      expect(engine.currentPosition().seconds).toBe(5);
      const seeks = () =>
        port.postMessage.mock.calls
          .map(([message]) => message)
          .filter((message) => message.type === "seek");
      expect(seeks()).toEqual([{ seconds: 1, seekId: 1, type: "seek" }]);
      vi.advanceTimersByTime(SEEK_INTERVAL_MS);
      expect(seeks()).toEqual([
        { seconds: 1, seekId: 1, type: "seek" },
        { seconds: 5, seekId: 5, type: "seek" },
      ]);
      port.receive(report(1.1, 0));
      expect(engine.currentPosition().seconds).toBe(5);
      port.receive({ ...report(3, 0, false), seekId: 5 });
      expect(engine.currentPosition().seconds).toBe(3);
      engine.dispose();
      engine.seek(6);
      vi.advanceTimersByTime(SEEK_INTERVAL_MS);
      expect(seeks()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes the worklet's port when disposed", async () => {
    const { context, options, port } = setup(readyFor("stems"));
    const engine = await loadWalzerEngine(
      context as unknown as BaseAudioContext,
      options
    );
    engine.dispose();
    expect(port.close).toHaveBeenCalled();
    expect(port.listeners.size).toBe(0);
    expect(engine.getStatus()).toBe("disposed");
  });

  it("rejects with the worklet's error and frees it", async () => {
    const { context, options, port } = setup({
      message: "bad score",
      type: "error",
    });
    await expect(
      loadWalzerEngine(context as unknown as BaseAudioContext, options)
    ).rejects.toThrow("bad score");
    expect(port.postMessage).toHaveBeenLastCalledWith({ type: "dispose" }, []);
    expect(port.listeners.size).toBe(0);
  });

  it("stops when the load is cancelled", async () => {
    const controller = new AbortController();
    const { context, options } = setup(null);
    const loading = loadWalzerEngine(context as unknown as BaseAudioContext, {
      ...options,
      signal: controller.signal,
    });
    await vi.waitFor(() => expect(options.createNode).toHaveBeenCalled());
    controller.abort(new Error("gone"));
    await expect(loading).rejects.toThrow("gone");
  });
});

describe("createPositionSource", () => {
  it("moves on with the context clock while playing", () => {
    let now = 10;
    const position = createPositionSource(() => now, 4);
    position.report(report(1, 10));
    now = 10.5;
    expect(position.read()).toMatchObject({ loop: 0, seconds: 1.5 });
    position.stop();
  });

  it("wraps at the end of the loop", () => {
    let now = 0;
    const position = createPositionSource(() => now, 4);
    position.report(report(3.5, 0));
    now = 1;
    expect(position.read().loop).toBe(1);
    expect(position.read().seconds).toBeCloseTo(0.5);
    position.stop();
  });

  it("holds still while paused", () => {
    let now = 0;
    const position = createPositionSource(() => now, 4);
    position.report(report(2, 0, false));
    now = 3;
    expect(position.read()).toMatchObject({ playing: false, seconds: 2 });
    position.stop();
  });
});
