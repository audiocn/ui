import { describe, expect, it } from "vitest";

import {
  clampDb,
  dbToGain,
  dbToLevel,
  formatDb,
  gainToDb,
  levelToDb,
  measureChannelLevel,
  peakDb,
  rmsDb,
} from "@/lib/audio/decibels";
import type { FormatDbOptions } from "@/lib/audio/decibels";

const legacyPeakDb = (samples: Iterable<number>): number => {
  let peak = 0;
  for (const sample of samples) {
    const magnitude = Math.abs(sample);
    if (magnitude > peak) {
      peak = magnitude;
    }
  }
  return gainToDb(peak);
};

const legacyRmsDb = (samples: Iterable<number>): number => {
  let sumOfSquares = 0;
  let count = 0;
  for (const sample of samples) {
    sumOfSquares += sample * sample;
    count += 1;
  }
  return count === 0
    ? Number.NEGATIVE_INFINITY
    : gainToDb(Math.sqrt(sumOfSquares / count));
};

const legacyFormatDb = (db: number, options: FormatDbOptions = {}): string => {
  const {
    decimals = 1,
    unit = true,
    sign = "auto",
    floorDb = Number.NEGATIVE_INFINITY,
  } = options;
  const suffix = unit ? " dB" : "";
  if (Number.isNaN(db)) {
    return `--${suffix}`;
  }
  if (db === Number.NEGATIVE_INFINITY || db <= floorDb) {
    const prefix = sign === "never" ? "" : "−";
    return `${prefix}∞${suffix}`;
  }
  const rounded = Number(db.toFixed(decimals));
  const magnitude = Math.abs(rounded).toFixed(decimals);
  if (rounded === 0 || sign === "never") {
    return `${magnitude}${suffix}`;
  }
  if (rounded < 0) {
    return `−${magnitude}${suffix}`;
  }
  const plus = sign === "auto" ? "+" : "";
  return `${plus}${magnitude}${suffix}`;
};

describe("dbToGain and gainToDb", () => {
  it("round-trips common values", () => {
    for (const db of [-60, -20, -6, 0, 6]) {
      expect(gainToDb(dbToGain(db))).toBeCloseTo(db, 6);
    }
  });

  it("maps silence both ways", () => {
    expect(dbToGain(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(gainToDb(0)).toBe(Number.NEGATIVE_INFINITY);
    expect(gainToDb(-1)).toBe(Number.NEGATIVE_INFINITY);
  });

  it("puts −6 dB at about half gain", () => {
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3);
  });
});

describe("dbToLevel and levelToDb", () => {
  it("is linear in dB over the range", () => {
    expect(dbToLevel(-60)).toBe(0);
    expect(dbToLevel(-30)).toBe(0.5);
    expect(dbToLevel(0)).toBe(1);
  });

  it("clamps outside the range and handles silence", () => {
    expect(dbToLevel(-90)).toBe(0);
    expect(dbToLevel(6)).toBe(1);
    expect(dbToLevel(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(dbToLevel(Number.NaN)).toBe(0);
  });

  it("inverts dbToLevel", () => {
    for (const db of [-48, -24, -12, -3]) {
      expect(levelToDb(dbToLevel(db))).toBeCloseTo(db, 6);
    }
    expect(levelToDb(0.5, -40, 0)).toBe(-20);
  });
});

describe("clampDb", () => {
  it("clamps to the range", () => {
    expect(clampDb(-80, -60, 6)).toBe(-60);
    expect(clampDb(12, -60, 6)).toBe(6);
  });

  it("keeps silence only when allowed", () => {
    expect(clampDb(Number.NEGATIVE_INFINITY, -60, 6)).toBe(-60);
    expect(
      clampDb(Number.NEGATIVE_INFINITY, -60, 6, { allowSilence: true })
    ).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe("formatDb", () => {
  it("formats negative, positive and zero values", () => {
    expect(formatDb(-12.34)).toBe("−12.3 dB");
    expect(formatDb(3)).toBe("+3.0 dB");
    expect(formatDb(0)).toBe("0.0 dB");
  });

  it("never shows negative zero", () => {
    expect(formatDb(-0.04)).toBe("0.0 dB");
  });

  it("shows two hyphens, never a dash, when there is no reading", () => {
    expect(formatDb(Number.NaN)).toBe("-- dB");
    expect(formatDb(Number.NaN, { unit: false })).toBe("--");
    expect(formatDb(Number.NaN)).not.toContain("\u2014");
  });

  it("formats silence and values below the floor", () => {
    expect(formatDb(Number.NEGATIVE_INFINITY)).toBe("−∞ dB");
    expect(formatDb(-70, { floorDb: -60 })).toBe("−∞ dB");
  });

  it("respects decimals, unit and sign options", () => {
    expect(formatDb(-6, { decimals: 0, unit: false })).toBe("−6");
    expect(formatDb(6, { sign: "negative" })).toBe("6.0 dB");
    expect(formatDb(-6, { sign: "never" })).toBe("6.0 dB");
  });
});

describe("peakDb and rmsDb", () => {
  it("measures a full-scale square wave as 0 dBFS", () => {
    const square = Float32Array.from({ length: 64 }, (_, index) =>
      index % 2 === 0 ? 1 : -1
    );
    expect(peakDb(square)).toBeCloseTo(0, 6);
    expect(rmsDb(square)).toBeCloseTo(0, 6);
  });

  it("measures a sine's RMS 3 dB below its peak", () => {
    const sine = Float32Array.from({ length: 4800 }, (_, index) =>
      Math.sin((index / 48) * Math.PI * 2)
    );
    expect(peakDb(sine)).toBeCloseTo(0, 2);
    expect(rmsDb(sine)).toBeCloseTo(-3.01, 1);
  });

  it("returns silence for empty or silent input", () => {
    expect(peakDb(new Float32Array(8))).toBe(Number.NEGATIVE_INFINITY);
    expect(rmsDb(new Float32Array(0))).toBe(Number.NEGATIVE_INFINITY);
  });

  it("matches the reference implementation across typed arrays, arrays, and iterables", () => {
    const inputs = [
      new Float32Array(0),
      new Float32Array(16),
      Float32Array.from(
        { length: 2048 },
        (_, index) =>
          Math.sin(index * 0.17) * 0.65 - Math.cos(index * 0.03) * 0.25
      ),
      Float32Array.from([-0.85, 0.2, 0, 0.4, -0.1]),
    ];

    for (const samples of inputs) {
      const expectedPeak = legacyPeakDb(samples);
      const expectedRms = legacyRmsDb(samples);

      expect(peakDb(samples)).toBe(expectedPeak);
      expect(rmsDb(samples)).toBe(expectedRms);

      const asArray = [...samples];
      expect(peakDb(asArray)).toBe(expectedPeak);
      expect(rmsDb(asArray)).toBe(expectedRms);

      const asIterable = function* asIterable() {
        for (const value of asArray) {
          yield value;
        }
      };
      expect(peakDb(asIterable())).toBe(expectedPeak);
      expect(rmsDb(asIterable())).toBe(expectedRms);

      const level = { peakDb: 0, rmsDb: 0 };
      measureChannelLevel(samples, level);
      expect(level.peakDb).toBe(expectedPeak);
      expect(level.rmsDb).toBe(expectedRms);
    }
  });
});

describe("formatDb parity", () => {
  it("matches the reference formatter on every edge value and option combination", () => {
    const values = [
      Number.NEGATIVE_INFINITY,
      -70,
      -60,
      -12.34,
      -0.05,
      -0.049,
      -0.04,
      -0,
      0,
      0.04,
      0.05,
      0.15,
      3,
      6.123,
      Number.POSITIVE_INFINITY,
      Number.NaN,
    ];
    const optionSets: (FormatDbOptions | undefined)[] = [
      undefined,
      { decimals: 0, unit: false },
      { decimals: 2, sign: "negative" },
      { floorDb: -60, sign: "auto" },
      { floorDb: -60, sign: "never", unit: false },
    ];

    for (const options of optionSets) {
      for (const value of values) {
        expect(formatDb(value, options)).toBe(legacyFormatDb(value, options));
      }
    }
  });
});
