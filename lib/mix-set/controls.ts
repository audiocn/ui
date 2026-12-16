// The mix set's controls as plain functions: how a control's value becomes an engine
// or graph parameter, how the position reads, and which keys do what. No audio here.
import { isChannelAudible } from "@/hooks/use-mixer";
import type { MixerChannelInit, MixerState } from "@/hooks/use-mixer";
import type { StemLayout } from "@/lib/walzer/stems";

export interface MixSetTrack {
  /** The track's name in the score, and its strip id in the stems layout. */
  id: string;
  title: string;
  description: string;
  /** Index into `layers`. */
  layer: number;
}

export interface MixSetLayer {
  /** Strip id in the layers layout: `layer-<n>`, as `layoutOutputs` names it. */
  id: string;
  title: string;
  /** Intensity from which the layer plays. */
  intensity: number;
}

export interface MixSetSong {
  id: string;
  title: string;
  bpm: number;
  bars: number;
  beatsPerBar: number;
  seconds: number;
  tracks: MixSetTrack[];
  layers: MixSetLayer[];
  credit: { song: string; author: string; license: string };
}

export interface MixSetStripInfo {
  id: string;
  title: string;
  description: string;
}

/** Strip id for the whole song in the single-engine layout. */
export const MIX_STRIP_ID = "mix";

/** The strips a layout shows, in order. Before the engine loads, the stems layout. */
export const stripsFor = (
  song: MixSetSong,
  layout: StemLayout
): MixSetStripInfo[] => {
  if (layout === "mix") {
    return [{ description: "Every track", id: MIX_STRIP_ID, title: "Mix" }];
  }
  if (layout === "groups") {
    return song.layers.map((layer) => ({
      description: song.tracks
        .filter((track) => song.layers[track.layer] === layer)
        .map((track) => track.title)
        .join(", "),
      id: layer.id,
      title: layer.title,
    }));
  }
  return song.tracks.map(({ description, id, title }) => ({
    description,
    id,
    title,
  }));
};

/** The layout shown before the engine picks one: a forced layout, or stems for auto. */
export const initialLayout = (layout: StemLayout | "auto"): StemLayout =>
  layout === "auto" ? "stems" : layout;

/**
 * The mixer's state for the strips on screen. The mixer keeps a channel for every
 * strip of every layout, so a solo left on a hidden strip (from before the engine
 * chose fewer strips, or from a saved mix) must not silence the ones you can see.
 */
export const scopeMixerState = (
  state: MixerState,
  ids: readonly string[]
): MixerState => ({
  ...state,
  channels: state.channels.filter((channel) => ids.includes(channel.id)),
});

/** Silenced only because another strip on screen is soloed. */
export const isStripDimmed = (scoped: MixerState, id: string): boolean => {
  const channel = scoped.channels.find((item) => item.id === id);
  return Boolean(channel && !channel.muted && !isChannelAudible(scoped, id));
};

/** One mixer channel for every strip any layout can show. */
export const mixerChannelsFor = (song: MixSetSong): MixerChannelInit[] => [
  ...song.tracks.map(({ id }) => ({ id })),
  ...song.layers.map(({ id }) => ({ id })),
  { id: MIX_STRIP_ID },
];

export const clampIntensity = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

/** Tracks that play at `intensity`, by the layers' thresholds. */
export const audibleLayers = (song: MixSetSong, intensity: number): number =>
  song.layers.filter((layer) => layer.intensity <= intensity).length;

export const beatSeconds = (song: Pick<MixSetSong, "bpm">): number =>
  60 / song.bpm;

export interface BarBeat {
  /** 1-based bar. */
  bar: number;
  /** 1-based beat in the bar. */
  beat: number;
}

export const barBeatAt = (
  seconds: number,
  song: Pick<MixSetSong, "bpm" | "beatsPerBar" | "bars">
): BarBeat => {
  const lastBeat = song.bars * song.beatsPerBar - 1;
  // The last beat holds right up to the wrap, so the display never flashes the
  // next bar's first beat before it shows bar 1 again.
  const beats = Math.min(
    lastBeat,
    Math.max(0, Math.floor(seconds / beatSeconds(song) + 1e-6))
  );
  const bar = Math.floor(beats / song.beatsPerBar);
  return { bar: bar + 1, beat: (beats % song.beatsPerBar) + 1 };
};

const pad = (value: number) => String(value).padStart(2, "0");

/** "09.2": bar 9, beat 2. */
export const formatBarBeat = ({ bar, beat }: BarBeat): string =>
  `${pad(bar)}.${beat}`;

/** "0:53" */
export const formatClock = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${pad(whole % 60)}`;
};

/**
 * Where a step of `beats` from `seconds` lands, snapped to the beat grid and wrapped
 * around the loop, like a looping song's own playhead.
 */
export const stepSeconds = (
  seconds: number,
  beats: number,
  song: Pick<MixSetSong, "bpm" | "seconds">
): number => {
  const beat = beatSeconds(song);
  const total = Math.round(song.seconds / beat);
  const at = Math.round(seconds / beat) + beats;
  const wrapped = ((at % total) + total) % total;
  return wrapped * beat;
};

export type MixSetAction =
  | "toggle"
  | "stop"
  | "previous-bar"
  | "next-bar"
  | null;

/** Fields that take typing: every key is theirs. */
const TEXT_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const TEXT_ROLES = new Set(["textbox", "spinbutton", "combobox", "searchbox"]);
/** Controls that Space presses. */
const PRESS_TAGS = new Set(["BUTTON", "A", "SUMMARY"]);
const PRESS_ROLES = new Set([
  "button",
  "switch",
  "checkbox",
  "radio",
  "link",
  "menuitem",
  "option",
  "tab",
]);
/** Controls that Home and End move. */
const RANGE_ROLES = new Set(["slider", "scrollbar"]);

export interface ShortcutTarget {
  tagName: string;
  role: string | null;
  isContentEditable: boolean;
  /** An input's `type`, so a range input counts as a slider, not a field. */
  type?: string;
}

/** Input types that are controls, not fields to type in. */
const INPUT_CONTROLS: Record<string, string> = {
  button: "button",
  checkbox: "checkbox",
  radio: "radio",
  range: "slider",
  reset: "button",
  submit: "button",
};

const KEY_ACTIONS: Record<string, MixSetAction> = {
  " ": "toggle",
  Home: "stop",
  "[": "previous-bar",
  "]": "next-bar",
};

export interface ShortcutModifiers {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey?: boolean;
  /** True for a key held down: it repeats steps, but never toggles. */
  repeat?: boolean;
}

/** Keys typed as characters, which AltGr layouts reach with Alt or Ctrl+Alt. */
const CHARACTER_KEYS = new Set(["[", "]"]);

const modifiersAllow = (key: string, modifiers: ShortcutModifiers) => {
  if (modifiers.metaKey) {
    return false;
  }
  if (CHARACTER_KEYS.has(key)) {
    // AltGr arrives as Alt (macOS) or Ctrl+Alt (Windows, Linux); plain Ctrl is a
    // browser shortcut.
    return !modifiers.ctrlKey || modifiers.altKey;
  }
  // Shift+Space scrolls up; leave it, and any other chord, to the browser.
  return !(modifiers.altKey || modifiers.ctrlKey || modifiers.shiftKey);
};

/**
 * The mix set's shortcut for a key, or null. Space plays and pauses, Home goes back to
 * the start, [ and ] step a bar. A key the focused control uses itself stays that
 * control's: typing in a field, Space on a button, Home on a fader. Space on a fader
 * still plays, as in a desk. Holding Space or Home does not repeat them.
 */
export const shortcutFor = (
  key: string,
  target: ShortcutTarget,
  modifiers: ShortcutModifiers
): MixSetAction => {
  const action = KEY_ACTIONS[key] ?? null;
  if (!(action && modifiersAllow(key, modifiers))) {
    return null;
  }
  if (modifiers.repeat && (action === "toggle" || action === "stop")) {
    return null;
  }
  const inputRole =
    target.tagName === "INPUT" ? INPUT_CONTROLS[target.type ?? "text"] : null;
  const role = target.role ?? inputRole ?? "";
  const takesTyping =
    target.isContentEditable ||
    (TEXT_TAGS.has(target.tagName) && !inputRole) ||
    TEXT_ROLES.has(role);
  if (takesTyping) {
    return null;
  }
  const pressable = PRESS_TAGS.has(target.tagName) || PRESS_ROLES.has(role);
  if (key === " " && pressable) {
    return null;
  }
  if (key === "Home" && RANGE_ROLES.has(role)) {
    return null;
  }
  return action;
};
