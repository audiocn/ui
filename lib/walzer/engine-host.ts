// The main-thread side of the mix set's Walzer engine. It fetches a compiled song,
// its samples and the engine, starts public/walzer/engine/stems-worklet.js and talks to
// it. All synthesis runs on the audio thread; this module only loads, sends commands
// and turns the worklet's position reports into a smooth frame source.
//
// Load it with `import()` after a user gesture: nothing here runs at page load.
import { createFrameTask } from "@/lib/audio/frame-loop";
import type { FrameSource } from "@/lib/audio/types";
import { parseWalzerSong } from "@/lib/walzer/song";
import type { WalzerSample, WalzerSong } from "@/lib/walzer/song";
import {
  busiestWindow,
  LAYOUT_ORDER,
  layoutOutputs,
  layoutScores,
} from "@/lib/walzer/stems";
import type { LayoutOutput, StemLayout } from "@/lib/walzer/stems";

export const DEFAULT_WALZER_BASE = "/walzer/";
/** Walzer's default: every layer of a song plays. */
export const DEFAULT_INTENSITY = 0.7;
/**
 * The share of each audio block the engines may take while timing a layout. Well under
 * 1, because the browser's own graph and other tabs share the audio thread.
 */
export const DEFAULT_BUDGET = 0.35;
const CALIBRATE_SECONDS = 0.5;
const PROCESSOR = "walzer-stems";

export type EngineStatus = "playing" | "paused" | "error" | "disposed";

/**
 * Seeks closer together than this are merged into one: each seek builds a fresh
 * engine per stem on the audio thread, so a held arrow key must not ask for dozens.
 */
export const SEEK_INTERVAL_MS = 120;

export interface EnginePosition {
  /** Seconds within the loop. */
  seconds: number;
  /** Completed passes through the loop. */
  loop: number;
  playing: boolean;
}

export interface DecodedSample {
  id: string;
  sampleRate: number;
  data: Float32Array;
  right?: Float32Array;
}

export interface WalzerEngine {
  readonly song: WalzerSong;
  readonly layout: StemLayout;
  /** One per worklet output in use, in output order. */
  readonly outputs: LayoutOutput[];
  /** Each layout's measured share of an audio block, for the layouts that were timed. */
  readonly costs: Partial<Record<StemLayout, number>>;
  readonly node: AudioWorkletNode;
  readonly position: FrameSource<EnginePosition>;
  /** The position now, without subscribing. */
  currentPosition: () => EnginePosition;
  getStatus: () => EngineStatus;
  /** What went wrong after loading, while the status is `error`. */
  getError: () => string | null;
  subscribeStatus: (listener: () => void) => () => void;
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  setIntensity: (value: number) => void;
  dispose: () => void;
}

export interface LoadWalzerEngineOptions {
  songId: string;
  /** Where public/walzer is served. Default `/walzer/`. */
  base?: string;
  /** `auto` times the layouts on the audio thread and keeps the first that fits. */
  layout?: StemLayout | "auto";
  budget?: number;
  intensity?: number;
  signal?: AbortSignal;
  /** Injection points for tests. */
  fetch?: typeof fetch;
  decode?: (sample: WalzerSample, bytes: ArrayBuffer) => Promise<DecodedSample>;
  compile?: (bytes: ArrayBuffer) => Promise<WebAssembly.Module>;
  createNode?: (
    context: BaseAudioContext,
    options: AudioWorkletNodeOptions
  ) => AudioWorkletNode;
}

interface ReadyMessage {
  type: "ready";
  layout: StemLayout;
  costs: Partial<Record<StemLayout, number>>;
  loopSeconds: number;
}

interface PositionMessage {
  type: "position";
  seekId?: number;
  seconds: number;
  loop: number;
  playing: boolean;
  /** The context time the position was measured at. */
  time: number;
}

type WorkletMessage =
  | ReadyMessage
  | PositionMessage
  | { type: "error"; message: string };

const toDecoded = (
  sample: WalzerSample,
  buffer: AudioBuffer
): DecodedSample => ({
  data: Float32Array.from(buffer.getChannelData(0)),
  id: sample.id,
  ...(buffer.numberOfChannels > 1
    ? { right: Float32Array.from(buffer.getChannelData(1)) }
    : {}),
  sampleRate: buffer.sampleRate,
});

/**
 * A decoder that decodes each sample at its own rate, so the engine gets the PCM
 * Walzer would, through one tiny OfflineAudioContext per sample rate (never rendered,
 * so it holds no audio). The browser decodes off the main thread.
 */
export const createWebAudioDecoder = () => {
  const contexts = new Map<number, OfflineAudioContext>();
  return async (
    sample: WalzerSample,
    bytes: ArrayBuffer
  ): Promise<DecodedSample> => {
    let context = contexts.get(sample.sampleRate);
    if (!context) {
      context = new OfflineAudioContext(1, 1, sample.sampleRate);
      contexts.set(sample.sampleRate, context);
    }
    return toDecoded(sample, await context.decodeAudioData(bytes));
  };
};

const compileWasm = (bytes: ArrayBuffer) => WebAssembly.compile(bytes);

const createWorkletNode = (
  context: BaseAudioContext,
  options: AudioWorkletNodeOptions
) => new AudioWorkletNode(context, PROCESSOR, options);

const encoder = new TextEncoder();

/** Posts to the worklet. A MessagePort has no target origin, unlike `window`. */
const send = (
  port: MessagePort,
  message: Record<string, unknown>,
  transfer: Transferable[] = []
) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  port.postMessage(message, transfer);
};

/**
 * Interpolates the worklet's reports (about every 43 ms) on the shared frame loop, so
 * a playhead moves every frame. It runs only while something is subscribed and the
 * music plays.
 */
export const createPositionSource = (
  now: () => number,
  loopSeconds: number
) => {
  const listeners = new Set<(position: EnginePosition) => void>();
  let last: PositionMessage = {
    loop: 0,
    playing: false,
    seconds: 0,
    time: 0,
    type: "position",
  };
  let dirty = true;
  const frame: EnginePosition = { loop: 0, playing: false, seconds: 0 };

  const read = (): EnginePosition => {
    const elapsed = last.playing ? Math.max(0, now() - last.time) : 0;
    const total = last.seconds + elapsed;
    const wraps = loopSeconds > 0 ? Math.floor(total / loopSeconds) : 0;
    frame.seconds = total - wraps * loopSeconds;
    frame.loop = last.loop + wraps;
    frame.playing = last.playing;
    return frame;
  };

  const task = createFrameTask(() => {
    if (listeners.size === 0) {
      return false;
    }
    if (last.playing || dirty) {
      dirty = false;
      const position = read();
      for (const listener of listeners) {
        listener(position);
      }
    }
    return last.playing;
  });

  return {
    read,
    /** Takes a report from the worklet. */
    report: (message: PositionMessage) => {
      last = message;
      dirty = true;
      if (listeners.size > 0) {
        task.wake();
      }
    },
    source: {
      subscribe: (listener: (position: EnginePosition) => void) => {
        listeners.add(listener);
        dirty = true;
        task.wake();
        return () => {
          listeners.delete(listener);
        };
      },
    } satisfies FrameSource<EnginePosition>,
    stop: () => task.stop(),
  };
};

const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw new DOMException("The engine load was cancelled.", "AbortError");
  }
};

const fetchBytes = async (
  fetcher: typeof fetch,
  url: string,
  signal?: AbortSignal
) => {
  const response = await fetcher(url, { signal });
  if (!response.ok) {
    throw new Error(`Could not load ${url} (${response.status}).`);
  }
  return response.arrayBuffer();
};

/** The songs' scores for each layout the worklet may try, as JSON bytes. */
export const encodeLayouts = (
  song: WalzerSong,
  layouts: readonly StemLayout[]
): Partial<Record<StemLayout, Uint8Array[]>> => {
  const encoded: Partial<Record<StemLayout, Uint8Array[]>> = {};
  for (const layout of layouts) {
    encoded[layout] = layoutScores(song, layout).map((score) =>
      encoder.encode(JSON.stringify(score))
    );
  }
  return encoded;
};

/**
 * Loads a compiled Walzer song into a stems worklet on `context`. Resolves once the
 * worklet has chosen a layout and its engines wait at the start of the loop.
 */
export const loadWalzerEngine = async (
  context: BaseAudioContext,
  {
    songId,
    base = DEFAULT_WALZER_BASE,
    layout = "auto",
    budget = DEFAULT_BUDGET,
    intensity = DEFAULT_INTENSITY,
    signal,
    fetch: fetcher = fetch,
    decode = createWebAudioDecoder(),
    compile = compileWasm,
    createNode = createWorkletNode,
  }: LoadWalzerEngineOptions
): Promise<WalzerEngine> => {
  const songBytes = await fetchBytes(
    fetcher,
    `${base}songs/${songId}.json`,
    signal
  );
  const song = parseWalzerSong(JSON.parse(new TextDecoder().decode(songBytes)));
  const [module, samples] = await Promise.all([
    fetchBytes(fetcher, `${base}engine/music-engine.wasm`, signal).then(
      compile
    ),
    Promise.all(
      song.samples.map(async (sample) =>
        decode(
          sample,
          await fetchBytes(fetcher, `${base}${sample.file}`, signal)
        )
      )
    ),
    context.audioWorklet.addModule(`${base}engine/stems-worklet.js`),
  ]);
  throwIfAborted(signal);

  const order = layout === "auto" ? LAYOUT_ORDER : [layout];
  const outputCount = song.tracks.length;
  const node = createNode(context, {
    numberOfInputs: 0,
    numberOfOutputs: outputCount,
    outputChannelCount: Array.from({ length: outputCount }, () => 2),
  });

  const statusListeners = new Set<() => void>();
  let status: EngineStatus = "paused";
  let failure: string | null = null;
  const setStatus = (next: EngineStatus) => {
    if (next !== status) {
      status = next;
      for (const listener of statusListeners) {
        listener();
      }
    }
  };

  let position: ReturnType<typeof createPositionSource> | null = null;
  // Step from the requested playhead until the audio thread confirms that seek.
  // Earlier reports (even confirmations of earlier seeks) can still be in flight.
  let seekId = 0;
  let target: number | null = null;
  let loaded = false;
  const ready = Promise.withResolvers<ReadyMessage>();
  const onAbort = () => ready.reject(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  const onMessage = ({ data }: MessageEvent<WorkletMessage>) => {
    if (data.type === "ready") {
      ready.resolve(data);
    } else if (data.type === "error") {
      if (loaded) {
        // The worklet stopped (a seek that could not build its engines, say): say
        // so instead of showing Playing over silence.
        target = null;
        failure = data.message;
        setStatus("error");
      } else {
        ready.reject(new Error(data.message));
      }
    } else if (data.type === "position") {
      if (data.seekId === seekId) {
        target = null;
      }
      position?.report(data);
    }
  };
  node.port.addEventListener("message", onMessage);
  node.port.start();
  const detach = () => {
    node.port.removeEventListener("message", onMessage);
    signal?.removeEventListener("abort", onAbort);
  };

  const transfer: Transferable[] = [];
  for (const sample of samples) {
    transfer.push(sample.data.buffer);
    if (sample.right) {
      transfer.push(sample.right.buffer);
    }
  }
  send(
    node.port,
    {
      budget,
      calibrateFrom: busiestWindow(song.score, CALIBRATE_SECONDS),
      calibrateSeconds: CALIBRATE_SECONDS,
      intensity,
      layout,
      layouts: encodeLayouts(song, order),
      module,
      order,
      samples,
      type: "load",
    },
    transfer
  );

  let message: ReadyMessage;
  try {
    message = await ready.promise;
  } catch (error) {
    send(node.port, { type: "dispose" });
    detach();
    node.port.close();
    throw error;
  }
  signal?.removeEventListener("abort", onAbort);
  loaded = true;
  const clock = createPositionSource(
    () => context.currentTime,
    message.loopSeconds || song.seconds
  );
  position = clock;

  // Seeks are merged: the first goes at once, later ones within SEEK_INTERVAL_MS
  // wait and only the last target is sent.
  let lastSeekAt = Number.NEGATIVE_INFINITY;
  let seekTimer: ReturnType<typeof setTimeout> | null = null;
  const flushSeek = () => {
    seekTimer = null;
    if (target === null || status === "disposed") {
      return;
    }
    send(node.port, { seconds: target, seekId, type: "seek" });
    lastSeekAt = Date.now();
  };

  return {
    costs: message.costs,
    currentPosition: () => {
      const frame = clock.read();
      return { ...frame, seconds: target ?? frame.seconds };
    },
    dispose: () => {
      if (seekTimer) {
        clearTimeout(seekTimer);
        seekTimer = null;
      }
      send(node.port, { type: "dispose" });
      detach();
      node.port.close();
      node.disconnect();
      clock.stop();
      setStatus("disposed");
    },
    getError: () => failure,
    getStatus: () => status,
    layout: message.layout,
    node,
    outputs: layoutOutputs(song, message.layout),
    // Play and pause show at once. The worklet fades over 10 ms, and a context the
    // browser keeps suspended never runs it at all, so waiting on it would leave the
    // button stuck.
    pause: () => {
      send(node.port, { type: "pause" });
      if (status === "playing") {
        setStatus("paused");
      }
    },
    play: () => {
      send(node.port, { type: "play" });
      if (status === "paused" || status === "error") {
        failure = null;
        setStatus("playing");
      }
    },
    position: clock.source,
    seek: (seconds: number) => {
      if (!Number.isFinite(seconds)) {
        return;
      }
      target = seconds;
      seekId += 1;
      const wait = lastSeekAt + SEEK_INTERVAL_MS - Date.now();
      if (wait <= 0) {
        if (seekTimer) {
          clearTimeout(seekTimer);
        }
        flushSeek();
      } else {
        seekTimer ??= setTimeout(flushSeek, wait);
      }
    },
    setIntensity: (value: number) => {
      send(node.port, {
        type: "intensity",
        value: Math.min(1, Math.max(0, value)),
      });
    },
    song,
    subscribeStatus: (listener: () => void) => {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
  };
};
