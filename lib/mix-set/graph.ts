// The mix set's Web Audio graph. Each engine output gets a strip (input, fader,
// panner, analyser tap); strips sum into the song's own master stage, rebuilt here from
// its score, then the master fader and the speakers:
//
//   output i → input → fader → panner ─┬─► sum → song gain → DC filter → compressor
//                              tap ◄───┘      → makeup → limiter → master fader → speakers
//                                                                    tap ◄──┘
import { createAnalyserTap } from "@/hooks/use-audio-analyser";
import type { AnalyserTap } from "@/hooks/use-audio-analyser";
import { isChannelAudible } from "@/hooks/use-mixer";
import type { MixerState } from "@/hooks/use-mixer";
import { dbToGain } from "@/lib/audio/decibels";
import { createFrameRelay } from "@/lib/audio/frame-source";
import type { FrameRelay } from "@/lib/audio/frame-source";
import type { MeterFrame, VisualFrame } from "@/lib/audio/types";
import type { MasterV2 } from "@/lib/walzer/score";

/** Fader and pan moves glide this long, so they never click. */
export const RAMP_SECONDS = 0.005;
const SQRT_HALF = Math.SQRT1_2;
/** A limiter on Web Audio's compressor: hard knee, fast attack. */
const LIMITER = { attack: 0.001, knee: 0, ratio: 20, release: 0.05 };
const TAP = { channels: "stereo", fftSize: 1024 } as const;

export interface MeterRelays {
  meter: FrameRelay<MeterFrame>;
  visual: FrameRelay<VisualFrame>;
}

/** Frame sources that exist before any audio, so meters can mount at once. */
export interface MixSetMeters {
  strip: (id: string) => MeterRelays;
  master: MeterRelays;
}

const createRelays = (): MeterRelays => ({
  meter: createFrameRelay<MeterFrame>(),
  visual: createFrameRelay<VisualFrame>(),
});

export const createMixSetMeters = (): MixSetMeters => {
  const strips = new Map<string, MeterRelays>();
  return {
    master: createRelays(),
    strip: (id) => {
      let entry = strips.get(id);
      if (!entry) {
        entry = createRelays();
        strips.set(id, entry);
      }
      return entry;
    },
  };
};

interface Strip {
  id: string;
  input: GainNode;
  fader: GainNode;
  panner: StereoPannerNode;
  tap: AnalyserTap;
}

export interface MixSetGraph {
  /** Where engine output `index` for strip `id` plugs in. */
  connectOutput: (source: AudioNode, index: number, id: string) => void;
  apply: (state: MixerState) => void;
  dispose: () => void;
}

const ramp = (param: AudioParam, value: number, context: BaseAudioContext) => {
  param.setTargetAtTime(value, context.currentTime, RAMP_SECONDS);
};

/** The song's master, as Walzer's engine would apply it, in Web Audio nodes. */
const buildMaster = (context: BaseAudioContext, master?: MasterV2) => {
  const nodes: AudioNode[] = [];
  const chain = (node: AudioNode) => {
    nodes.at(-1)?.connect(node);
    nodes.push(node);
    return node;
  };
  const sum = chain(context.createGain()) as GainNode;
  sum.gain.value = master?.gain ?? 1;
  if (master && master.dc > 0) {
    const dc = context.createBiquadFilter();
    dc.type = "highpass";
    dc.frequency.value = master.dc;
    dc.Q.value = SQRT_HALF;
    chain(dc);
  }
  if (master?.compressor) {
    const { attack, knee, makeup, ratio, release, threshold } =
      master.compressor;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = threshold;
    compressor.ratio.value = ratio;
    compressor.knee.value = knee;
    compressor.attack.value = attack;
    compressor.release.value = release;
    chain(compressor);
    if (makeup) {
      const gain = context.createGain();
      gain.gain.value = dbToGain(makeup);
      chain(gain);
    }
  }
  if (master && master.limiter !== "none") {
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = master.ceiling;
    limiter.knee.value = LIMITER.knee;
    limiter.ratio.value = LIMITER.ratio;
    limiter.attack.value = LIMITER.attack;
    limiter.release.value = LIMITER.release;
    chain(limiter);
  }
  const fader = chain(context.createGain()) as GainNode;
  // Built silent; apply() fades it in to the mixer's level.
  fader.gain.value = 0;
  return { fader, nodes, sum };
};

/**
 * Builds the graph on `context`. Taps feed `meters`, which keep their subscribers
 * when the graph is rebuilt.
 */
export const createMixSetGraph = (
  context: BaseAudioContext,
  meters: MixSetMeters,
  {
    master,
    destination = context.destination,
  }: { master?: MasterV2; destination?: AudioNode } = {}
): MixSetGraph => {
  const songMaster = buildMaster(context, master);
  songMaster.fader.connect(destination);
  const masterTap = createAnalyserTap(context, songMaster.fader, TAP);
  meters.master.meter.setSource(masterTap.meter);
  meters.master.visual.setSource(masterTap.visual);

  const strips = new Map<string, Strip>();
  let state: MixerState | null = null;

  const applyStrip = (strip: Strip) => {
    const channel = state?.channels.find(({ id }) => id === strip.id);
    if (!(state && channel)) {
      return;
    }
    const audible = isChannelAudible(state, strip.id);
    ramp(strip.fader.gain, audible ? dbToGain(channel.gainDb) : 0, context);
    ramp(strip.panner.pan, channel.pan, context);
  };

  const buildStrip = (id: string): Strip => {
    const input = context.createGain();
    const fader = context.createGain();
    const panner = context.createStereoPanner();
    // Built silent, so a muted strip never leaks before apply() sets its level.
    fader.gain.value = 0;
    input.connect(fader);
    fader.connect(panner);
    panner.connect(songMaster.sum);
    const tap = createAnalyserTap(context, panner, TAP);
    const relays = meters.strip(id);
    relays.meter.setSource(tap.meter);
    relays.visual.setSource(tap.visual);
    const strip = { fader, id, input, panner, tap };
    strips.set(id, strip);
    applyStrip(strip);
    return strip;
  };

  return {
    apply: (next) => {
      state = next;
      for (const strip of strips.values()) {
        applyStrip(strip);
      }
      ramp(
        songMaster.fader.gain,
        next.master.muted ? 0 : dbToGain(next.master.gainDb),
        context
      );
    },
    connectOutput: (source, index, id) => {
      const strip = strips.get(id) ?? buildStrip(id);
      source.connect(strip.input, index, 0);
    },
    dispose: () => {
      for (const strip of strips.values()) {
        strip.tap.dispose();
        strip.input.disconnect();
        strip.fader.disconnect();
        strip.panner.disconnect();
        const relays = meters.strip(strip.id);
        relays.meter.setSource(null);
        relays.visual.setSource(null);
      }
      strips.clear();
      masterTap.dispose();
      meters.master.meter.setSource(null);
      meters.master.visual.setSource(null);
      for (const node of songMaster.nodes) {
        node.disconnect();
      }
    },
  };
};
