/**
 * Demo audio for the docs, synthesised in the browser with an
 * OfflineAudioContext. No audio files ship with the docs, so every preview is
 * covered by the project's MIT licence. The home page's "Work, work" pad is the
 * one recorded exception; see license.md.
 */

const SAMPLE_RATE = 44_100;
const BITS_PER_SAMPLE = 16;
const MAX_16_BIT = 0x7f_ff;

export interface DemoTrack {
  id: string;
  title: string;
  artist: string;
  duration: number;
}

export interface DemoSound {
  id: string;
  label: string;
  hotkey: string;
  accent: string;
}

export const DEMO_TRACKS: DemoTrack[] = [
  {
    artist: "audiocn",
    duration: 19.2,
    id: "night-drive",
    title: "Night Drive",
  },
  { artist: "audiocn", duration: 24, id: "low-tide", title: "Low Tide" },
  { artist: "audiocn", duration: 13.7, id: "arcade", title: "Arcade" },
];

export const DEMO_SOUNDS: DemoSound[] = [
  { accent: "oklch(0.7 0.2 30)", hotkey: "1", id: "airhorn", label: "Airhorn" },
  {
    accent: "oklch(0.75 0.15 85)",
    hotkey: "2",
    id: "applause",
    label: "Applause",
  },
  { accent: "oklch(0.7 0.15 250)", hotkey: "3", id: "ding", label: "Ding" },
  { accent: "oklch(0.7 0.2 320)", hotkey: "4", id: "laser", label: "Laser" },
  {
    accent: "oklch(0.72 0.17 150)",
    hotkey: "5",
    id: "success",
    label: "Success",
  },
  { accent: "oklch(0.65 0.2 20)", hotkey: "6", id: "fail", label: "Fail" },
  { accent: "oklch(0.7 0.1 200)", hotkey: "7", id: "whoosh", label: "Whoosh" },
  {
    accent: "oklch(0.68 0.16 60)",
    hotkey: "8",
    id: "drumroll",
    label: "Drum roll",
  },
];

type Render = (context: OfflineAudioContext) => void;

const noiseBuffer = (context: BaseAudioContext, seconds: number) => {
  const buffer = context.createBuffer(
    1,
    Math.ceil(seconds * context.sampleRate),
    context.sampleRate
  );
  const data = buffer.getChannelData(0);
  let seed = 7;
  for (let index = 0; index < data.length; index += 1) {
    seed = (seed * 16_807) % 2_147_483_647;
    data[index] = (seed / 2_147_483_647) * 2 - 1;
  }
  return buffer;
};

const envelope = (
  param: AudioParam,
  start: number,
  peak: number,
  attack: number,
  decay: number
) => {
  param.setValueAtTime(0.0001, start);
  param.exponentialRampToValueAtTime(peak, start + attack);
  param.exponentialRampToValueAtTime(0.0001, start + attack + decay);
};

const tone = (
  context: OfflineAudioContext,
  destination: AudioNode,
  options: {
    type: OscillatorType;
    frequency: number;
    start: number;
    peak: number;
    attack: number;
    decay: number;
    endFrequency?: number;
    detune?: number;
  }
) => {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = options.type;
  oscillator.frequency.setValueAtTime(options.frequency, options.start);
  if (options.endFrequency) {
    oscillator.frequency.exponentialRampToValueAtTime(
      options.endFrequency,
      options.start + options.attack + options.decay
    );
  }
  oscillator.detune.value = options.detune ?? 0;
  envelope(
    gain.gain,
    options.start,
    options.peak,
    options.attack,
    options.decay
  );
  oscillator.connect(gain).connect(destination);
  oscillator.start(options.start);
  oscillator.stop(options.start + options.attack + options.decay + 0.05);
};

const noiseHit = (
  context: OfflineAudioContext,
  destination: AudioNode,
  start: number,
  {
    peak,
    decay,
    filter,
    frequency,
  }: {
    peak: number;
    decay: number;
    filter: BiquadFilterType;
    frequency: number;
  }
) => {
  const source = context.createBufferSource();
  source.buffer = noiseBuffer(context, decay + 0.05);
  const biquad = context.createBiquadFilter();
  biquad.type = filter;
  biquad.frequency.value = frequency;
  const gain = context.createGain();
  envelope(gain.gain, start, peak, 0.002, decay);
  source.connect(biquad).connect(gain).connect(destination);
  source.start(start);
};

const kick = (
  context: OfflineAudioContext,
  destination: AudioNode,
  start: number,
  peak = 0.9
) =>
  tone(context, destination, {
    attack: 0.002,
    decay: 0.35,
    endFrequency: 40,
    frequency: 150,
    peak,
    start,
    type: "sine",
  });

const hat = (
  context: OfflineAudioContext,
  destination: AudioNode,
  start: number,
  peak = 0.15
) =>
  noiseHit(context, destination, start, {
    decay: 0.05,
    filter: "highpass",
    frequency: 7000,
    peak,
  });

const snare = (
  context: OfflineAudioContext,
  destination: AudioNode,
  start: number,
  peak = 0.4
) => {
  noiseHit(context, destination, start, {
    decay: 0.18,
    filter: "bandpass",
    frequency: 1800,
    peak,
  });
  tone(context, destination, {
    attack: 0.002,
    decay: 0.12,
    frequency: 190,
    peak: peak * 0.6,
    start,
    type: "triangle",
  });
};

const midi = (note: number) => 440 * 2 ** ((note - 69) / 12);

const drumPattern = (
  context: OfflineAudioContext,
  destination: AudioNode,
  { bpm, bars, swing = 0 }: { bpm: number; bars: number; swing?: number }
) => {
  const beat = 60 / bpm;
  for (let bar = 0; bar < bars; bar += 1) {
    for (let step = 0; step < 8; step += 1) {
      const time =
        (bar * 4 + step / 2) * beat + (step % 2 === 1 ? swing * beat : 0);
      if (step === 0 || step === 5) {
        kick(context, destination, time);
      }
      if (step === 2 || step === 6) {
        snare(context, destination, time);
      }
      hat(context, destination, time, step % 2 === 0 ? 0.12 : 0.07);
    }
  }
};

const chordProgression = (
  context: OfflineAudioContext,
  destination: AudioNode,
  {
    chords,
    beatsPerChord,
    bpm,
    type,
    peak,
  }: {
    chords: number[][];
    beatsPerChord: number;
    bpm: number;
    type: OscillatorType;
    peak: number;
  }
) => {
  const beat = 60 / bpm;
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 1800;
  filter.connect(destination);
  for (const [index, chord] of chords.entries()) {
    const start = index * beatsPerChord * beat;
    for (const note of chord) {
      for (const detune of [-7, 7]) {
        tone(context, filter, {
          attack: 0.4,
          decay: beatsPerChord * beat,
          detune,
          frequency: midi(note),
          peak,
          start,
          type,
        });
      }
    }
    tone(context, destination, {
      attack: 0.02,
      decay: beatsPerChord * beat * 0.9,
      frequency: midi((chord[0] ?? 48) - 12),
      peak: peak * 2.2,
      start,
      type: "sine",
    });
  }
};

const TRACKS: Record<string, { seconds: number; render: Render }> = {
  arcade: {
    render: (context) => {
      const bpm = 140;
      const beat = 60 / bpm;
      const notes = [72, 76, 79, 84, 79, 76, 72, 67];
      for (let step = 0; step < 64; step += 1) {
        const root = [0, 0, 5, 7][Math.floor(step / 16) % 4] ?? 0;
        tone(context, context.destination, {
          attack: 0.005,
          decay: beat / 2,
          frequency: midi((notes[step % notes.length] ?? 72) + root),
          peak: 0.08,
          start: (step * beat) / 2,
          type: "square",
        });
      }
      drumPattern(context, context.destination, { bars: 8, bpm });
    },
    seconds: 13.7,
  },
  "low-tide": {
    render: (context) => {
      const bpm = 80;
      chordProgression(context, context.destination, {
        beatsPerChord: 4,
        bpm,
        chords: [
          [57, 60, 64, 67],
          [53, 57, 60, 64],
          [55, 59, 62, 65],
          [52, 55, 59, 62],
          [57, 60, 64, 67],
          [53, 57, 60, 64],
          [55, 59, 62, 65],
          [52, 55, 59, 62],
        ],
        peak: 0.03,
        type: "triangle",
      });
      drumPattern(context, context.destination, { bars: 8, bpm, swing: 0.08 });
    },
    seconds: 24,
  },
  "night-drive": {
    render: (context) => {
      const bpm = 100;
      chordProgression(context, context.destination, {
        beatsPerChord: 4,
        bpm,
        chords: [
          [50, 53, 57, 60],
          [46, 50, 53, 57],
          [48, 52, 55, 59],
          [45, 48, 52, 55],
          [50, 53, 57, 60],
          [46, 50, 53, 57],
          [48, 52, 55, 59],
          [45, 48, 52, 55],
        ],
        peak: 0.025,
        type: "sawtooth",
      });
      drumPattern(context, context.destination, { bars: 8, bpm });
    },
    seconds: 19.2,
  },
};

const SOUNDS: Record<string, { seconds: number; render: Render }> = {
  airhorn: {
    render: (context) => {
      for (const frequency of [440, 554, 659]) {
        for (const start of [0, 0.35]) {
          tone(context, context.destination, {
            attack: 0.02,
            decay: start === 0 ? 0.28 : 0.9,
            frequency,
            peak: 0.12,
            start,
            type: "sawtooth",
          });
        }
      }
    },
    seconds: 1.4,
  },
  applause: {
    render: (context) => {
      for (let clap = 0; clap < 60; clap += 1) {
        const start = ((clap * 0.037) % 2) + (clap % 7) * 0.003;
        noiseHit(context, context.destination, start, {
          decay: 0.06,
          filter: "bandpass",
          frequency: 1200 + (clap % 5) * 300,
          peak: 0.25 * (1 - start / 2.4),
        });
      }
    },
    seconds: 2.4,
  },
  ding: {
    render: (context) => {
      for (const [index, ratio] of [1, 2.76, 5.4].entries()) {
        tone(context, context.destination, {
          attack: 0.002,
          decay: 1.6 / (index + 1),
          frequency: 880 * ratio,
          peak: 0.3 / (index + 1),
          start: 0,
          type: "sine",
        });
      }
    },
    seconds: 1.7,
  },
  drumroll: {
    render: (context) => {
      for (let hit = 0; hit < 40; hit += 1) {
        snare(context, context.destination, hit * 0.045, 0.1 + hit * 0.007);
      }
      kick(context, context.destination, 1.85);
      noiseHit(context, context.destination, 1.85, {
        decay: 0.9,
        filter: "highpass",
        frequency: 5000,
        peak: 0.3,
      });
    },
    seconds: 2.8,
  },
  fail: {
    render: (context) => {
      for (const [index, note] of [67, 66, 65, 64].entries()) {
        tone(context, context.destination, {
          attack: 0.01,
          decay: index === 3 ? 0.9 : 0.3,
          frequency: midi(note - 12),
          peak: 0.2,
          start: index * 0.3,
          type: "triangle",
        });
      }
    },
    seconds: 2,
  },
  laser: {
    render: (context) => {
      for (const start of [0, 0.18]) {
        tone(context, context.destination, {
          attack: 0.005,
          decay: 0.22,
          endFrequency: 180,
          frequency: 1800,
          peak: 0.2,
          start,
          type: "square",
        });
      }
    },
    seconds: 0.5,
  },
  success: {
    render: (context) => {
      for (const [index, note] of [72, 76, 79, 84].entries()) {
        tone(context, context.destination, {
          attack: 0.005,
          decay: index === 3 ? 0.8 : 0.25,
          frequency: midi(note),
          peak: 0.2,
          start: index * 0.09,
          type: "triangle",
        });
      }
    },
    seconds: 1.3,
  },
  whoosh: {
    render: (context) => {
      const source = context.createBufferSource();
      source.buffer = noiseBuffer(context, 1.2);
      const filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.value = 2;
      filter.frequency.setValueAtTime(300, 0);
      filter.frequency.exponentialRampToValueAtTime(4000, 0.6);
      filter.frequency.exponentialRampToValueAtTime(600, 1.1);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, 0);
      gain.gain.exponentialRampToValueAtTime(0.5, 0.55);
      gain.gain.exponentialRampToValueAtTime(0.0001, 1.15);
      source.connect(filter).connect(gain).connect(context.destination);
      source.start(0);
    },
    seconds: 1.2,
  },
};

/** The longest a slice of demo audio work waits for an idle moment. */
const IDLE_TIMEOUT_MS = 1000;
/** Samples converted per slice of WAV encoding: well under 50 ms at 4x CPU. */
const ENCODE_SLICE = 131_072;
/** Placeholder tracks: silent, at a low rate so they cost almost nothing. */
const PLACEHOLDER_RATE = 8000;

// Demo audio is prepared in slices. Normally each slice waits for an idle
// moment, so preparing never blocks the page; once someone acts on a demo
// that isn't ready, `hurryDemoAudio` runs the remaining slices back to back.
let hurried = false;
let jobs = 0;
const idleWaiters = new Set<() => void>();

const nextSlice = (): Promise<void> =>
  // An idle callback or a timer resumes the slice, so it needs its own promise.
  // oxlint-disable-next-line promise/avoid-new
  new Promise((resolve) => {
    if (hurried || typeof requestIdleCallback !== "function") {
      setTimeout(resolve, 0);
      return;
    }
    let handle = 0;
    const resume = () => {
      idleWaiters.delete(resume);
      cancelIdleCallback(handle);
      resolve();
    };
    handle = requestIdleCallback(resume, { timeout: IDLE_TIMEOUT_MS });
    idleWaiters.add(resume);
  });

/**
 * Runs pending demo audio work now instead of in idle time: someone is
 * waiting for it. Stays in effect until the work in flight is done.
 */
export const hurryDemoAudio = () => {
  hurried = true;
  for (const resume of idleWaiters) {
    resume();
  }
};

const job = async <T>(work: () => Promise<T>): Promise<T> => {
  jobs += 1;
  try {
    return await work();
  } finally {
    jobs -= 1;
    if (jobs === 0) {
      hurried = false;
    }
  }
};

const writeWavHeader = (
  view: DataView,
  {
    channels,
    frames,
    sampleRate,
  }: { channels: number; frames: number; sampleRate: number }
) => {
  const bytesPerSample = BITS_PER_SAMPLE / 8;
  const dataSize = frames * channels * bytesPerSample;
  const writeText = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.codePointAt(index) ?? 0);
    }
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, BITS_PER_SAMPLE, true);
  writeText(36, "data");
  view.setUint32(40, dataSize, true);
};

const toSample = (value: number) => {
  let clamped = value;
  if (value > 1) {
    clamped = 1;
  } else if (value < -1) {
    clamped = -1;
  }
  return Math.round(clamped * MAX_16_BIT);
};

/** Converts mono samples to 16-bit, one slice at a time. */
const encodeFrom = async (
  data: Float32Array,
  samples: Int16Array,
  start: number
): Promise<void> => {
  if (start >= data.length) {
    return;
  }
  await nextSlice();
  const end = Math.min(data.length, start + ENCODE_SLICE);
  for (let frame = start; frame < end; frame += 1) {
    samples[frame] = toSample(data[frame] ?? 0);
  }
  await encodeFrom(data, samples, end);
};

const encodeWav = async (buffer: AudioBuffer): Promise<Blob> => {
  // The demo recipes render mono.
  const frames = buffer.length;
  const view = new DataView(new ArrayBuffer(44 + frames * 2));
  writeWavHeader(view, { channels: 1, frames, sampleRate: buffer.sampleRate });
  // 16-bit samples written through a typed array instead of a DataView call
  // per sample. Typed arrays use the platform's byte order, and every
  // platform browsers run on is little-endian, as WAV requires.
  const samples = new Int16Array(view.buffer, 44, frames);
  await encodeFrom(buffer.getChannelData(0), samples, 0);
  return new Blob([view], { type: "audio/wav" });
};

const renderCache = new Map<string, Promise<AudioBuffer>>();
const urlCache = new Map<string, Promise<string>>();

const renderBuffer = (
  key: string,
  recipe: { seconds: number; render: Render }
) => {
  const cached = renderCache.get(key);
  if (cached) {
    return cached;
  }
  const render = async () => {
    await nextSlice();
    const context = new OfflineAudioContext(
      1,
      Math.ceil(recipe.seconds * SAMPLE_RATE),
      SAMPLE_RATE
    );
    recipe.render(context);
    // Rendering itself runs off the main thread.
    return await context.startRendering();
  };
  const rendering = job(render);
  renderCache.set(key, rendering);
  return rendering;
};

const soundBuffers = new Map<string, AudioBuffer>();

/**
 * The AudioBuffer a demo sound plays from: silent until the sound is
 * rendered, then filled in place. A soundboard that keeps its own list of
 * sounds, or a pad pressed early, plays the real sound once it's ready
 * without being handed a new buffer.
 */
const soundBufferFor = (id: string): AudioBuffer | null => {
  const recipe = SOUNDS[id];
  if (!recipe || typeof AudioBuffer !== "function") {
    return null;
  }
  let buffer = soundBuffers.get(id);
  if (!buffer) {
    buffer = new AudioBuffer({
      length: Math.ceil(recipe.seconds * SAMPLE_RATE),
      sampleRate: SAMPLE_RATE,
    });
    soundBuffers.set(id, buffer);
  }
  return buffer;
};

const soundRenders = new Map<string, Promise<AudioBuffer>>();

/** Renders a demo sound effect into its AudioBuffer. */
export const renderDemoSound = (id: string): Promise<AudioBuffer> => {
  const recipe = SOUNDS[id];
  if (!recipe) {
    return Promise.reject(new Error(`Unknown demo sound: ${id}`));
  }
  const cached = soundRenders.get(id);
  if (cached) {
    return cached;
  }
  const render = async () => {
    const rendered = await renderBuffer(`sound:${id}`, recipe);
    const buffer = soundBufferFor(id);
    if (!buffer) {
      return rendered;
    }
    buffer.copyToChannel(rendered.getChannelData(0), 0);
    return buffer;
  };
  const rendering = render();
  soundRenders.set(id, rendering);
  return rendering;
};

/** Renders a demo track and returns an object URL for an audio element. */
export const renderDemoTrackUrl = (id: string): Promise<string> => {
  const cached = urlCache.get(id);
  if (cached) {
    return cached;
  }
  const recipe = TRACKS[id];
  if (!recipe) {
    return Promise.reject(new Error(`Unknown demo track: ${id}`));
  }
  const render = async () => {
    const buffer = await renderBuffer(`track:${id}`, recipe);
    const wav = await encodeWav(buffer);
    return URL.createObjectURL(wav);
  };
  const url = job(render);
  urlCache.set(id, url);
  return url;
};

const placeholderUrls = new Map<string, string>();

/**
 * A silent stand-in for a demo track, as long as the real one, so a player
 * shows its controls and duration while the track is prepared. Costs no
 * synthesis: the samples are an empty buffer.
 */
export const placeholderTrackUrl = (id: string): string | null => {
  const track = DEMO_TRACKS.find((item) => item.id === id);
  if (!track || typeof URL.createObjectURL !== "function") {
    return null;
  }
  let url = placeholderUrls.get(id);
  if (!url) {
    const frames = Math.ceil(track.duration * PLACEHOLDER_RATE);
    const header = new DataView(new ArrayBuffer(44));
    writeWavHeader(header, {
      channels: 1,
      frames,
      sampleRate: PLACEHOLDER_RATE,
    });
    url = URL.createObjectURL(
      new Blob([header, new ArrayBuffer(frames * 2)], { type: "audio/wav" })
    );
    placeholderUrls.set(id, url);
  }
  return url;
};

/**
 * A demo sound's buffer before it is rendered: silent, so its pad is ready to
 * press, and filled with the sound in place once it is.
 */
export const placeholderSound = (id: string): AudioBuffer | null =>
  soundBufferFor(id);
