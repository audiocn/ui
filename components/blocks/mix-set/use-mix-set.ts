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
import type { FrameRelay } from "@/lib/audio/frame-source";
import { clampIntensity, stepSeconds } from "@/lib/mix-set/controls";
import type { MixSetSong } from "@/lib/mix-set/controls";
import { createMixSetGraph, createMixSetMeters } from "@/lib/mix-set/graph";
import type { MixSetGraph, MixSetMeters } from "@/lib/mix-set/graph";
import type {
  EnginePosition,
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
  meters: MixSetMeters;
  position: FrameRelay<EnginePosition>;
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
  const position = useMemo(() => createFrameRelay<EnginePosition>(), []);
  const [engine, setEngine] = useState<WalzerEngine | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [intensity, setIntensity] = useState(() =>
    clampIntensity(defaultIntensity)
  );
  const graphRef = useRef<MixSetGraph | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const playWhenReady = useRef(false);

  const engineStatus = useSyncExternalStore(
    engine?.subscribeStatus ?? noopSubscribe,
    () => engine?.getStatus() ?? null,
    () => null
  );

  let status: MixSetStatus = "idle";
  if (error) {
    status = "error";
  } else if (loading) {
    status = "loading";
  } else if (engineStatus === "playing") {
    status = "playing";
  } else if (engineStatus === "paused") {
    status = started ? "paused" : "ready";
  }

  useEffect(() => {
    graphRef.current?.apply(mixerState);
  }, [mixerState]);

  useEffect(() => {
    engine?.setIntensity(intensity);
  }, [engine, intensity]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      graphRef.current?.dispose();
      graphRef.current = null;
    },
    []
  );
  useEffect(
    () => () => {
      engine?.dispose();
    },
    [engine]
  );

  /** Loads the engine and wires its outputs to strips. Errors land in `error`. */
  const start = async (context: AudioContext) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    let loaded: WalzerEngine | null = null;
    try {
      const host = await loadHost();
      loaded = await host.loadWalzerEngine(context, {
        intensity,
        layout,
        signal: controller.signal,
        songId: song.id,
        ...(base ? { base } : {}),
      });
    } catch (loadError) {
      if (!controller.signal.aborted) {
        setError(messageOf(loadError));
        setLoading(false);
      }
      return;
    }
    if (controller.signal.aborted) {
      loaded.dispose();
      return;
    }
    const graph = createMixSetGraph(context, meters, {
      master: loaded.song.score.master,
    });
    for (const [index, output] of loaded.outputs.entries()) {
      graph.connectOutput(loaded.node, index, output.id);
    }
    graph.apply(mixerState);
    graphRef.current = graph;
    position.setSource(loaded.position);
    setEngine(loaded);
    setLoading(false);
    if (playWhenReady.current) {
      playWhenReady.current = false;
      loaded.play();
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
    if (!loading) {
      start(context);
    }
  };

  const pause = () => {
    playWhenReady.current = false;
    engine?.pause();
  };

  const seek = (seconds: number) => {
    engine?.seek(seconds);
  };

  return {
    error,
    intensity,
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
      if (engine) {
        seek(stepSeconds(engine.currentPosition().seconds, beats, song));
      }
    },
    stop: () => {
      pause();
      seek(0);
    },
    toggle: () => (status === "playing" ? pause() : play()),
  };
};
