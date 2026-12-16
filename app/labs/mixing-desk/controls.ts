import type { MixSet } from "@/components/blocks/mix-set/use-mix-set";
import type { Mixer } from "@/hooks/use-mixer";
import { clamp, formatDb, SILENCE_DB } from "@/lib/audio/decibels";
import { resolveTaper } from "@/lib/audio/taper";
import { beatSeconds, formatClock, shortcutFor } from "@/lib/mix-set/controls";
import { KANAL_FABLE as song } from "@/lib/mix-set/kanal-fable";

export const taper = resolveTaper("audio", -60, 6);
export const headroom = -2;
const beat = beatSeconds(song);
const last = song.seconds - beat;
// Worklet seeks round to the nearest sample, sometimes just before the beat.
export const displayedBeat = (seconds: number) =>
  Math.min(last, Math.floor((seconds + 0.000025) / beat) * beat);
export const faderDb = (position: number, fine = false) => {
  if (position <= 0) {
    return SILENCE_DB;
  }
  if (Math.abs(position - taper.toPosition(0)) < 0.012) {
    return 0;
  }
  const steps = fine ? 10 : 2;
  return Math.round(taper.toValue(position) * steps) / steps;
};
export const rotate = (start: number, pixels: number, pan: boolean) => {
  const fraction = clamp(start + pixels / 160, 0, 1);
  if (!pan) {
    return Math.round(fraction * 100) / 100;
  }
  const value = Math.round((fraction * 2 - 1) * 20) / 20;
  return Math.abs(value) < 0.08 ? 0 : value;
};
export const seekTime = (fraction: number) =>
  Math.round(clamp(fraction, 0, 1) * (song.bars * song.beatsPerBar - 1)) * beat;
export const shortcut = (event: KeyboardEvent, target: HTMLElement) =>
  shortcutFor(
    event.key,
    {
      isContentEditable: target.isContentEditable,
      role: target.getAttribute("role"),
      tagName: target.tagName,
      type: target instanceof HTMLInputElement ? target.type : undefined,
    },
    event
  );

export interface Range {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  reset: number;
  set: (value: number) => void;
  text: string;
}
export interface Switch {
  label: string;
  on: boolean;
  press: () => void;
}
const volume = (
  name: string,
  value: number,
  set: Range["set"],
  reset = 0
): Range => ({
  label: `${name} volume`,
  max: 6,
  min: -60,
  reset,
  set,
  step: 0.5,
  text: formatDb(value, { floorDb: -60 }),
  value,
});
const button = (label: string, press: () => void, on = false): Switch => ({
  label,
  on,
  press,
});

export const bindings = (mix: MixSet, mixer: Mixer) => ({
  intensity: {
    label: "Intensity",
    max: 1,
    min: 0,
    reset: 0.7,
    set: mix.setIntensity,
    step: 0.01,
    text: `${Math.round(mix.intensity * 100)}%`,
    value: mix.intensity,
  },
  master: volume("Master", mixer.master.gainDb, mixer.setMasterGain, headroom),
  mute: button(
    "Mute master",
    () => mixer.setMasterMuted(!mixer.master.muted),
    mixer.master.muted
  ),
  next: button("Next bar", () => mix.stepBeats(song.beatsPerBar)),
  play: button(
    mix.status === "playing" ? "Pause" : "Play",
    mix.toggle,
    mix.status === "playing"
  ),
  position: {
    label: "Song position",
    max: last,
    min: 0,
    reset: 0,
    set: mix.seek,
    step: beat,
    text: formatClock(0),
    value: 0,
  },
  prev: button("Previous bar", () => mix.stepBeats(-song.beatsPerBar)),
  stop: button("Back to start", mix.stop),
  strips: mix.strips.map(({ id, title }) => {
    const channel = mixer.channel(id);
    if (!channel) {
      throw new Error(`Missing channel ${id}`);
    }
    const { pan, gainDb, muted, solo } = channel;
    return {
      dim: mix.isDimmed(id),
      gain: volume(title, gainDb, (value) => mixer.setGain(id, value)),
      id,
      mute: button(`Mute ${title}`, () => mixer.setMuted(id, !muted), muted),
      pan: {
        label: `${title} pan`,
        max: 1,
        min: -1,
        reset: 0,
        set: (value: number) => mixer.setPan(id, value),
        step: 0.05,
        text:
          pan === 0
            ? "Center"
            : `${Math.abs(Math.round(pan * 100))}% ${pan < 0 ? "L" : "R"}`,
        value: pan,
      },
      solo: button(`Solo ${title}`, () => mixer.setSolo(id, !solo), solo),
      title,
    };
  }),
});
export type Bindings = ReturnType<typeof bindings>;

// A drag cannot arm or complete a double-click, even if it returns to its origin.
type Contact = Pick<
  PointerEvent,
  "clientX" | "clientY" | "timeStamp" | "pointerType"
>;
const nearby = (a: Contact, b: Contact) =>
  a.pointerType === b.pointerType &&
  Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) < 5;

export const clicks = <T>() => {
  let first: { target: T; at: Contact } | undefined;
  let start: Contact | undefined;
  const cancel = () => {
    first = undefined;
    start = undefined;
  };
  return {
    cancel,
    down: (event: Contact) => {
      start = event;
    },
    move: (event: Contact) => {
      if (start && !nearby(start, event)) {
        cancel();
      }
      return !start;
    },
    up: (target: T, event: Contact) => {
      if (
        !start ||
        !nearby(start, event) ||
        event.timeStamp - start.timeStamp > 250
      ) {
        cancel();
        return false;
      }
      const reset =
        first !== undefined &&
        first.target === target &&
        nearby(first.at, start) &&
        start.timeStamp - first.at.timeStamp < 350;
      start = undefined;
      first = reset ? undefined : { at: event, target };
      return Boolean(reset);
    },
  };
};
