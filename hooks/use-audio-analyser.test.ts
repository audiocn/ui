import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAnalyserTap } from "@/hooks/use-audio-analyser";
import { peakDb, rmsDb } from "@/lib/audio/decibels";
import type { ChannelLevel, MeterFrame, VisualFrame } from "@/lib/audio/types";
import { advance, useFakeFrames } from "@/test/fake-frames";

beforeEach(() => {
  useFakeFrames();
});

afterEach(() => {
  vi.useRealTimers();
});

interface MockAnalyser {
  fftSize: number;
  readonly frequencyBinCount: number;
  smoothingTimeConstant: number;
  getFloatFrequencyData: ReturnType<typeof vi.fn>;
  getFloatTimeDomainData: ReturnType<typeof vi.fn>;
}

const createMockContext = (
  leftSamples: Float32Array,
  rightSamples: Float32Array
) => {
  const analysers: MockAnalyser[] = [];
  const createAnalyser = vi.fn(() => {
    const index = analysers.length;
    const samples = index === 0 ? leftSamples : rightSamples;
    const analyser: MockAnalyser = {
      fftSize: 2048,
      get frequencyBinCount() {
        return this.fftSize / 2;
      },
      getFloatFrequencyData: vi.fn((out: Float32Array) => out.fill(-48)),
      getFloatTimeDomainData: vi.fn((out: Float32Array) => {
        out.set(samples.subarray(0, out.length));
      }),
      smoothingTimeConstant: 0.8,
    };
    analysers.push(analyser);
    return analyser;
  });

  const splitter = {
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const node = {
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const context = {
    createAnalyser,
    createChannelSplitter: vi.fn(() => splitter),
    sampleRate: 48_000,
  };

  return {
    analysers,
    context: context as unknown as BaseAudioContext,
    node: node as unknown as AudioNode,
    nodeMock: node,
    splitter,
  };
};

describe("createAnalyserTap", () => {
  it("defaults to fftSize 1024 and allows overriding to 2048", () => {
    const samples = new Float32Array(2048).fill(0.5);
    const defaultMock = createMockContext(samples, samples);
    const defaultTap = createAnalyserTap(defaultMock.context, defaultMock.node);
    expect(defaultMock.analysers[0]?.fftSize).toBe(1024);
    defaultTap.dispose();

    const customMock = createMockContext(samples, samples);
    const customTap = createAnalyserTap(customMock.context, customMock.node, {
      fftSize: 2048,
    });
    expect(customMock.analysers[0]?.fftSize).toBe(2048);
    customTap.dispose();
  });

  it("connects the stereo mix analyser lazily only while visual subscribers exist", () => {
    const left = Float32Array.from(
      { length: 1024 },
      (_, i) => Math.sin(i * 0.1) * 0.5
    );
    const right = Float32Array.from(
      { length: 1024 },
      (_, i) => Math.cos(i * 0.1) * 0.25
    );
    const mock = createMockContext(left, right);
    const tap = createAnalyserTap(mock.context, mock.node, {
      channels: "stereo",
    });

    // Only L/R analysers exist and only the splitter is connected to the source.
    expect(mock.analysers).toHaveLength(2);
    expect(mock.nodeMock.connect).toHaveBeenCalledTimes(1);
    expect(mock.nodeMock.connect).toHaveBeenCalledWith(mock.splitter);

    const seenLevels: ChannelLevel[][] = [];
    const unsubMeter = tap.meter.subscribe((frame: MeterFrame) => {
      seenLevels.push([...frame.channels]);
    });
    advance(32);

    // Still no mix analyser when only meter subscribers are active.
    expect(mock.analysers).toHaveLength(2);
    expect(mock.nodeMock.connect).toHaveBeenCalledTimes(1);
    expect(seenLevels.length).toBeGreaterThanOrEqual(2);
    // Reused channel level objects across ticks.
    expect(seenLevels[0]?.[0]).toBe(seenLevels[1]?.[0]);
    expect(seenLevels[0]?.[1]).toBe(seenLevels[1]?.[1]);
    // Matches exact peakDb/rmsDb numbers.
    expect(seenLevels[0]?.[0]?.peakDb).toBe(peakDb(left));
    expect(seenLevels[0]?.[0]?.rmsDb).toBe(rmsDb(left));
    expect(seenLevels[0]?.[1]?.peakDb).toBe(peakDb(right));
    expect(seenLevels[0]?.[1]?.rmsDb).toBe(rmsDb(right));

    // Subscribing a visual consumer lazily creates and connects the mix analyser.
    const visualFrames: VisualFrame[] = [];
    const unsubVisual = tap.visual.subscribe((frame) => {
      visualFrames.push(frame);
    });
    expect(mock.analysers).toHaveLength(3);
    const mixAnalyser = mock.analysers.at(2);
    expect(mock.nodeMock.connect).toHaveBeenCalledWith(mixAnalyser);

    advance(16);
    expect(visualFrames.length).toBeGreaterThanOrEqual(1);
    expect(mixAnalyser?.getFloatFrequencyData).toHaveBeenCalled();

    // Unsubscribing the visual consumer disconnects the mix analyser again.
    unsubVisual();
    expect(mock.nodeMock.disconnect).toHaveBeenCalledWith(mixAnalyser);

    unsubMeter();
    tap.dispose();
  });
});
