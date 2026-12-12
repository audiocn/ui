"use client";

import { useEffect, useEffectEvent } from "react";
import type { RefObject } from "react";

import type { FrameSource } from "@/lib/audio/types";

export interface UseFrameSourceOptions {
  /** Pause the subscription without unmounting. Default true. */
  enabled?: boolean;
  /**
   * The element showing the frames. While it is offscreen, or hidden with
   * `display: none`, the subscription pauses, so an analyser tap with no other
   * subscribers stops analysing too.
   */
  target?: RefObject<Element | null>;
  /**
   * Follow `target`'s visibility. Default true. Set false for work that must
   * see every frame while offscreen, such as counting clips.
   */
  pauseWhenHidden?: boolean;
  /**
   * Called with true when the subscription starts and false when it pauses
   * or ends, so a consumer can tell a quiet source from a paused one.
   */
  onActiveChange?: (active: boolean) => void;
}

/** A source that remembers its last frame, like `createFrameEmitter`'s. */
const latestOf = <T>(source: FrameSource<T>): T | undefined =>
  "latest" in source ? (source as { latest?: T }).latest : undefined;

/**
 * Subscribes `onFrame` to a frame source. The callback can change on every
 * render without resubscribing. With a `target`, the subscription follows that
 * element's visibility: it starts on mount, as if visible, stops when the
 * element leaves the viewport and starts again when it returns. On return, a
 * source that remembers its last frame hands it over at once if it is one the
 * element missed while hidden, so a push source that went quiet leaves no
 * stale frame on screen. A frame already delivered is never delivered twice.
 */
export const useFrameSource = <T>(
  source: FrameSource<T> | null | undefined,
  onFrame: (frame: T) => void,
  {
    enabled = true,
    target,
    pauseWhenHidden = true,
    onActiveChange,
  }: UseFrameSourceOptions = {}
): void => {
  const handleFrame = useEffectEvent(onFrame);
  const handleActiveChange = useEffectEvent((active: boolean) => {
    onActiveChange?.(active);
  });

  useEffect(() => {
    if (!(source && enabled)) {
      return;
    }
    let unsubscribe: (() => void) | null = null;
    let paused = false;
    // The last frame handed over, so a return replays only a newer one. A
    // frame the source already held at mount counts as seen: it came before
    // this subscriber.
    let delivered: T | undefined = latestOf(source);
    const deliver = (frame: T) => {
      delivered = frame;
      handleFrame(frame);
    };
    const attach = () => {
      if (!unsubscribe) {
        unsubscribe = source.subscribe(deliver);
        handleActiveChange(true);
        const latest = paused ? latestOf(source) : undefined;
        paused = false;
        if (latest !== undefined && latest !== delivered) {
          deliver(latest);
        }
      }
    };
    const detach = () => {
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
        handleActiveChange(false);
      }
    };

    // Start as if visible, like useVisibility: the first frames are not
    // dropped, and an offscreen element detaches on the observer's first
    // report, a frame later.
    attach();
    const element = pauseWhenHidden ? target?.current : null;
    if (!element || typeof IntersectionObserver === "undefined") {
      return detach;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting) {
        attach();
      } else if (unsubscribe) {
        detach();
        paused = true;
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      detach();
    };
  }, [source, enabled, target, pauseWhenHidden]);
};
