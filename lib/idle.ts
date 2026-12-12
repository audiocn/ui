import { useEffect, useState } from "react";

/** The longest a deferred piece of site chrome waits for an idle moment. */
const IDLE_TIMEOUT_MS = 2000;

/**
 * Runs `callback` once the browser is idle after the page has loaded, or
 * after `timeoutMs` at the latest. Returns a cancel function.
 */
export const whenIdle = (
  callback: () => void,
  timeoutMs = IDLE_TIMEOUT_MS
): (() => void) => {
  let idleHandle: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (typeof requestIdleCallback === "function") {
      idleHandle = requestIdleCallback(callback, { timeout: timeoutMs });
    } else {
      timer = setTimeout(callback, 1);
    }
  };
  const onLoad = () => {
    schedule();
  };
  if (document.readyState === "complete") {
    schedule();
  } else {
    window.addEventListener("load", onLoad, { once: true });
  }
  return () => {
    window.removeEventListener("load", onLoad);
    if (idleHandle !== null) {
      cancelIdleCallback(idleHandle);
    }
    if (timer !== null) {
      clearTimeout(timer);
    }
  };
};

/**
 * False on the server and during hydration, true once the browser has been
 * idle after load. For site chrome that should never compete with the page.
 */
export const useIdle = (timeoutMs = IDLE_TIMEOUT_MS): boolean => {
  const [idle, setIdle] = useState(false);
  useEffect(
    () =>
      whenIdle(() => {
        setIdle(true);
      }, timeoutMs),
    [timeoutMs]
  );
  return idle;
};
