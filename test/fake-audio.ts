import { vi } from "vitest";

/** An AudioParam that records its automation calls. */
export const fakeParam = (value = 1) => ({
  cancelScheduledValues: vi.fn(),
  setTargetAtTime: vi.fn(),
  setValueAtTime: vi.fn(),
  value,
});

const fakeNode = () => ({ connect: vi.fn(), disconnect: vi.fn() });

const fakeBuffer = (length: number, sampleRate: number) => {
  const samples = new Float32Array(length);
  return { getChannelData: (_channel: number) => samples, length, sampleRate };
};

const fakeBufferSource = () => ({
  ...fakeNode(),
  addEventListener: vi.fn(),
  buffer: null as ReturnType<typeof fakeBuffer> | null,
  loop: false,
  playbackRate: fakeParam(),
  start: vi.fn(),
  stop: vi.fn(),
});

/** Makes a node and keeps it in `list`, for tests to inspect. */
const kept =
  <T>(list: T[], make: () => T) =>
  () => {
    const node = make();
    list.push(node);
    return node;
  };

/**
 * Just enough of an AudioContext for hooks that build graphs: every node
 * records connect/disconnect, and gains, buffer sources, analysers, filters,
 * compressors and panners are kept in lists of those names for inspection.
 */
export const createFakeAudioContext = () => {
  const clock = { now: 0 };
  const gains: ReturnType<typeof fakeGain>[] = [];
  const sources: ReturnType<typeof fakeBufferSource>[] = [];
  const fakeGain = () => ({ ...fakeNode(), gain: fakeParam() });
  const fakeAnalyser = () => ({
    ...fakeNode(),
    fftSize: 2048,
    get frequencyBinCount(): number {
      return this.fftSize / 2;
    },
    getFloatFrequencyData: vi.fn(),
    getFloatTimeDomainData: vi.fn(),
    smoothingTimeConstant: 0,
  });
  const fakeFilter = () => ({
    ...fakeNode(),
    Q: fakeParam(1),
    frequency: fakeParam(350),
    gain: fakeParam(0),
    type: "lowpass" as BiquadFilterType,
  });
  const fakeCompressor = () => ({
    ...fakeNode(),
    attack: fakeParam(0.003),
    knee: fakeParam(30),
    ratio: fakeParam(12),
    release: fakeParam(0.25),
    threshold: fakeParam(-24),
  });
  const fakePanner = () => ({ ...fakeNode(), pan: fakeParam(0) });
  const analysers: ReturnType<typeof fakeAnalyser>[] = [];
  const filters: ReturnType<typeof fakeFilter>[] = [];
  const compressors: ReturnType<typeof fakeCompressor>[] = [];
  const panners: ReturnType<typeof fakePanner>[] = [];
  const context = {
    addEventListener: vi.fn(),
    createAnalyser: kept(analysers, fakeAnalyser),
    createBiquadFilter: kept(filters, fakeFilter),
    createBuffer: vi.fn(
      (_channels: number, length: number, sampleRate: number) =>
        fakeBuffer(length, sampleRate)
    ),
    createBufferSource: () => {
      const source = fakeBufferSource();
      sources.push(source);
      return source;
    },
    createChannelSplitter: () => fakeNode(),
    createDynamicsCompressor: kept(compressors, fakeCompressor),
    createGain: () => {
      const gain = fakeGain();
      gains.push(gain);
      return gain;
    },
    createMediaElementSource: vi.fn(() => fakeNode()),
    createMediaStreamDestination: () => ({
      ...fakeNode(),
      stream: { id: "destination" },
    }),
    createMediaStreamSource: vi.fn(() => fakeNode()),
    createStereoPanner: kept(panners, fakePanner),
    get currentTime() {
      return clock.now;
    },
    destination: fakeNode(),
    removeEventListener: vi.fn(),
    resume: vi.fn(() => Promise.resolve()),
    sampleRate: 48_000,
    state: "running" as AudioContextState,
  };
  return {
    analysers,
    clock,
    compressors,
    context: context as unknown as AudioContext,
    fake: context,
    filters,
    gains,
    panners,
    sources,
  };
};
