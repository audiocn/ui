import type { ScoreV2 } from "@/lib/walzer/score";

/** The format scripts/build-walzer-songs.mjs writes to public/walzer/songs/. */
export const SONG_FORMAT = "audiocn-walzer-song@1";

export interface WalzerSample {
  /** Asset id the score's events name. */
  id: string;
  /** Path relative to the Walzer base URL, such as `audio/uzu-hh-0.flac`. */
  file: string;
  sampleRate: number;
  frames: number;
  channels: number;
  license: string;
}

export interface WalzerSongTrack {
  name: string;
  /** Intensity from which the track plays (0 plays it always). */
  intensity: number;
}

export interface WalzerSong {
  format: typeof SONG_FORMAT;
  id: string;
  title: string;
  bpm: number;
  bars: number;
  seconds: number;
  /** The Walzer commit the score was compiled with. */
  walzer: string;
  tracks: WalzerSongTrack[];
  samples: WalzerSample[];
  score: ScoreV2;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Checks a fetched song file before any of it reaches the engine. */
export const parseWalzerSong = (value: unknown): WalzerSong => {
  if (!isObject(value) || value.format !== SONG_FORMAT) {
    throw new Error(`Not a ${SONG_FORMAT} file.`);
  }
  const { score, tracks, samples, seconds, bpm, bars } = value;
  const valid =
    isObject(score) &&
    score.version === 2 &&
    Array.isArray(score.events) &&
    Array.isArray(score.tracks) &&
    Array.isArray(tracks) &&
    tracks.length === score.tracks.length &&
    tracks.length > 0 &&
    Array.isArray(samples) &&
    typeof seconds === "number" &&
    seconds > 0 &&
    typeof bpm === "number" &&
    bpm > 0 &&
    typeof bars === "number" &&
    bars > 0;
  if (!valid) {
    throw new Error("The song file is missing its score, tracks or samples.");
  }
  return value as unknown as WalzerSong;
};
