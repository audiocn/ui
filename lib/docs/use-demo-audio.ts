"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";

import {
  DEMO_SOUNDS,
  DEMO_TRACKS,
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
 * Holds a docs preview's demo audio back until the reader reaches for the
 * demo: pointing at it, touching it or tabbing into it. Synthesising the
 * tracks and sounds is the heaviest work on the block pages, so a page that is
 * only read never pays for it.
 */
export interface DemoAudioGate {
  readonly armed: boolean;
  arm: () => void;
  subscribe: (listener: () => void) => () => void;
}

export const createDemoAudioGate = (): DemoAudioGate => {
  const listeners = new Set<() => void>();
  let armed = false;
  return {
    arm: () => {
      if (armed) {
        return;
      }
      armed = true;
      for (const listener of listeners) {
        listener();
      }
    },
    get armed() {
      return armed;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/** Without a gate, as on the home page, demo audio renders on mount. */
export const DemoAudioGateContext = createContext<DemoAudioGate | null>(null);

const subscribeNothing = () => () => {
  // No gate: always armed.
};

const useArmed = (): boolean => {
  const gate = useContext(DemoAudioGateContext);
  const read = () => gate?.armed ?? true;
  return useSyncExternalStore(gate?.subscribe ?? subscribeNothing, read, read);
};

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

/** Runs `render` once on the client, when armed, and keeps its result. */
const useRendered = <T>(render: () => Promise<T[]>): T[] => {
  const armed = useArmed();
  const [items, setItems] = useState<T[]>([]);

  useEffect(() => {
    if (!armed) {
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const rendered = await render();
        if (!cancelled) {
          setItems(rendered);
        }
      } catch {
        // Demo audio needs OfflineAudioContext; without it the preview stays empty.
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [armed, render]);

  return items;
};

/** Docs only: synthesised demo tracks with object URLs. */
export const useDemoTracks = (): DemoTrackSource[] => useRendered(renderTracks);

/** Docs only: synthesised demo sound effects as AudioBuffers. */
export const useDemoSounds = (): DemoSoundSource[] => useRendered(renderSounds);
