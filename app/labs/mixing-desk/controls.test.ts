import { describe, it, expect } from "vitest";

import { KANAL_FABLE } from "@/lib/mix-set/kanal-fable";

import {
  displayedBeat,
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
    expect(faderDb(0.76)).toBe(0);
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
