import { describe, expect, it, vi } from "vitest";

import { mixerReducer } from "@/hooks/use-mixer";
import type { MixerState } from "@/hooks/use-mixer";
import { dbToGain } from "@/lib/audio/decibels";
import {
  createMixSetGraph,
  createMixSetMeters,
  RAMP_SECONDS,
} from "@/lib/mix-set/graph";
import type { MasterV2 } from "@/lib/walzer/score";
import { createFakeAudioContext } from "@/test/fake-audio";

const MASTER: MasterV2 = {
  ceiling: -1,
  compressor: {
    attack: 0.02,
    knee: 10,
    makeup: 0,
    ratio: 2.4,
    release: 0.15,
    threshold: -14,
  },
  dc: 5,
  gain: 1.1,
  limiter: "soft",
};

const STATE: MixerState = {
  channels: [
    {
      gainDb: -6,
      id: "sub",
      monitor: false,
      muted: false,
      pan: -0.5,
      solo: false,
    },
    { gainDb: 0, id: "pad", monitor: false, muted: false, pan: 0, solo: false },
  ],
  master: { gainDb: -2, muted: false },
};

/**
 * Gains are created in order: the master sum, the master fader (no makeup here), then
 * each strip's input and fader.
 */
const setup = (master: MasterV2 | null = MASTER) => {
  const audio = createFakeAudioContext();
  const meters = createMixSetMeters();
  const graph = createMixSetGraph(audio.context, meters, {
    master: master ?? undefined,
  });
  const engineNode = { connect: vi.fn(), disconnect: vi.fn() };
  return { audio, engineNode, graph, meters };
};

describe("createMixSetGraph", () => {
  it("rebuilds the song's master gain and leaves the fader silent until applied", () => {
    const { audio } = setup();
    const [sum, fader] = audio.gains;
    expect(sum.gain.value).toBe(1.1);
    expect(fader.gain.value).toBe(0);
    expect(fader.connect).toHaveBeenCalledWith(audio.fake.destination);
  });

  it("plugs each engine output into its own strip", () => {
    const { audio, engineNode, graph } = setup();
    graph.connectOutput(engineNode as unknown as AudioNode, 0, "sub");
    graph.connectOutput(engineNode as unknown as AudioNode, 1, "pad");
    const inputs = [audio.gains[2], audio.gains[4]];
    expect(engineNode.connect).toHaveBeenNthCalledWith(1, inputs[0], 0, 0);
    expect(engineNode.connect).toHaveBeenNthCalledWith(2, inputs[1], 1, 0);
  });

  it("ramps faders, pans and the master to the mixer's state", () => {
    const { audio, engineNode, graph } = setup();
    graph.connectOutput(engineNode as unknown as AudioNode, 0, "sub");
    graph.apply(STATE);
    const [, masterFader, , subFader] = audio.gains;
    expect(subFader.gain.setTargetAtTime).toHaveBeenLastCalledWith(
      dbToGain(-6),
      0,
      RAMP_SECONDS
    );
    expect(masterFader.gain.setTargetAtTime).toHaveBeenLastCalledWith(
      dbToGain(-2),
      0,
      RAMP_SECONDS
    );
    expect(audio.panners[0].pan.setTargetAtTime).toHaveBeenLastCalledWith(
      -0.5,
      0,
      RAMP_SECONDS
    );
  });

  it("silences a muted strip and a muted master", () => {
    const { audio, engineNode, graph } = setup();
    graph.connectOutput(engineNode as unknown as AudioNode, 0, "sub");
    graph.apply({
      channels: STATE.channels.map((item) =>
        item.id === "sub" ? { ...item, muted: true } : item
      ),
      master: { gainDb: 0, muted: true },
    });
    const [, masterFader, , subFader] = audio.gains;
    expect(subFader.gain.setTargetAtTime).toHaveBeenLastCalledWith(
      0,
      0,
      RAMP_SECONDS
    );
    expect(masterFader.gain.setTargetAtTime).toHaveBeenLastCalledWith(
      0,
      0,
      RAMP_SECONDS
    );
  });

  it("rebuilds the song's DC filter, compressor and limiter from its score", () => {
    const { audio } = setup();
    const [dc] = audio.filters;
    expect(dc.type).toBe("highpass");
    expect(dc.frequency.value).toBe(5);
    const [compressor, limiter] = audio.compressors;
    expect(compressor.threshold.value).toBe(-14);
    expect(compressor.ratio.value).toBe(2.4);
    expect(compressor.knee.value).toBe(10);
    expect(compressor.attack.value).toBe(0.02);
    expect(compressor.release.value).toBe(0.15);
    expect(limiter.threshold.value).toBe(-1);
    expect(limiter.ratio.value).toBe(20);
    // In order: sum, DC filter, compressor, limiter, fader.
    expect(audio.gains[0].connect).toHaveBeenCalledWith(dc);
    expect(dc.connect).toHaveBeenCalledWith(compressor);
    expect(compressor.connect).toHaveBeenCalledWith(limiter);
    expect(limiter.connect).toHaveBeenCalledWith(audio.gains[1]);
  });

  it("silences muted strips and strips a solo leaves out", () => {
    const { audio, engineNode, graph } = setup();
    graph.connectOutput(engineNode as unknown as AudioNode, 0, "sub");
    graph.connectOutput(engineNode as unknown as AudioNode, 1, "pad");
    const soloed = mixerReducer(STATE, {
      exclusive: true,
      id: "pad",
      solo: true,
      type: "solo",
    });
    graph.apply(soloed);
    const [subFader, padFader] = [audio.gains[3], audio.gains[5]];
    expect(subFader.gain.setTargetAtTime).toHaveBeenLastCalledWith(
      0,
      0,
      RAMP_SECONDS
    );
    expect(padFader.gain.setTargetAtTime).toHaveBeenLastCalledWith(
      1,
      0,
      RAMP_SECONDS
    );
  });

  it("feeds strip and master meters through relays that outlive the graph", () => {
    const { audio, engineNode, graph, meters } = setup();
    const relay = meters.strip("sub").meter;
    // A meter that is already on screen before the engine loads.
    const unsubscribe = relay.subscribe(vi.fn());
    const before = audio.analysers.length;
    graph.connectOutput(engineNode as unknown as AudioNode, 0, "sub");
    const [panner] = audio.panners;
    // The strip's stereo tap: a left and a right analyser behind a splitter.
    expect(audio.analysers.length - before).toBeGreaterThanOrEqual(2);
    const [sum] = audio.gains;
    const targets = panner.connect.mock.calls.map(([target]) => target);
    expect(targets).toContain(sum);
    expect(targets.some((target) => target !== sum)).toBe(true);
    graph.dispose();
    expect(meters.strip("sub").meter).toBe(relay);
    expect(panner.disconnect).toHaveBeenCalled();
    unsubscribe();
  });

  it("plays a song without a master stage straight to its fader", () => {
    const { audio } = setup(null);
    expect(audio.gains).toHaveLength(2);
    expect(audio.gains[0].connect).toHaveBeenCalledWith(audio.gains[1]);
  });
});
