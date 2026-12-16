// Splits a Walzer score into stems the engine can play side by side. Adapted from
// `waveformStem` in Walzer's src/backends/waveform.ts (MIT, Copyright (c) 2026 Dominik
// Scholz; see ./README.md), changed from a silent preview to playback: a stem keeps its
// tracks' events as written (sends, cuts and all), keeps other tracks' sidechain
// triggers silenced so its ducking still happens, and leaves the master to audiocn.
import { NEUTRAL_MASTER } from "@/lib/walzer/score";
import type { EventV2, ParamValue, ScoreV2 } from "@/lib/walzer/score";
import type { WalzerSong } from "@/lib/walzer/song";

/** How many engines play the song: one per track, one per intensity layer, or one. */
export type StemLayout = "stems" | "groups" | "mix";

/** Tried in this order; the first that fits the audio budget plays. */
export const LAYOUT_ORDER: readonly StemLayout[] = ["stems", "groups", "mix"];

export interface LayoutOutput {
  /** Strip id: the track name, `layer-<n>` or `mix`. */
  id: string;
  /** Track indexes this output plays. */
  tracks: number[];
}

const duckTargets = (value: ParamValue | undefined): number[] => {
  if (Array.isArray(value)) {
    return value;
  }
  return typeof value === "number" ? [value] : [];
};

const silenced = (event: EventV2): EventV2 => {
  const { delay: _delay, room: _room, cut: _cut, ...rest } = event.p ?? {};
  return { ...event, p: { ...rest, postgain: 0 } };
};

/** Shortest gate the placeholder notes get, in seconds. */
const PLACEHOLDER_SECONDS = 0.0001;

/**
 * Stands in for another track's note. The engine seeds each voice's randomness (unison
 * phases, noise, sample-and-hold) from the note's index in the score, so a stem keeps
 * every index where the mix has it: other tracks' notes become this silent blip.
 */
const placeholder = (event: EventV2): EventV2 => ({
  d: PLACEHOLDER_SECONDS,
  p: { gain: 0, postgain: 0 },
  src: { wave: "sine" },
  t: event.t,
  track: event.track,
});

/**
 * The score with only `tracks` audible. Other tracks' notes that duck a bus these
 * tracks play on stay, silenced, so the ducking still happens; the rest become silent
 * placeholders at the same index. Everything per note is linear across tracks, so the
 * stems of a song sum back to its mix before the master, sample for sample.
 */
export const splitScore = (
  score: ScoreV2,
  tracks: readonly number[]
): ScoreV2 => {
  const mine = new Set(tracks);
  const buses = new Set<number>();
  for (const event of score.events) {
    if (mine.has(event.track)) {
      buses.add(event.bus ?? 0);
    }
  }
  const events = score.events.map((event) => {
    if (mine.has(event.track)) {
      return event;
    }
    const ducksMine = duckTargets(event.p?.duckbus).some((bus) =>
      buses.has(Number(bus))
    );
    return ducksMine ? silenced(event) : placeholder(event);
  });
  return { ...score, events, master: NEUTRAL_MASTER };
};

/** The outputs of a layout, in output order. */
export const layoutOutputs = (
  song: Pick<WalzerSong, "tracks">,
  layout: StemLayout
): LayoutOutput[] => {
  const all = song.tracks.map((_, index) => index);
  if (layout === "mix") {
    return [{ id: "mix", tracks: all }];
  }
  if (layout === "stems") {
    return song.tracks.map((track, index) => ({
      id: track.name,
      tracks: [index],
    }));
  }
  const layers = [...new Set(song.tracks.map((track) => track.intensity))]
    .toSorted((a, b) => a - b)
    .map((intensity, layer) => ({
      id: `layer-${layer + 1}`,
      tracks: all.filter((index) => song.tracks[index].intensity === intensity),
    }));
  return layers;
};

/** The score each output of a layout plays. */
export const layoutScores = (
  song: Pick<WalzerSong, "tracks" | "score">,
  layout: StemLayout
): ScoreV2[] =>
  layoutOutputs(song, layout).map((output) =>
    splitScore(song.score, output.tracks)
  );

/**
 * The first layout whose measured share of the audio block fits the budget. A layout
 * that was not measured is skipped; the single mix is the fallback.
 */
export const pickLayout = (
  costs: Partial<Record<StemLayout, number>>,
  budget: number
): StemLayout => {
  for (const layout of LAYOUT_ORDER) {
    const cost = costs[layout];
    if (cost !== undefined && cost <= budget) {
      return layout;
    }
  }
  return "mix";
};

/**
 * Where the busiest `window` seconds of the loop start, by note onsets: the part of the
 * song to time the engines on, so a quiet intro does not hide the cost of the drop.
 */
export const busiestWindow = (score: ScoreV2, window = 1): number => {
  const onsets = score.events.map((event) => event.t);
  let best = 0;
  let bestCount = -1;
  let end = 0;
  for (let start = 0; start < onsets.length; start += 1) {
    while (end < onsets.length && onsets[end] < onsets[start] + window) {
      end += 1;
    }
    if (end - start > bestCount) {
      bestCount = end - start;
      best = onsets[start];
    }
  }
  return Math.min(best, Math.max(0, score.seconds - window));
};
