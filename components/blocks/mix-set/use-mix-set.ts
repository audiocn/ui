"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  getSharedAudioContext,
  useProvidedAudioContext,
} from "@/hooks/use-audio-context";
import type { MixerState } from "@/hooks/use-mixer";
import { createFrameRelay } from "@/lib/audio/frame-source";
import type { FrameSource } from "@/lib/audio/types";
import {
  clampIntensity,
  initialLayout,
  isStripDimmed,
  scopeMixerState,
  stepSeconds,
  stripsFor,
} from "@/lib/mix-set/controls";
import type { MixSetSong, MixSetStripInfo } from "@/lib/mix-set/controls";
import { createMixSetGraph, createMixSetMeters } from "@/lib/mix-set/graph";
import type { MixSetGraph, MixSetMeters } from "@/lib/mix-set/graph";
import type {
  EnginePosition,
  LoadWalzerEngineOptions,
  loadWalzerEngine,
  WalzerEngine,
} from "@/lib/walzer/engine-host";
import type { StemLayout } from "@/lib/walzer/stems";

export type MixSetStatus =
  | "idle"
  | "loading"
  | "ready"
  | "playing"
  | "paused"
  | "error";

export interface UseMixSetOptions {
  song: MixSetSong;
  /** The mixer's state; strips and the master follow it. */
  mixerState: MixerState;
  /** Where public/walzer is served. Default `/walzer/`. */
  base?: string;
  /** `auto` picks ten stems, four layers or one mix for this device. */
  layout?: StemLayout | "auto";
  /** Default 0.7: every layer plays. */
  defaultIntensity?: number;
}

export interface MixSet {
  status: MixSetStatus;
  error: string | null;
  /** The layout the engine chose; null until it loads. */
  layout: StemLayout | null;
  /** The strips on screen: the engine's layout, or the one it will load. */
  strips: MixSetStripInfo[];
  /** Silenced only because another strip on screen is soloed. */
  isDimmed: (id: string) => boolean;
  meters: MixSetMeters;
  /** Hands a new subscriber the current position at once, even while paused. */
  position: FrameSource<EnginePosition>;
  intensity: number;
  setIntensity: (value: number) => void;
  /** Starts loading the engine's code, without fetching any audio. */
  prefetch: () => void;
  /** Call from a user gesture: browsers start audio only after one. */
  play: () => void;
  pause: () => void;
  toggle: () => void;
  /** Pauses and goes back to the start. */
  stop: () => void;
  seek: (seconds: number) => void;
  /** Steps whole beats from the playhead, around the loop. */
  stepBeats: (beats: number) => void;
}

interface EngineHost {
  loadWalzerEngine: typeof loadWalzerEngine;
}

let hostModule: Promise<EngineHost> | null = null;
/** The engine's code, loaded once per page on the first gesture. */
const loadHost = (): Promise<EngineHost> => {
  hostModule ??= import("@/lib/walzer/engine-host");
  return hostModule;
};

const prefetchHost = async () => {
  try {
    await loadHost();
  } catch {
    // Play loads it again and reports the failure.
    hostModule = null;
  }
};

/** Resumes inside the gesture that asked for sound; the next gesture retries. */
const resumeQuietly = async (context: AudioContext) => {
  if (context.state !== "suspended") {
    return;
  }
  try {
    await context.resume();
  } catch {
    // The browser can still refuse; the next gesture tries again.
  }
};

const noopSubscribe = () => () => {
  // Nothing to follow until the engine exists.
};

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "The song did not load.";

interface LoadedMixSet {
  engine: WalzerEngine;
  graph: MixSetGraph;
}

/**
 * Loads the engine and wires each of its outputs to a strip. On any failure, or if
 * the load was cancelled meanwhile, everything it made is freed before it rejects.
 */
const loadMixSet = async (
  context: AudioContext,
  meters: MixSetMeters,
  options: LoadWalzerEngineOptions & { signal: AbortSignal }
): Promise<LoadedMixSet> => {
  const host = await loadHost();
  const engine = await host.loadWalzerEngine(context, options);
  let graph: MixSetGraph | null = null;
  try {
    if (options.signal.aborted) {
      throw new DOMException("The mix set load was cancelled.", "AbortError");
    }
    graph = createMixSetGraph(context, meters, {
      master: engine.song.score.master,
    });
    for (const [index, output] of engine.outputs.entries()) {
      graph.connectOutput(engine.node, index, output.id);
    }
  } catch (error) {
    graph?.dispose();
    engine.dispose();
    throw error;
  }
  return { engine, graph };
};

/**
 * Runs the Walzer engine behind a mix set. Nothing is fetched and no AudioContext is
 * made until the first `play()`; a play that arrives while the engine loads is held
 * and replayed once it is ready.
 */
export const useMixSet = ({
  song,
  mixerState,
  base,
  layout = "auto",
  defaultIntensity = 0.7,
}: UseMixSetOptions): MixSet => {
  const provided = useProvidedAudioContext();
  const meters = useMemo(() => createMixSetMeters(), []);
  const relay = useMemo(() => createFrameRelay<EnginePosition>(), []);
  const [engine, setEngine] = useState<WalzerEngine | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [intensity, setIntensity] = useState(() =>
    clampIntensity(defaultIntensity)
  );
  const graphRef = useRef<MixSetGraph | null>(null);
  const engineRef = useRef<WalzerEngine | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** True from the first Play until the load settles: one load at a time. */
  const loadingRef = useRef(false);
  const playWhenReady = useRef(false);
  /** Where to start once the engine loads, if the reader moved before Play. */
  const pendingSeek = useRef<number | null>(null);

  const shownLayout = engine?.layout ?? initialLayout(layout);
  const strips = useMemo(
    () => stripsFor(song, shownLayout),
    [song, shownLayout]
  );
  // Only the strips on screen count: a solo left on a hidden strip must not
  // silence the ones you can see.
  const scoped = useMemo(
    () =>
      scopeMixerState(
        mixerState,
        strips.map(({ id }) => id)
      ),
    [mixerState, strips]
  );

  const position = useMemo<FrameSource<EnginePosition>>(
    () => ({
      subscribe: (listener) => {
        const unsubscribe = relay.subscribe(listener);
        const { current } = engineRef;
        if (current) {
          listener(current.currentPosition());
        }
        return unsubscribe;
      },
    }),
    [relay]
  );

  const engineStatus = useSyncExternalStore(
    engine?.subscribeStatus ?? noopSubscribe,
    () => engine?.getStatus() ?? null,
    () => null
  );

  let status: MixSetStatus = "idle";
  if (error || engineStatus === "error") {
    status = "error";
  } else if (loading) {
    status = "loading";
  } else if (engineStatus === "playing") {
    status = "playing";
  } else if (engineStatus === "paused") {
    status = started ? "paused" : "ready";
  }

  // Runs when the engine arrives too, so edits made while it loaded are heard.
  useEffect(() => {
    if (engine) {
      graphRef.current?.apply(scoped);
    }
  }, [engine, scoped]);

  useEffect(() => {
    engine?.setIntensity(intensity);
  }, [engine, intensity]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      graphRef.current?.dispose();
      graphRef.current = null;
      engineRef.current = null;
    },
    []
  );
  useEffect(
    () => () => {
      engine?.dispose();
    },
    [engine]
  );

  /** Loads the engine once; errors land in `error`. */
  const start = async (context: AudioContext) => {
    if (loadingRef.current) {
      return;
    }
    loadingRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    let loaded: LoadedMixSet | null = null;
    try {
      loaded = await loadMixSet(context, meters, {
        intensity,
        layout,
        signal: controller.signal,
        songId: song.id,
        ...(base ? { base } : {}),
      });
    } catch (loadError) {
      if (!controller.signal.aborted) {
        setError(messageOf(loadError));
      }
    }
    // Reached on every path: loadMixSet frees what it made and only ever rejects.
    loadingRef.current = false;
    setLoading(false);
    if (!loaded) {
      return;
    }
    graphRef.current = loaded.graph;
    engineRef.current = loaded.engine;
    relay.setSource(loaded.engine.position);
    setEngine(loaded.engine);
    if (pendingSeek.current !== null) {
      loaded.engine.seek(pendingSeek.current);
      pendingSeek.current = null;
    }
    if (playWhenReady.current) {
      playWhenReady.current = false;
      loaded.engine.play();
    }
  };

  const play = () => {
    const context = provided ?? getSharedAudioContext();
    if (!context) {
      setError("This browser cannot play Web Audio.");
      return;
    }
    setStarted(true);
    // Inside the gesture, so the browser lets the context start.
    resumeQuietly(context);
    if (engine) {
      engine.play();
      return;
    }
    playWhenReady.current = true;
    start(context);
  };

  const pause = () => {
    playWhenReady.current = false;
    engine?.pause();
  };

  const seek = (seconds: number) => {
    if (!Number.isFinite(seconds)) {
      return;
    }
    if (engine) {
      engine.seek(seconds);
    } else {
      pendingSeek.current = seconds;
    }
  };

  return {
    error: error ?? engine?.getError() ?? null,
    intensity,
    isDimmed: (id) => isStripDimmed(scoped, id),
    layout: engine?.layout ?? null,
    meters,
    pause,
    play,
    position,
    prefetch: () => {
      prefetchHost();
    },
    seek,
    setIntensity: (value) => setIntensity(clampIntensity(value)),
    status,
    stepBeats: (beats) => {
      const from = engine
        ? engine.currentPosition().seconds
        : (pendingSeek.current ?? 0);
      seek(stepSeconds(from, beats, song));
    },
    stop: () => {
      pause();
      seek(0);
    },
    strips,
    toggle: () => (status === "playing" ? pause() : play()),
  };
};
