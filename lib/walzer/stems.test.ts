import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { NEUTRAL_MASTER } from "@/lib/walzer/score";
import type { EventV2, ScoreV2 } from "@/lib/walzer/score";
import { parseWalzerSong } from "@/lib/walzer/song";
import {
  busiestWindow,
  layoutOutputs,
  layoutScores,
  pickLayout,
  splitScore,
} from "@/lib/walzer/stems";

const event = (
  track: number,
  t: number,
  extra: Partial<EventV2> = {}
): EventV2 => ({ d: 0.1, src: { wave: "sawtooth" }, t, track, ...extra });

/** Kick (track 0) ducks bus 1, where the bass (track 1) plays; hats (2) are on bus 0. */
const SCORE: ScoreV2 = {
  bars: 1,
  bpm: 120,
  buses: [{}, {}],
  events: [
    event(0, 0, { p: { delay: 0.3, duckbus: 1, room: 0.2 } }),
    event(1, 0, { bus: 1 }),
    event(2, 0.25, { p: { cut: 1, room: 0.5 } }),
    event(0, 0.5, { p: { duckbus: [1] } }),
    event(1, 0.5, { bus: 1 }),
  ],
  master: {
    ceiling: -1,
    dc: 5,
    gain: 1.1,
    limiter: "soft",
  },
  seconds: 2,
  tracks: [
    { name: "kick" },
    { name: "bass" },
    { intensity: 0.4, name: "hats" },
  ],
  version: 2,
};

describe("splitScore", () => {
  it("keeps every event index, so the engine seeds each voice as in the mix", () => {
    for (const track of [0, 1, 2]) {
      const stem = splitScore(SCORE, [track]);
      expect(stem.events).toHaveLength(SCORE.events.length);
      expect(stem.events.map(({ t }) => t)).toEqual(
        SCORE.events.map(({ t }) => t)
      );
    }
  });

  it("keeps its own events as written", () => {
    const stem = splitScore(SCORE, [2]);
    expect(stem.events[2]).toBe(SCORE.events[2]);
  });

  it("keeps sidechain triggers for its buses, silenced and without sends", () => {
    const stem = splitScore(SCORE, [1]);
    expect(stem.events[0].p).toEqual({ duckbus: 1, postgain: 0 });
    expect(stem.events[3].p).toEqual({ duckbus: [1], postgain: 0 });
  });

  it("turns other tracks' notes into silent placeholders", () => {
    const stem = splitScore(SCORE, [2]);
    for (const index of [0, 1, 3, 4]) {
      expect(stem.events[index]).toMatchObject({
        p: { gain: 0, postgain: 0 },
        src: { wave: "sine" },
        track: SCORE.events[index].track,
      });
      expect(stem.events[index].d).toBeLessThan(0.001);
    }
  });

  it("leaves the master to audiocn and the rest of the score alone", () => {
    const stem = splitScore(SCORE, [0]);
    expect(stem.master).toEqual(NEUTRAL_MASTER);
    expect(stem.tracks).toBe(SCORE.tracks);
    expect(stem.buses).toBe(SCORE.buses);
    expect(SCORE.master?.gain).toBe(1.1);
  });
});

describe("layouts", () => {
  const song = {
    score: SCORE,
    tracks: SCORE.tracks.map(({ name, intensity }) => ({
      intensity: intensity ?? 0,
      name,
    })),
  };

  it("gives one output per track for stems", () => {
    expect(layoutOutputs(song, "stems")).toEqual([
      { id: "kick", tracks: [0] },
      { id: "bass", tracks: [1] },
      { id: "hats", tracks: [2] },
    ]);
  });

  it("groups tracks by intensity layer, quietest layer first", () => {
    expect(layoutOutputs(song, "groups")).toEqual([
      { id: "layer-1", tracks: [0, 1] },
      { id: "layer-2", tracks: [2] },
    ]);
  });

  it("plays everything in one output for the mix", () => {
    expect(layoutOutputs(song, "mix")).toEqual([
      { id: "mix", tracks: [0, 1, 2] },
    ]);
    const [mix] = layoutScores(song, "mix");
    expect(mix.events).toEqual(SCORE.events);
  });
});

describe("pickLayout", () => {
  it("keeps the first measured layout within the budget", () => {
    expect(pickLayout({ stems: 0.2 }, 0.35)).toBe("stems");
    expect(pickLayout({ groups: 0.3, stems: 0.6 }, 0.35)).toBe("groups");
  });

  it("falls back to the single mix", () => {
    expect(pickLayout({ groups: 0.5, stems: 0.9 }, 0.35)).toBe("mix");
    expect(pickLayout({}, 0.35)).toBe("mix");
  });
});

describe("busiestWindow", () => {
  it("finds where the densest second starts", () => {
    const score = {
      ...SCORE,
      events: [0.1, 3, 3.2, 3.4, 3.9, 5].map((t) => event(0, t)),
      seconds: 8,
    };
    expect(busiestWindow(score, 1)).toBe(3);
  });

  it("stays inside the loop", () => {
    const score = { ...SCORE, events: [event(0, 1.9)], seconds: 2 };
    expect(busiestWindow(score, 1)).toBe(1);
  });
});

describe("the committed Kanal (Fable) song", () => {
  const file = path.join(process.cwd(), "public/walzer/songs/kanal-fable.json");
  const song = parseWalzerSong(JSON.parse(readFileSync(file, "utf-8")));

  it("is the pinned Walzer build of the song", () => {
    const pin = JSON.parse(
      readFileSync(path.join(process.cwd(), "lib/walzer/pin.json"), "utf-8")
    );
    expect(song.walzer).toBe(pin.commit);
    expect(song.title).toBe("Kanal (Fable)");
    expect(song.bpm).toBe(104);
    expect(song.bars).toBe(24);
    expect(song.tracks.map(({ name }) => name)).toEqual([
      "sub",
      "pad",
      "seq",
      "drip",
      "kick",
      "snare",
      "hats",
      "toms",
      "bell",
      "lead",
    ]);
  });

  it("uses only self-hosted CC0 and Unlicense samples", () => {
    expect(song.samples).toHaveLength(16);
    for (const sample of song.samples) {
      expect(["CC0-1.0", "Unlicense"]).toContain(sample.license);
      expect(sample.file).toMatch(/^audio\/[\w-]+\.flac$/u);
    }
  });

  it("splits into four intensity layers", () => {
    expect(
      layoutOutputs(song, "groups").map(({ tracks }) =>
        tracks.map((index) => song.tracks[index].name)
      )
    ).toEqual([
      ["sub", "pad"],
      ["seq", "drip"],
      ["kick", "snare", "hats", "toms"],
      ["bell", "lead"],
    ]);
  });
});

describe("parseWalzerSong", () => {
  it("rejects files that are not compiled songs", () => {
    expect(() => parseWalzerSong({ format: "something-else" })).toThrow();
    expect(() =>
      parseWalzerSong({ format: "audiocn-walzer-song@1", score: {} })
    ).toThrow();
  });
});
