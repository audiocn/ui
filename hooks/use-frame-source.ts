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

/**
 * Subscribes `onFrame` to a frame source. The callback can change on every
 * render without resubscribing. With a `target`, the subscription follows that
 * element's visibility: it starts when the element comes into view and stops
 * when it leaves.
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
    const attach = () => {
      if (!unsubscribe) {
        unsubscribe = source.subscribe((frame) => {
          handleFrame(frame);
        });
        handleActiveChange(true);
      }
    };
    const detach = () => {
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
        handleActiveChange(false);
      }
    };

    const element = pauseWhenHidden ? target?.current : null;
    if (!element || typeof IntersectionObserver === "undefined") {
      attach();
      return detach;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting) {
        attach();
      } else {
        detach();
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      detach();
    };
  }, [source, enabled, target, pauseWhenHidden]);
};
