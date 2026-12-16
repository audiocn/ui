import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { isChannelAudible } from "@/hooks/use-mixer";
import type { MixerState } from "@/hooks/use-mixer";
import {
  audibleLayers,
  barBeatAt,
  initialLayout,
  isStripDimmed,
  scopeMixerState,
  clampIntensity,
  formatBarBeat,
  formatClock,
  mixerChannelsFor,
  shortcutFor,
  stepSeconds,
  stripsFor,
} from "@/lib/mix-set/controls";
import type { ShortcutTarget } from "@/lib/mix-set/controls";
import { KANAL_FABLE } from "@/lib/mix-set/kanal-fable";
import { parseWalzerSong } from "@/lib/walzer/song";
import { layoutOutputs } from "@/lib/walzer/stems";

const song = KANAL_FABLE;
const BEAT = 60 / 104;
const NO_MODIFIERS = { altKey: false, ctrlKey: false, metaKey: false };
const PLAIN: ShortcutTarget = {
  isContentEditable: false,
  role: null,
  tagName: "DIV",
};

describe("Kanal (Fable) descriptor", () => {
  const compiled = parseWalzerSong(
    JSON.parse(
      readFileSync(
        path.join(process.cwd(), "public/walzer/songs/kanal-fable.json"),
        "utf-8"
      )
    )
  );

  it("matches the compiled song", () => {
    expect(song.tracks.map(({ id }) => id)).toEqual(
      compiled.tracks.map(({ name }) => name)
    );
    expect(song.bpm).toBe(compiled.bpm);
    expect(song.bars).toBe(compiled.bars);
    expect(song.seconds).toBeCloseTo(compiled.seconds, 6);
  });

  it("names the strips the engine's layouts make", () => {
    for (const layout of ["stems", "groups", "mix"] as const) {
      expect(stripsFor(song, layout).map(({ id }) => id)).toEqual(
        layoutOutputs(compiled, layout).map(({ id }) => id)
      );
    }
  });

  it("puts each track in the layer of its intensity", () => {
    for (const [index, track] of song.tracks.entries()) {
      expect(song.layers[track.layer].intensity).toBe(
        compiled.tracks[index].intensity
      );
    }
  });
});

describe("strips", () => {
  it("lists every track for stems, layers for groups, one for the mix", () => {
    expect(stripsFor(song, "stems")).toHaveLength(10);
    expect(stripsFor(song, "groups")).toEqual([
      { description: "Sub, Pad", id: "layer-1", title: "Low" },
      { description: "Seq, Drip", id: "layer-2", title: "Synths" },
      {
        description: "Kick, Snare, Hats, Toms",
        id: "layer-3",
        title: "Drums",
      },
      { description: "Bell, Lead", id: "layer-4", title: "Top" },
    ]);
    expect(stripsFor(song, "mix")).toEqual([
      { description: "Every track", id: "mix", title: "Mix" },
    ]);
  });

  it("gives the mixer a channel for every strip of every layout", () => {
    expect(mixerChannelsFor(song)).toHaveLength(10 + 4 + 1);
  });
});

describe("intensity", () => {
  it("clamps to 0..1", () => {
    expect(clampIntensity(1.5)).toBe(1);
    expect(clampIntensity(-1)).toBe(0);
    expect(clampIntensity(Number.NaN)).toBe(0);
  });

  it("counts the layers that play", () => {
    expect(audibleLayers(song, 0)).toBe(1);
    expect(audibleLayers(song, 0.3)).toBe(2);
    expect(audibleLayers(song, 0.7)).toBe(4);
  });
});

describe("position", () => {
  it("reads bar and beat, 1-based", () => {
    expect(barBeatAt(0, song)).toEqual({ bar: 1, beat: 1 });
    expect(barBeatAt(BEAT * 5.5, song)).toEqual({ bar: 2, beat: 2 });
    expect(formatBarBeat(barBeatAt(song.seconds - 0.01, song))).toBe("24.4");
  });

  it("holds the last beat right up to the wrap", () => {
    expect(barBeatAt(song.seconds, song)).toEqual({ bar: 24, beat: 4 });
    expect(barBeatAt(song.seconds - 1e-7, song)).toEqual({ bar: 24, beat: 4 });
  });

  it("formats the clock", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(55.38)).toBe("0:55");
    expect(formatClock(61)).toBe("1:01");
  });

  it("steps on the beat grid and wraps around the loop", () => {
    expect(stepSeconds(BEAT * 2.4, 1, song)).toBeCloseTo(BEAT * 3);
    expect(stepSeconds(0, -1, song)).toBeCloseTo(song.seconds - BEAT);
    expect(stepSeconds(song.seconds - BEAT, 4, song)).toBeCloseTo(BEAT * 3);
  });
});

describe("shortcutFor", () => {
  it("maps the mix set's keys", () => {
    expect(shortcutFor(" ", PLAIN, NO_MODIFIERS)).toBe("toggle");
    expect(shortcutFor("Home", PLAIN, NO_MODIFIERS)).toBe("stop");
    expect(shortcutFor("[", PLAIN, NO_MODIFIERS)).toBe("previous-bar");
    expect(shortcutFor("]", PLAIN, NO_MODIFIERS)).toBe("next-bar");
    expect(shortcutFor("a", PLAIN, NO_MODIFIERS)).toBeNull();
  });

  it("leaves Space to a focused button, but plays from a fader", () => {
    const button = { ...PLAIN, tagName: "BUTTON" };
    const fader = { ...PLAIN, role: "slider" };
    const range = { ...PLAIN, tagName: "INPUT", type: "range" };
    expect(shortcutFor(" ", button, NO_MODIFIERS)).toBeNull();
    expect(shortcutFor(" ", fader, NO_MODIFIERS)).toBe("toggle");
    expect(shortcutFor(" ", range, NO_MODIFIERS)).toBe("toggle");
    expect(shortcutFor("Home", button, NO_MODIFIERS)).toBe("stop");
  });

  it("leaves Home to a fader or slider", () => {
    expect(
      shortcutFor("Home", { ...PLAIN, role: "slider" }, NO_MODIFIERS)
    ).toBeNull();
    expect(
      shortcutFor(
        "Home",
        { ...PLAIN, tagName: "INPUT", type: "range" },
        NO_MODIFIERS
      )
    ).toBeNull();
  });

  it("ignores a held Space or Home, but lets [ and ] repeat", () => {
    const held = { ...NO_MODIFIERS, repeat: true };
    expect(shortcutFor(" ", PLAIN, held)).toBeNull();
    expect(shortcutFor("Home", PLAIN, held)).toBeNull();
    expect(shortcutFor("]", PLAIN, held)).toBe("next-bar");
  });

  it("takes [ and ] typed with AltGr, but not with Ctrl or Cmd alone", () => {
    const altGr = { ...NO_MODIFIERS, altKey: true, ctrlKey: true };
    expect(shortcutFor("[", PLAIN, altGr)).toBe("previous-bar");
    expect(shortcutFor("]", PLAIN, { ...NO_MODIFIERS, altKey: true })).toBe(
      "next-bar"
    );
    expect(
      shortcutFor("]", PLAIN, { ...NO_MODIFIERS, ctrlKey: true })
    ).toBeNull();
    expect(
      shortcutFor("]", PLAIN, { ...NO_MODIFIERS, metaKey: true })
    ).toBeNull();
  });

  it("leaves Shift+Space to the browser", () => {
    expect(
      shortcutFor(" ", PLAIN, { ...NO_MODIFIERS, shiftKey: true })
    ).toBeNull();
  });

  it("never takes keys from a field or with a modifier", () => {
    const field = { ...PLAIN, tagName: "INPUT", type: "text" };
    expect(shortcutFor(" ", field, NO_MODIFIERS)).toBeNull();
    expect(shortcutFor("]", field, NO_MODIFIERS)).toBeNull();
    expect(
      shortcutFor(" ", { ...PLAIN, isContentEditable: true }, NO_MODIFIERS)
    ).toBeNull();
    expect(
      shortcutFor(" ", PLAIN, { ...NO_MODIFIERS, ctrlKey: true })
    ).toBeNull();
  });
});

describe("strips on screen", () => {
  const state: MixerState = {
    channels: [
      {
        gainDb: 0,
        id: "sub",
        monitor: false,
        muted: false,
        pan: 0,
        solo: true,
      },
      {
        gainDb: 0,
        id: "layer-1",
        monitor: false,
        muted: false,
        pan: 0,
        solo: false,
      },
      {
        gainDb: 0,
        id: "layer-2",
        monitor: false,
        muted: true,
        pan: 0,
        solo: false,
      },
    ],
    master: { gainDb: 0, muted: false },
  };

  it("starts on a forced layout, or on stems for auto", () => {
    expect(initialLayout("auto")).toBe("stems");
    expect(initialLayout("groups")).toBe("groups");
    expect(initialLayout("mix")).toBe("mix");
  });

  it("lets a hidden strip's solo silence nothing on screen", () => {
    expect(isChannelAudible(state, "layer-1")).toBe(false);
    const scoped = scopeMixerState(state, ["layer-1", "layer-2"]);
    expect(isChannelAudible(scoped, "layer-1")).toBe(true);
    expect(isStripDimmed(scoped, "layer-1")).toBe(false);
  });

  it("dims a strip only for a solo on screen, never a muted one", () => {
    const soloed = scopeMixerState(
      {
        ...state,
        channels: state.channels.map((item) =>
          item.id === "layer-1" ? { ...item, solo: true } : item
        ),
      },
      ["layer-1", "layer-2"]
    );
    expect(isStripDimmed(soloed, "layer-1")).toBe(false);
    expect(isStripDimmed(soloed, "layer-2")).toBe(false);
    const both = scopeMixerState(
      {
        ...state,
        channels: [
          ...state.channels,
          {
            gainDb: 0,
            id: "layer-3",
            monitor: false,
            muted: false,
            pan: 0,
            solo: false,
          },
        ].map((item) =>
          item.id === "layer-1" ? { ...item, solo: true } : item
        ),
      },
      ["layer-1", "layer-3"]
    );
    expect(isStripDimmed(both, "layer-3")).toBe(true);
  });
});
