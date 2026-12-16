// Kanal (Fable): B minor analog score (0-8 the tunnel, 8-16 drums and a lead,
// 16-24 everything, with the filter wide open). Chords: Bm Gmaj7 Em9 F#7.
// Intensity: sub and pad, then the sequence, the drums, the lead and bell.
import { note, rand, saw, sine, song, sound, stack } from "walzerjs";

const feel = (p, t, v, o) => p.nudge(rand.seed(o).range(0, t))
  .postgain(rand.seed(o + 0.53).range(1 - v, 1));
const comp = { threshold: -14, ratio: 2.4, attack: 0.02, release: 0.15 };
const master = { gain: 1.1, ceiling: -1, compressor: comp };
const open = saw.slow(24); // rises once over the loop, shut again at bar 0

// The sequence: sixteenths whose fifth note (c#5 d5 d5 c#5) is a slow tune.
const seq = feel(note(`<[b3 d4 f#4 b3 c#5 f#4 d4 f#4]*2!2
  [b3 d4 g4 b3 d5 g4 d4 f#4]*2!2 [b3 e4 g4 b3 d5 g4 e4 f#4]*2!2
  [a#3 c#4 f#4 a#3 c#5 f#4 c#4 e4]*2!2>`).sound("sawtooth").unison(2).detune(.1)
  .spread(.5).ftype("ladder").adsr(.003, .14, .15, .1).hpf(180)
  .lpf(open.exp(900, 2600)).lpq(4).lpenv(2).lpdecay(.09).drive(.6)
  .velocity("[1 .6 .75 .62 .95 .6 .72 .66]*2").chorus(.25).gain(1.3).pan(.42),
  .004, .08, .17).delay(.2).delaysync(3 / 16).delayfeedback(.35).room(.22);

// Drip: dotted eighths across the sixteenths, from bar 4. Its own bus, as
// its quarter-note delay on the sequence's line would bend every echo.
const drip = feel(note(`<[d6@3 b5@3 f#5@3 c#6@3 b5@3 f#5]!2
  [d6@3 b5@3 g5@3 f#6@3 b5@3 g5]!2 [e6@3 b5@3 g5@3 f#6@3 d6@3 g5]!2
  [c#6@3 a#5@3 f#5@3 e6@3 c#6@3 a#5]!2>`).sound("triangle").fm(1.6).fmh(2)
  .adsr(.002, .3, 0, .3).gate(.6).hpf(500).lpf(open.exp(1800, 7000))
  .gain(.36).pan(.7), .006, .14, .61).delay(.36).delaysync(1 / 4)
  .delayfeedback(.45)
  .room(.4).bus(2).during("4-24");

// Sub: eighths on the root, an octave pop before each bar line.
const sub = feel(note(`<[b1!6 b2 b1]!2 [g1!6 g2 g1]!2 [e2!6 e3 e2]!2
  [f#1!6 f#2 f#1] [f#1!4 f#2 a#1 c#2 f#2]>`).sound("sawtooth").ftype("ladder")
  .drive(1).adsr(.004, .12, .55, .05).hpf(36).lpf(open.exp(240, 520))
  .lpq(3).lpenv(2.2).lpdecay(.1).velocity("1 .7 .85 .7 .95 .7 .85 .75")
  .gain(1.2), .003, .06, .93).duck(.4, .14);

// Cold pad, then a bell tolling every other bar of the last section.
const pad = note(`<[f#3,b3,d4,f#4]!2 [f#3,b3,d4,g4]!2 [f#3,g3,b3,e4]!2
  [f#3,a#3,c#4,e4]!2>`).sound("supersaw").unison(5).detune(.22).spread(.95)
  .adsr(.6, .5, .8, 1).hpf(260).lpf(sine.slow(6).range(700, 2000))
  .phaser(0.12, 0.4, 1000, 600).chorus(.3).gain(.24).duck(.3, .25).room(.5);
const bell = note("<b4 ~ b4 ~ b4 ~ a#4 ~>").sound("tubularBells").hpf(350)
  .gain(.42).pan(.3).room(.6).during("16-24");

// Lead: a few long notes that end on the leading tone.
const lead = feel(note(`<[~@2 f#5@6] [g5@3 f#5@3 d5@2] [b4@6 ~@2]
  [~@4 b4@2 d5@2] [e5@6 f#5@2] [g5@4 e5@4] [f#5@3 e5@3 c#5@2] [a#4@6 ~@2]>`)
  .sound("pulse").pw(.2).unison(2).detune(.09).spread(.5).adsr(.04, .3, .7, .3)
  .vib(5, 0.14).hpf(300).lpf(2900).lpenv(1).triode(.25).chorus(.3).gain(.5)
  .pan(.56), .008, .08, 1.31).delay(.3).delaysync(3 / 16).delayfeedback(.42)
  .room(.45).during("8-24");

// Drums: a heartbeat from bar 0, half-time kit from 8, hats from 16.
const kick = feel(stack(sound("kick808 ~@2 kick808 ~@6 <~ kick808> ~@5")
  .lpf(140)
  .velocity("1 ~@2 .7 ~@6 .8 ~@5").gain(.3), sound("kick ~@2 kick ~@6 kick ~@5")
  .lpf(3800).velocity("1 ~@2 .72 ~@6 .9 ~@5").shape(.2).transient(.2).gain(.3)
  .during("8-24")), .004, .06, .11);
const snare = feel(stack(sound("~ snareElectronic").gain(.34),
  sound("~ <cp cp:1>").late(.003).hpf(280).gain(.26)), .008, .1, .43)
  .speed(rand.seed(1.23).range(.985, 1.015)).shape(.18).room(.7)
  .during("8-24");
const hats = feel(sound("[hh hh:3 hh:2 hh:1?0.3]!3 [hh hh:3 <oh:2 oh:1> hh:4]")
  .cut(1).velocity("[.9 .35 .65 .4]*4").hpf(2400).gain(.9), .009, .2, .73)
  .pan(rand.seed(2.31).range(.56, .68)).room(.15).during("16-24");
const toms = feel(sound("<~!7 [~@3 [ht mt lt lt]]>").hpf(65).lpf(4400)
  .shape(.16)
  .velocity("<~!7 [~@3 [.8 .9 1 .78]]>").pan("<~!7 [~@3 [.3 .45 .6 .72]]>")
  .gain(.34), .009, .14, 1.07).room(.55).during("8-24");

const hall = (x) => x.roomsize(3.6).roomlp(4200).roomdim(1000)
  .roompredelay(0.03);
export default song({ title: "Kanal (Fable)", each: hall, bpm: 104, bars: 24,
  seed: 11, master }, {
  sub,
  pad,
  0.25: { seq, drip },
  0.4: { kick, snare, hats, toms },
  0.55: { bell, lead },
});
