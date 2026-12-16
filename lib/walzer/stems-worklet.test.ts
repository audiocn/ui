// Runs public/walzer/engine/stems-worklet.js against a fake engine that counts its
// live handles, to check what the worklet builds, keeps and frees.
import { beforeAll, describe, expect, it, vi } from "vitest";

interface StemsProcessor {
  receive: (data: Record<string, unknown>) => Promise<void>;
  process: (inputs: unknown[], outputs: Float32Array[][]) => boolean;
  active: unknown[];
  retiring: unknown[];
}

type ProcessorClass = new () => StemsProcessor;

const RATE = 48_000;
const BLOCK = 128;
const STEMS = 3;
const MEMORY_BYTES = 1_048_576;

let Processor: ProcessorClass;

beforeAll(async () => {
  vi.stubGlobal("sampleRate", RATE);
  vi.stubGlobal("currentTime", 0);
  vi.stubGlobal(
    "AudioWorkletProcessor",
    class {
      port = {
        addEventListener: vi.fn(),
        postMessage: vi.fn(),
        start: vi.fn(),
      };
    }
  );
  vi.stubGlobal("registerProcessor", (_name: string, cls: ProcessorClass) => {
    Processor = cls;
  });
  // @ts-expect-error -- the worklet is a plain script that registers itself.
  await import("@/public/walzer/engine/stems-worklet.js");
});

/** Just enough of Walzer's WASM exports; live loads fail once `liveLoadsLeft` runs out. */
const createEngine = () => {
  const live = new Set<number>();
  let nextHandle = 1;
  const state = { liveLoadsLeft: Number.POSITIVE_INFINITY };
  const exports = {
    memory: { buffer: new ArrayBuffer(MEMORY_BYTES) },
    music_active_voices: () => 0,
    music_alloc: () => 1024,
    music_destroy: vi.fn((handle: number) => live.delete(handle)),
    music_error_len: () => 0,
    music_error_ptr: () => 0,
    music_frame: () => 0,
    music_free: vi.fn(),
    music_intensity: vi.fn(),
    music_jump: vi.fn(),
    music_load: vi.fn(() => 0),
    music_load_live: vi.fn(() => {
      if (state.liveLoadsLeft <= 0) {
        return 1;
      }
      state.liveLoadsLeft -= 1;
      return 0;
    }),
    music_loop_seconds: () => 4,
    music_new: vi.fn(() => {
      const handle = nextHandle;
      nextHandle += 1;
      live.add(handle);
      return handle;
    }),
    music_render: () => 4096,
    music_sample: vi.fn(() => 0),
  };
  return { exports, live, state };
};

const outputs = () =>
  Array.from({ length: STEMS }, () => [
    new Float32Array(BLOCK),
    new Float32Array(BLOCK),
  ]);

const load = async (
  engine: ReturnType<typeof createEngine>,
  layout: string,
  budget = 1
) => {
  vi.stubGlobal("WebAssembly", {
    ...WebAssembly,
    instantiate: () => Promise.resolve({ exports: engine.exports }),
  });
  const processor = new Processor();
  const json = new TextEncoder().encode("{}");
  await processor.receive({
    budget,
    calibrateFrom: 0,
    calibrateSeconds: 0.01,
    intensity: 0.7,
    layout,
    layouts: {
      groups: [json],
      mix: [json],
      stems: Array.from({ length: STEMS }, () => json),
    },
    module: {},
    order: layout === "auto" ? ["stems", "groups", "mix"] : [layout],
    samples: [{ data: new Float32Array(8), id: "kick", sampleRate: 44_100 }],
    type: "load",
  });
  return processor;
};

describe("stems worklet", () => {
  it("builds a forced layout's engines once and plays them", async () => {
    const engine = createEngine();
    const processor = await load(engine, "stems");
    expect(engine.exports.music_new).toHaveBeenCalledTimes(STEMS);
    expect(engine.exports.music_sample).toHaveBeenCalledTimes(1);
    expect(engine.live.size).toBe(STEMS);
    expect(processor.active).toHaveLength(STEMS);
  });

  it("keeps a timed layout without loading its samples again", async () => {
    const engine = createEngine();
    await load(engine, "auto", 1);
    // Timed once, then fresh engines that share the timed ones' samples.
    expect(engine.exports.music_sample).toHaveBeenCalledTimes(1);
    expect(engine.live.size).toBe(STEMS);
  });

  it("keeps at most one set of engines fading through a burst of seeks", async () => {
    const engine = createEngine();
    const processor = await load(engine, "stems");
    await processor.receive({ type: "play" });
    for (let seek = 0; seek < 20; seek += 1) {
      // oxlint-disable-next-line no-await-in-loop
      await processor.receive({ seconds: seek / 10, type: "seek" });
    }
    expect(processor.retiring).toHaveLength(STEMS);
    expect(engine.live.size).toBe(2 * STEMS);
  });

  it("sets intensity on every live handle during a seek fade", async () => {
    const engine = createEngine();
    const processor = await load(engine, "stems");
    await processor.receive({ type: "play" });
    await processor.receive({ seconds: 1, type: "seek" });
    engine.exports.music_intensity.mockClear();
    await processor.receive({ type: "intensity", value: 0.4 });
    expect(engine.live.size).toBe(2 * STEMS);
    expect(engine.exports.music_intensity).toHaveBeenCalledTimes(
      engine.live.size
    );
    for (const handle of engine.live) {
      expect(engine.exports.music_intensity).toHaveBeenCalledWith(handle, 0.4);
    }
  });

  it("leaves no engines behind when a seek cannot build its set", async () => {
    const engine = createEngine();
    const processor = await load(engine, "stems");
    const before = [...processor.active];
    // The second stem of the new set fails to load.
    engine.state.liveLoadsLeft = 1;
    await expect(
      processor.receive({ seconds: 1, type: "seek" })
    ).rejects.toThrow();
    expect(engine.live.size).toBe(STEMS);
    expect(processor.active).toEqual(before);
  });

  it("ignores a seek to a time that is not a number", async () => {
    const engine = createEngine();
    const processor = await load(engine, "stems");
    await processor.receive({ seconds: Number.NaN, type: "seek" });
    expect(engine.exports.music_new).toHaveBeenCalledTimes(STEMS);
  });

  it("drops engines still fading from a seek once a pause has faded out", async () => {
    const engine = createEngine();
    const processor = await load(engine, "stems");
    await processor.receive({ type: "play" });
    await processor.receive({ seconds: 1, type: "seek" });
    await processor.receive({ type: "pause" });
    // A pause fades over 10 ms: a few blocks, rendered before the seek fade ends.
    for (let block = 0; block < 4; block += 1) {
      processor.process([], outputs());
    }
    expect(processor.retiring).toHaveLength(0);
    expect(engine.live.size).toBe(STEMS);
  });

  it("renders nothing and survives a block with no outputs", async () => {
    const engine = createEngine();
    const processor = await load(engine, "stems");
    await processor.receive({ type: "play" });
    expect(processor.process([], [])).toBe(true);
  });
});
