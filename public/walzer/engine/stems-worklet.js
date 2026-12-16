// audiocn mix set: Walzer's Rust/WASM engine on the audio thread, one engine per stem.
//
// Adapted from Walzer's public/engine/worklet.js (MIT, Copyright (c) 2026 Dominik
// Scholz) at the commit in lib/walzer/pin.json. Walzer's worklet plays one engine into
// one stereo output; this one runs one engine per stem in the same WebAssembly instance
// (later engines share the first one's samples and rooms) and writes each stem to its
// own output, so audiocn can give every track a real strip, fader and meter.
//
// Messages in: load, play, pause, seek, intensity, dispose.
// Messages out: ready, position, paused, error.

// A worklet's MessagePort has no target origin, unlike `window`.
/* oxlint-disable unicorn/require-post-message-target-origin */

const BLOCK = 128;
const PAUSE_FADE_SECONDS = 0.01;
const SEEK_FADE_SECONDS = 0.02;
/** Engine output is interleaved stereo; Walzer renders at most 4096 frames a call. */
const VIEW_FRAMES = 4096;
/** Position reports every this many blocks (about 43 ms at 48 kHz). */
const REPORT_BLOCKS = 16;

// Worklets have no TextDecoder: error messages from the engine are ASCII.
const ascii = (bytes) => String.fromCodePoint(...bytes);

const raw = (channel) =>
  channel &&
  new Uint8Array(channel.buffer, channel.byteOffset, channel.byteLength);

class WalzerStemsProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.engine = null;
    /** Engines playing now, one per output: { handle, view, gain, fade }. */
    this.active = [];
    /** Engines fading out after a seek, with the output they write to. */
    this.retiring = [];
    this.samples = [];
    this.scores = [];
    this.running = false;
    this.gate = 1;
    this.gateTarget = 1;
    this.intensity = 0.7;
    this.blocks = 0;
    this.loopFrames = 0;
    this.disposed = false;
    this.port.addEventListener("message", async ({ data }) => {
      try {
        await this.receive(data);
      } catch (error) {
        this.running = false;
        this.port.postMessage({ message: String(error), type: "error" });
      }
    });
    this.port.start();
  }

  async receive(data) {
    switch (data.type) {
      case "load": {
        await this.load(data);
        break;
      }
      case "play": {
        if (this.active.length > 0) {
          this.gateTarget = 1;
          this.running = true;
        }
        break;
      }
      case "pause": {
        this.gateTarget = 0;
        break;
      }
      case "seek": {
        this.seek(data.seconds);
        break;
      }
      case "intensity": {
        this.intensity = data.value;
        for (const record of [...this.active, ...this.retiring]) {
          this.engine?.music_intensity(record.handle, data.value);
        }
        break;
      }
      case "dispose": {
        this.disposed = true;
        this.running = false;
        this.destroyAll();
        this.engine = null;
        break;
      }
      default:
    }
  }

  // Copy each part into engine memory for the duration of one call.
  pass(parts, call) {
    const e = this.engine;
    const ptrs = parts.map((bytes) => {
      if (!bytes) {
        return 0;
      }
      const ptr = e.music_alloc(bytes.length);
      new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
      return ptr;
    });
    const result = call(...ptrs);
    for (const [index, bytes] of parts.entries()) {
      if (bytes) {
        e.music_free(ptrs[index], bytes.length);
      }
    }
    return result;
  }

  // One engine for `json`; with a `source` it shares that engine's samples and rooms.
  create(json, source) {
    const e = this.engine;
    const handle = e.music_new();
    let result = 0;
    if (!source) {
      for (const sample of this.samples) {
        result ||= this.pass(
          [sample.name, raw(sample.data), raw(sample.right)],
          (idPtr, left, right) =>
            e.music_sample(
              handle,
              idPtr,
              sample.name.length,
              sample.sampleRate,
              left,
              right,
              sample.data.length
            )
        );
      }
    }
    result ||= this.pass([json], (ptr) =>
      source
        ? e.music_load_live(handle, source, ptr, json.length, sampleRate)
        : e.music_load(handle, ptr, json.length, sampleRate)
    );
    if (result !== 0) {
      const message = ascii(
        new Uint8Array(
          e.memory.buffer,
          e.music_error_ptr(handle),
          e.music_error_len(handle)
        )
      );
      e.music_destroy(handle);
      throw new Error(message);
    }
    e.music_intensity(handle, this.intensity);
    return { fade: 0, gain: 1, handle, view: null };
  }

  createLayout(scores) {
    const records = [];
    for (const json of scores) {
      records.push(this.create(json, records[0]?.handle ?? 0));
    }
    return records;
  }

  destroy(records) {
    for (const record of records) {
      this.engine.music_destroy(record.handle);
    }
  }

  destroyAll() {
    if (!this.engine) {
      return;
    }
    this.destroy(this.active);
    this.destroy(this.retiring.map(({ record }) => record));
    this.active = [];
    this.retiring = [];
  }

  // Renders `seconds` of a layout from `from` into scratch memory and returns its cost
  // as a share of the real-time budget of one block. Date is the only clock here.
  measure(records, from, seconds) {
    const e = this.engine;
    const frame = Math.round((this.loopFrames || 0) + from * sampleRate);
    for (const record of records) {
      e.music_jump(record.handle, frame);
    }
    const blocks = Math.max(1, Math.round((seconds * sampleRate) / BLOCK));
    const started = Date.now();
    for (let block = 0; block < blocks; block += 1) {
      for (const record of records) {
        e.music_render(record.handle, BLOCK);
      }
    }
    const elapsedMs = Date.now() - started;
    return elapsedMs / ((blocks * BLOCK * 1000) / sampleRate);
  }

  async load(data) {
    this.running = false;
    this.gate = 1;
    this.gateTarget = 1;
    if (!this.engine) {
      const instance = await WebAssembly.instantiate(data.module, {});
      if (this.disposed) {
        return;
      }
      this.engine = instance.exports;
    }
    this.destroyAll();
    this.intensity = data.intensity;
    this.samples = data.samples.map((sample) => ({
      ...sample,
      name: Uint8Array.from(sample.id, (char) => char.codePointAt(0)),
    }));
    const order = data.layout === "auto" ? data.order : [data.layout];
    const costs = {};
    let chosen = order.at(-1);
    for (const layout of order) {
      const scores = data.layouts[layout];
      const records = this.createLayout(scores);
      this.loopFrames =
        this.engine.music_loop_seconds(records[0].handle) * sampleRate;
      const isLast = layout === order.at(-1);
      if (data.layout !== "auto" || isLast) {
        this.destroy(records);
        chosen = layout;
        break;
      }
      costs[layout] = this.measure(
        records,
        data.calibrateFrom,
        data.calibrateSeconds
      );
      this.destroy(records);
      if (costs[layout] <= data.budget) {
        chosen = layout;
        break;
      }
    }
    // Fresh engines, at the start of the loop, for the layout that fits.
    this.scores = data.layouts[chosen];
    this.active = this.createLayout(this.scores);
    this.blocks = 0;
    this.port.postMessage({
      costs,
      layout: chosen,
      loopSeconds: this.loopFrames / sampleRate,
      type: "ready",
    });
  }

  // Seconds within the loop the listener hears, and the pass number.
  where() {
    const [record] = this.active;
    if (!record) {
      return { loop: 0, seconds: 0 };
    }
    const frame = this.engine.music_frame(record.handle);
    const pass = Math.floor((frame + 0.5) / this.loopFrames);
    return {
      loop: pass,
      seconds:
        Math.max(0, frame - Math.round(pass * this.loopFrames)) / sampleRate,
    };
  }

  // A fresh copy of every stem starts at the target, picking up the notes sounding
  // there; the old engines fade out on the same outputs.
  seek(seconds) {
    if (!this.engine || this.active.length === 0) {
      return;
    }
    const within = Math.max(
      0,
      Math.min(Math.round(seconds * sampleRate), this.loopFrames - 1)
    );
    // Never into the first pass, so notes that ring across the wrap are picked up too.
    const pass = Math.max(1, this.where().loop);
    const frame = Math.round(pass * this.loopFrames) + within;
    const next = [];
    for (const [index, json] of this.scores.entries()) {
      next.push(this.create(json, this.active[index].handle));
    }
    if (this.running) {
      const fade = 1 / (SEEK_FADE_SECONDS * sampleRate);
      for (const [output, record] of this.active.entries()) {
        record.fade = fade;
        this.retiring.push({ output, record });
      }
    } else {
      this.destroy(this.active);
    }
    for (const record of next) {
      this.engine.music_jump(record.handle, frame);
    }
    this.active = next;
    this.report();
  }

  render(record, out, frames) {
    const e = this.engine;
    const ptr = e.music_render(record.handle, frames);
    if (!ptr) {
      return;
    }
    // Loading an engine can grow WebAssembly memory, which detaches older views.
    if (
      !record.view ||
      record.view.buffer !== e.memory.buffer ||
      record.view.byteOffset !== ptr
    ) {
      record.view = new Float32Array(e.memory.buffer, ptr, VIEW_FRAMES * 2);
    }
    const buffer = record.view;
    const [left, right] = out;
    let { gain } = record;
    for (let i = 0; i < frames; i += 1) {
      if (record.fade) {
        gain = Math.max(0, gain - record.fade);
      }
      left[i] += buffer[i * 2] * gain;
      if (right) {
        right[i] += buffer[i * 2 + 1] * gain;
      }
    }
    record.gain = gain;
  }

  report() {
    const { loop, seconds } = this.where();
    this.port.postMessage({
      loop,
      playing: this.running && this.gateTarget > 0,
      seconds,
      time: currentTime,
      type: "position",
    });
  }

  applyGate(outputs, frames) {
    if (this.gate === this.gateTarget) {
      return;
    }
    const step =
      (this.gateTarget > this.gate ? 1 : -1) /
      (PAUSE_FADE_SECONDS * sampleRate);
    let { gate } = this;
    for (let i = 0; i < frames; i += 1) {
      gate = Math.max(0, Math.min(1, gate + step));
      for (const out of outputs) {
        for (const channel of out) {
          channel[i] *= gate;
        }
      }
    }
    this.gate = gate;
    if (gate === 0 && this.gateTarget === 0) {
      this.running = false;
      this.port.postMessage({ type: "paused" });
      this.report();
    }
  }

  process(_inputs, outputs) {
    if (this.disposed) {
      return false;
    }
    for (const out of outputs) {
      for (const channel of out) {
        channel.fill(0);
      }
    }
    if (!(this.running && this.engine && this.active.length > 0)) {
      return true;
    }
    const frames = outputs[0][0].length;
    for (const [index, record] of this.active.entries()) {
      const out = outputs[index];
      if (out?.length) {
        this.render(record, out, frames);
      }
    }
    if (this.retiring.length > 0) {
      for (const { output, record } of this.retiring) {
        this.render(record, outputs[output], frames);
      }
      this.retiring = this.retiring.filter(({ record }) => {
        if (record.gain > 0) {
          return true;
        }
        this.engine.music_destroy(record.handle);
        return false;
      });
    }
    this.applyGate(outputs, frames);
    this.blocks += 1;
    if (this.blocks % REPORT_BLOCKS === 0) {
      this.report();
    }
    return true;
  }
}

registerProcessor("walzer-stems", WalzerStemsProcessor);
