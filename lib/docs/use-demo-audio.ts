"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";

import {
  DEMO_SOUNDS,
  DEMO_TRACKS,
  hurryDemoAudio,
  placeholderSound,
  placeholderTrackUrl,
  renderDemoSound,
  renderDemoTrackUrl,
} from "@/lib/docs/demo-audio";

export interface DemoTrackSource {
  id: string;
  title: string;
  artist: string;
  duration: number;
  src: string;
}

export interface DemoSoundSource {
  id: string;
  label: string;
  hotkey: string;
  accent: string;
  src: AudioBuffer;
}

/**
 * A docs preview's demo audio. The example mounts when its preview nears the
 * viewport, and its tracks and sounds are then prepared in small slices in
 * idle time. Until they are ready, the hooks hand the demo silent stand-ins,
 * so every control is there to focus and press from the start. The preview
 * holds back an action that arrives before the audio, hurries the work and
 * replays the action once it is ready (see `ExampleRenderer`).
 */
export interface DemoAudioGate {
  /** True once a demo hook in the preview has asked for audio. */
  readonly needed: boolean;
  /** True once every demo hook in the preview has its real audio. */
  readonly ready: boolean;
  /** True while the preview holds back an action, waiting for audio. */
  readonly waiting: boolean;
  /** Registers a hook that needs audio. Call the result when it has it. */
  need: () => () => void;
  setWaiting: (waiting: boolean) => void;
  subscribe: (listener: () => void) => () => void;
}

export const createDemoAudioGate = (): DemoAudioGate => {
  const listeners = new Set<() => void>();
  let pending = 0;
  let needed = false;
  let waiting = false;
  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };
  return {
    need: () => {
      pending += 1;
      // From nothing to wait for, or ready, to preparing: tell subscribers.
      if (!needed || pending === 1) {
        needed = true;
        notify();
      }
      let done = false;
      return () => {
        if (!done) {
          done = true;
          pending -= 1;
          notify();
        }
      };
    },
    get needed() {
      return needed;
    },
    get ready() {
      return pending === 0;
    },
    setWaiting: (next) => {
      if (waiting !== next) {
        waiting = next;
        notify();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get waiting() {
      return waiting;
    },
  };
};

/** Without a gate, as on the home page, demo audio renders on mount. */
export const DemoAudioGateContext = createContext<DemoAudioGate | null>(null);

const renderTracks = () =>
  Promise.all(
    DEMO_TRACKS.map(async (track) => ({
      ...track,
      src: await renderDemoTrackUrl(track.id),
    }))
  );

const renderSounds = () =>
  Promise.all(
    DEMO_SOUNDS.map(async (sound) => ({
      ...sound,
      src: await renderDemoSound(sound.id),
    }))
  );

const placeholderTracks = (): DemoTrackSource[] | null => {
  const tracks = DEMO_TRACKS.map((track) => ({
    ...track,
    src: placeholderTrackUrl(track.id),
  }));
  return tracks.every((track) => track.src)
    ? (tracks as DemoTrackSource[])
    : null;
};

const placeholderSounds = (): DemoSoundSource[] | null => {
  const sounds = DEMO_SOUNDS.map((sound) => ({
    ...sound,
    src: placeholderSound(sound.id),
  }));
  return sounds.every((sound) => sound.src)
    ? (sounds as DemoSoundSource[])
    : null;
};

/**
 * Prepares `render` once on the client and keeps its result. Inside a docs
 * preview it returns `placeholder` until then, so the demo is usable at once.
 */
const useRendered = <T>(
  render: () => Promise<T[]>,
  placeholder: () => T[] | null
): T[] => {
  const gate = useContext(DemoAudioGateContext);
  const [items, setItems] = useState<T[] | null>(null);
  const standIns = useMemo(
    () => (gate ? placeholder() : null),
    [gate, placeholder]
  );

  useEffect(() => {
    let cancelled = false;
    const done = gate?.need();
    if (!gate) {
      // The home page's tiles want their audio as soon as they mount.
      hurryDemoAudio();
    }
    const load = async () => {
      try {
        const rendered = await render();
        if (!cancelled) {
          setItems(rendered);
        }
      } catch {
        // Demo audio needs OfflineAudioContext; without it the stand-ins stay.
      }
      done?.();
    };
    load();
    return () => {
      cancelled = true;
      done?.();
    };
  }, [gate, render]);

  return items ?? standIns ?? [];
};

/** Docs only: synthesised demo tracks with object URLs. */
export const useDemoTracks = (): DemoTrackSource[] =>
  useRendered(renderTracks, placeholderTracks);

/** Docs only: synthesised demo sound effects as AudioBuffers. */
export const useDemoSounds = (): DemoSoundSource[] =>
  useRendered(renderSounds, placeholderSounds);
