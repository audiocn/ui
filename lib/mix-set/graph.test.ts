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
    const { graph, meters } = setup();
    const relay = meters.strip("sub").meter;
    const listener = vi.fn();
    const unsubscribe = relay.subscribe(listener);
    graph.connectOutput({ connect: vi.fn() } as unknown as AudioNode, 0, "sub");
    graph.dispose();
    expect(meters.strip("sub").meter).toBe(relay);
    unsubscribe();
  });

  it("plays a song without a master stage straight to its fader", () => {
    const { audio } = setup(null);
    expect(audio.gains).toHaveLength(2);
    expect(audio.gains[0].connect).toHaveBeenCalledWith(audio.gains[1]);
  });
});
