import { act, renderHook } from "@testing-library/react";
import { describe, it, expect } from "vitest";

import { useMixSet } from "@/components/blocks/mix-set/use-mix-set";
import { useMixer } from "@/hooks/use-mixer";
import { mixerChannelsFor } from "@/lib/mix-set/controls";
import { KANAL_FABLE } from "@/lib/mix-set/kanal-fable";

import {
  displayedBeat,
  clicks,
  bindings,
  faderDb,
  taper,
  rotate,
  seekTime,
  headroom,
  shortcut,
} from "./controls";

const key = (value: string) => new KeyboardEvent("keydown", { key: value });
describe("desk gestures", () => {
  it("tracks the audio law through silence, unity and headroom", () => {
    expect(faderDb(-1)).toBe(-Infinity);
    expect(faderDb(0)).toBe(-Infinity);
    expect(faderDb(0.375)).toBe(-15);
    expect(faderDb(0.761)).toBe(0);
    expect(faderDb(0.76, true)).toBe(0);
    expect(faderDb(0.763)).toBe(0.5);
    expect(faderDb(2)).toBe(6);
    expect(faderDb(taper.toPosition(headroom))).toBe(-2);
    expect(faderDb(taper.toPosition(-2.3), true)).toBe(-2.3);
  });
  it("snaps pan around center and quantizes intensity independently", () => {
    expect(rotate(0.5, 4, true)).toBe(0);
    expect(rotate(0.5, 40, true)).toBe(0.5);
    expect(rotate(0.5, -100, true)).toBe(-1);
    expect(rotate(0.7, 80, false)).toBe(1);
    expect(rotate(0.7, -16, false)).toBe(0.6);
  });
  it("seeks whole beats without crossing the loop boundary", () => {
    expect(seekTime(-1)).toBe(0);
    expect(seekTime(1)).toBeCloseTo(KANAL_FABLE.seconds - 60 / 104);
  });
  it("keeps a seek rounded to an audio sample on the intended beat", () => {
    const secondBar = (4 * 60) / 104;
    expect(displayedBeat(Math.round(secondBar * 44_100) / 44_100)).toBeCloseTo(
      secondBar
    );
    expect(displayedBeat(secondBar - 0.01)).toBeCloseTo((3 * 60) / 104);
  });
  it("preserves focused keyboard controls and bar shortcuts", () => {
    const slider = document.createElement("input");
    slider.type = "range";
    expect(shortcut(key("Home"), slider)).toBeNull();
    expect(shortcut(key(" "), document.createElement("button"))).toBeNull();
    expect(shortcut(key(" "), slider)).toBe("toggle");
    expect(shortcut(key("Home"), document.body)).toBe("stop");
    expect(shortcut(key("["), slider)).toBe("previous-bar");
    expect(shortcut(key("]"), slider)).toBe("next-bar");
  });
});

it.each(["touch", "mouse"])(
  "only resets after two short, stationary %s clicks",
  (pointerType) => {
    const tap = clicks<string>();
    const point = (timeStamp: number, clientY = 30) => ({
      clientX: 12,
      clientY,
      pointerType,
      timeStamp,
    });
    tap.down(point(0));
    tap.move(point(30, 60));
    expect(tap.up("gain", point(70))).toBe(false);
    tap.down(point(90));
    expect(tap.up("gain", point(110))).toBe(false);
    tap.down(point(120));
    tap.move(point(130, 20));
    expect(tap.up("gain", point(145, 20))).toBe(false);
    tap.down(point(160));
    expect(tap.up("gain", point(170))).toBe(false);
    tap.down(point(180));
    expect(tap.up("gain", point(190))).toBe(true);
    tap.down(point(220));
    expect(tap.up("gain", point(230))).toBe(false);
    tap.down(point(250));
    expect(tap.up("pan", point(260))).toBe(false);
    tap.cancel();
    tap.down(point(280));
    expect(tap.up("pan", point(290))).toBe(false);
    tap.down(point(800));
    expect(tap.up("pan", point(810))).toBe(false);
  }
);

it("binds desk and keyboard controls to the same mixer and arrangement", () => {
  const song = KANAL_FABLE;
  const { result } = renderHook(() => {
    const mixer = useMixer({
      channels: mixerChannelsFor(song),
      master: { gainDb: -5 },
    });
    const mix = useMixSet({ mixerState: mixer.state, song });
    return bindings(mix, mixer);
  });
  const { master, intensity, strips } = result.current;
  expect(master.reset).toBe(-2);
  expect(strips[0].pan.text).toBe("Center");
  expect(strips[1].dim).toBe(false);
  act(() => {
    master.set(master.reset);
    intensity.set(0.35);
    strips[0].gain.set(-8);
    strips[0].pan.set(-0.4);
    strips[0].solo.press();
  });
  expect(result.current.master.value).toBe(-2);
  expect(result.current.intensity.text).toBe("35%");
  expect(result.current.strips[0]).toMatchObject({
    gain: { value: -8 },
    pan: { text: "40% L" },
    solo: { on: true },
  });
  expect(result.current.strips[1].dim).toBe(true);
  act(() => {
    result.current.strips[0].solo.press();
    result.current.strips[1].mute.press();
    result.current.strips[1].pan.set(0.5);
    result.current.mute.press();
  });
  expect(result.current.strips[1]).toMatchObject({
    dim: false,
    mute: { on: true },
    pan: { text: "50% R" },
  });
  expect(result.current.mute.on).toBe(true);
});
