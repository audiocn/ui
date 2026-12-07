import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  LevelMeter,
  LevelMeterClip,
  LevelMeterValue,
} from "@/components/ui/level-meter";
import { createFrameEmitter } from "@/lib/audio/frame-source";
import type { MeterFrame } from "@/lib/audio/types";

describe("LevelMeter parts", () => {
  it("leave pausing offscreen to the meter", () => {
    const source = createFrameEmitter<MeterFrame>();
    const { container } = render(
      <LevelMeter aria-label="Mic" pauseWhenHidden={false} source={source}>
        {/* @ts-expect-error The meter decides when its parts pause. */}
        <LevelMeterClip pauseWhenHidden={false} />
        {/* @ts-expect-error The meter decides when its parts pause. */}
        <LevelMeterValue pauseWhenHidden={false} />
      </LevelMeter>
    );
    expect(
      container.querySelector("[data-slot='clip-indicator']")
    ).not.toBeNull();
    expect(container.querySelector("[data-slot='db-readout']")).not.toBeNull();
  });
});
