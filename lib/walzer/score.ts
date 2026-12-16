// Score v2 types, from Walzer's src/score/types.ts at the commit in ./pin.json.
// Walzer is MIT licensed, Copyright (c) 2026 Dominik Scholz; see ./README.md and
// public/walzer/LICENSE.txt. Only the fields the mix set reads or writes are kept; the
// engine reads the rest from the compiled JSON as it is.

export type ParamValue = number | string | number[];

export interface MasterV2 {
  gain: number;
  /** DC highpass corner in Hz; 0 turns it off. */
  dc: number;
  limiter: "soft" | "hard" | "none";
  /** Limiter ceiling in dBFS. */
  ceiling: number;
  compressor?: {
    threshold: number;
    ratio: number;
    knee: number;
    attack: number;
    release: number;
    makeup: number;
  };
}

export interface TrackV2 {
  name: string;
  /** Intensity from which the track plays; 0 or absent plays it always. */
  intensity?: number;
  gain?: number;
}

export interface EventV2 {
  /** Onset in seconds, 0 ≤ t < seconds. */
  t: number;
  /** Gate length in seconds. */
  d: number;
  track: number;
  bus?: number;
  src: Record<string, unknown>;
  note?: number;
  /** Voice controls that differ from their defaults, by canonical name. */
  p?: Record<string, ParamValue>;
}

export interface AssetV2 {
  sampleRate?: number;
  frames?: number;
  channels?: number;
  name?: string;
  license?: string;
}

export interface ScoreV2 {
  version: 2;
  title?: string;
  bpm: number;
  bars: number;
  seconds: number;
  loop?: boolean;
  seed?: number;
  beatsPerBar?: number;
  master?: MasterV2;
  tracks: TrackV2[];
  buses: Record<string, unknown>[];
  assets?: Record<string, AssetV2>;
  /** Sorted by `t`. */
  events: EventV2[];
}

/** A master that leaves the mix as it is: gain 1, no DC filter, no limiter. */
export const NEUTRAL_MASTER: MasterV2 = {
  ceiling: 0,
  dc: 0,
  gain: 1,
  limiter: "none",
};
