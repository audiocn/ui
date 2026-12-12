import { act, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ClipIndicator } from "@/components/ui/clip-indicator";
import { LevelMeter } from "@/components/ui/level-meter";
import { useFrameSource } from "@/hooks/use-frame-source";
import { createFrameEmitter } from "@/lib/audio/frame-source";
import type { FrameSource, MeterFrame } from "@/lib/audio/types";

/** IntersectionObserver that the test drives by hand. */
const stubVisibility = () => {
  const observers: IntersectionObserverCallback[] = [];
  class ObserverStub {
    constructor(notify: IntersectionObserverCallback) {
      observers.push(notify);
    }
    observe = vi.fn();
    disconnect = vi.fn();
  }
  vi.stubGlobal("IntersectionObserver", ObserverStub);
  return (visible: boolean) => {
    act(() => {
      for (const notify of observers) {
        notify(
          [{ isIntersecting: visible } as IntersectionObserverEntry],
          {} as IntersectionObserver
        );
      }
    });
  };
};

/** A source that counts its live subscriptions. */
const countingSource = <T,>() => {
  const emitter = createFrameEmitter<T>();
  let live = 0;
  const source: FrameSource<T> = {
    subscribe: (listener) => {
      live += 1;
      const unsubscribe = emitter.subscribe(listener);
      return () => {
        live -= 1;
        unsubscribe();
      };
    },
  };
  return { emitter, live: () => live, source };
};

const element = () => ({ current: document.createElement("div") });

const clipCount = () =>
  document.querySelector("[data-slot='clip-indicator-count']")?.textContent;

describe("useFrameSource with a target", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("subscribes while the target is on screen, from mount", () => {
    const setVisible = stubVisibility();
    const { emitter, live, source } = countingSource<number>();
    const seen: number[] = [];
    const target = element();
    renderHook(() =>
      useFrameSource(source, (frame) => seen.push(frame), { target })
    );
    // Starts as if visible, so frames before the observer's first report
    // still arrive.
    expect(live()).toBe(1);
    act(() => {
      emitter.emit(1);
    });

    setVisible(true);
    expect(live()).toBe(1);

    setVisible(false);
    expect(live()).toBe(0);
    act(() => {
      emitter.emit(2);
    });

    setVisible(true);
    act(() => {
      emitter.emit(3);
    });
    expect(seen).toEqual([1, 3]);
  });

  it("an element that starts offscreen detaches on the first report", () => {
    const setVisible = stubVisibility();
    const { live, source } = countingSource<number>();
    renderHook(() => useFrameSource(source, vi.fn(), { target: element() }));
    setVisible(false);
    expect(live()).toBe(0);
  });

  it("hands over a remembered frame missed while hidden", () => {
    const setVisible = stubVisibility();
    const emitter = createFrameEmitter<number>();
    const seen: number[] = [];
    renderHook(() =>
      useFrameSource(emitter, (frame) => seen.push(frame), {
        target: element(),
      })
    );
    setVisible(false);
    act(() => {
      emitter.emit(7);
    });
    expect(seen).toEqual([]);

    setVisible(true);
    expect(seen).toEqual([7]);
  });

  it("keeps the subscription offscreen with pauseWhenHidden false", () => {
    const setVisible = stubVisibility();
    const { live, source } = countingSource<number>();
    const target = element();
    renderHook(() =>
      useFrameSource(source, vi.fn(), { pauseWhenHidden: false, target })
    );
    expect(live()).toBe(1);
    setVisible(false);
    expect(live()).toBe(1);
  });

  it("unsubscribes on unmount", () => {
    const setVisible = stubVisibility();
    const { live, source } = countingSource<number>();
    const target = element();
    const { unmount } = renderHook(() =>
      useFrameSource(source, vi.fn(), { target })
    );
    setVisible(true);
    unmount();
    expect(live()).toBe(0);
  });

  it("subscribes straight away without IntersectionObserver", () => {
    // Removes the global, as on a server or an old browser.
    // oxlint-disable-next-line unicorn/no-useless-undefined
    vi.stubGlobal("IntersectionObserver", undefined);
    const { live, source } = countingSource<number>();
    renderHook(() => useFrameSource(source, vi.fn(), { target: element() }));
    expect(live()).toBe(1);
  });
});

describe("meters follow their visibility", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a level meter stops reading its source offscreen", () => {
    const setVisible = stubVisibility();
    const { live, source } = countingSource<MeterFrame>();
    render(<LevelMeter aria-label="Mic" source={source} />);
    setVisible(true);
    expect(live()).toBe(1);
    setVisible(false);
    expect(live()).toBe(0);
  });

  it("pauseWhenHidden={false} keeps a level meter reading offscreen", () => {
    const setVisible = stubVisibility();
    const { live, source } = countingSource<MeterFrame>();
    render(
      <LevelMeter aria-label="Mic" pauseWhenHidden={false} source={source} />
    );
    setVisible(false);
    expect(live()).toBe(1);
  });

  it("a clip indicator counts the next clip after pausing mid-clip", () => {
    vi.useFakeTimers();
    try {
      const setVisible = stubVisibility();
      const { emitter, source } = countingSource<MeterFrame>();
      const clip = { channels: [{ peakDb: 0, rmsDb: -6 }] };
      render(<ClipIndicator holdMs={500} showCount source={source} />);
      setVisible(true);
      act(() => {
        emitter.emit(clip);
      });
      expect(clipCount()).toBe("1");

      // Scrolled away while still clipping; the hold runs out offscreen.
      setVisible(false);
      act(() => {
        vi.advanceTimersByTime(1000);
      });

      setVisible(true);
      act(() => {
        emitter.emit(clip);
      });
      expect(clipCount()).toBe("2");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a clip indicator counts no phantom clip when it scrolls back", () => {
    vi.useFakeTimers();
    try {
      const setVisible = stubVisibility();
      // An emitter remembers its last frame, a clip here.
      const emitter = createFrameEmitter<MeterFrame>();
      render(<ClipIndicator holdMs={500} showCount source={emitter} />);
      setVisible(true);
      act(() => {
        emitter.emit({ channels: [{ peakDb: 0, rmsDb: -6 }] });
      });
      expect(clipCount()).toBe("1");

      // Away and back twice, with no new frame: still one clip.
      for (let cycle = 0; cycle < 2; cycle += 1) {
        setVisible(false);
        act(() => {
          vi.advanceTimersByTime(1000);
        });
        setVisible(true);
      }
      expect(clipCount()).toBe("1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a clip sent before the indicator mounted never counts", () => {
    vi.useFakeTimers();
    try {
      const setVisible = stubVisibility();
      const emitter = createFrameEmitter<MeterFrame>();
      // The source clipped before this indicator existed.
      emitter.emit({ channels: [{ peakDb: 0, rmsDb: -6 }] });
      render(<ClipIndicator holdMs={500} showCount source={emitter} />);
      setVisible(true);
      expect(clipCount()).toBe("0");
      setVisible(false);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      setVisible(true);
      expect(clipCount()).toBe("0");

      // A clip while it is on screen still counts, and so does one it missed
      // while hidden.
      act(() => {
        emitter.emit({ channels: [{ peakDb: -20, rmsDb: -26 }] });
        emitter.emit({ channels: [{ peakDb: 0, rmsDb: -6 }] });
      });
      expect(clipCount()).toBe("1");
      setVisible(false);
      act(() => {
        vi.advanceTimersByTime(1000);
        emitter.emit({ channels: [{ peakDb: 0, rmsDb: -6 }] });
      });
      setVisible(true);
      expect(clipCount()).toBe("2");
    } finally {
      vi.useRealTimers();
    }
  });
});
