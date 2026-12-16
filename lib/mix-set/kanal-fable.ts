import type { MixSetSong } from "@/lib/mix-set/controls";

/**
 * What the mix set shows before the engine loads: the console is laid out and focusable
 * from the first render, and nothing is fetched until Play. It matches
 * public/walzer/songs/kanal-fable.json, which a unit test checks.
 */
export const KANAL_FABLE: MixSetSong = {
  bars: 24,
  beatsPerBar: 4,
  bpm: 104,
  credit: {
    author: "Dominik Scholz",
    license: "MIT",
    song: "Kanal (Fable)",
  },
  id: "kanal-fable",
  layers: [
    { id: "layer-1", intensity: 0, title: "Low" },
    { id: "layer-2", intensity: 0.25, title: "Synths" },
    { id: "layer-3", intensity: 0.4, title: "Drums" },
    { id: "layer-4", intensity: 0.55, title: "Top" },
  ],
  seconds: (24 * 4 * 60) / 104,
  title: "Kanal (Fable)",
  tracks: [
    { description: "Sawtooth bass", id: "sub", layer: 0, title: "Sub" },
    { description: "Supersaw chords", id: "pad", layer: 0, title: "Pad" },
    { description: "Sixteenth arp", id: "seq", layer: 1, title: "Seq" },
    { description: "FM counter arp", id: "drip", layer: 1, title: "Drip" },
    { description: "808 and punch", id: "kick", layer: 2, title: "Kick" },
    { description: "Snare and claps", id: "snare", layer: 2, title: "Snare" },
    { description: "Hi-hats", id: "hats", layer: 2, title: "Hats" },
    { description: "Tom fills", id: "toms", layer: 2, title: "Toms" },
    { description: "Tubular bell", id: "bell", layer: 3, title: "Bell" },
    { description: "Pulse lead", id: "lead", layer: 3, title: "Lead" },
  ],
};
