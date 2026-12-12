import type { DemoAudioGate } from "@/lib/docs/use-demo-audio";

/** An action that arrived before the demo's audio, to run once it's ready. */
interface HeldAction {
  /** Child indexes from the preview to the element, to find it again. */
  path: number[];
  element: HTMLElement;
  /**
   * True when the element is inside the preview, so a remount can be found
   * again by `path`. A page-wide hotkey's target (the body, say) is not.
   */
  inRoot: boolean;
  /** How it arrived: a pointer press, or a key (Enter, Space or a hotkey). */
  input: "key" | "pointer";
  /** The key pressed, for keyboard actions. */
  key?: string;
  /** True for a demo hotkey, sent again as keys rather than as a click. */
  hotkey: boolean;
  focused: boolean;
  /** When the press started, and how long it lasted if already released. */
  downAt: number;
  heldMs?: number;
}

const TEXT_ENTRY = "input, textarea, select, [contenteditable='true']";
/** The shortest press replayed on a pad that plays while held. */
const MIN_HOLD_MS = 150;
/** How long after a held press ends its own native click may still arrive. */
const TRAILING_CLICK_MS = 100;

const pathTo = (root: Element, element: Element): number[] => {
  const path: number[] = [];
  for (
    let node: Element | null = element;
    node && node !== root;
    node = node.parentElement
  ) {
    const parent = node.parentElement;
    if (!parent) {
      break;
    }
    path.unshift([...parent.children].indexOf(node));
  }
  return path;
};

const resolvePath = (root: Element, path: number[]): HTMLElement | null => {
  let node: Element | undefined = root;
  for (const index of path) {
    node = node?.children[index];
  }
  return node instanceof HTMLElement ? node : null;
};

/** The demo's buttons: what a press, tap or Enter acts on. */
const buttonOf = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element
    ? target.closest<HTMLElement>("button, [role='button']")
    : null;

const isTyping = (target: EventTarget | null) =>
  target instanceof Element && target.closest(TEXT_ENTRY) !== null;

/** The control in `scope` that a single-character key triggers, if any. */
const controlForKey = (
  scope: Element,
  event: KeyboardEvent
): HTMLElement | null => {
  if (
    event.key.length !== 1 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  ) {
    return null;
  }
  const key = event.key.toLowerCase();
  for (const element of scope.querySelectorAll<HTMLElement>(
    "[aria-keyshortcuts]"
  )) {
    const shortcuts = element.getAttribute("aria-keyshortcuts") ?? "";
    if (shortcuts.toLowerCase().split(" ").includes(key)) {
      return element;
    }
  }
  return null;
};

/** Grids in the preview whose hotkeys work wherever focus is on the page. */
const GLOBAL_HOTKEYS = '[data-slot="sound-pad-grid"][data-hotkeys="global"]';

/** A control that plays while it is held, such as a hold-mode sound pad. */
const playsWhileHeld = (element: Element | null) =>
  element !== null && element.closest('[data-mode="hold"]') !== null;

/** Two frames: React commits the swapped-in audio before the action runs. */
const afterCommit = (): Promise<void> =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });

const pointerEvent = (type: "pointerdown" | "pointerup") => {
  const init = { bubbles: true, button: 0, cancelable: true };
  return typeof PointerEvent === "function"
    ? new PointerEvent(type, { ...init, isPrimary: true, pointerId: 1 })
    : new MouseEvent(type, init);
};

/**
 * Until the preview's demo audio is ready, holds back the first press, tap,
 * Enter, Space or hotkey on one of its controls (including a hotkey a grid
 * listens for page-wide), asks for the audio at once (`hurry`) and runs the
 * action again when it's ready: one press is enough even if the audio wasn't
 * there yet. A control that plays while held gets the press back with its
 * length, or keeps it until the reader lets go. The held press's own native
 * click never runs a second time. Pointing at or focusing the demo also
 * hurries it. Returns a cleanup function.
 */
export const holdDemoActions = (
  root: HTMLElement,
  gate: DemoAudioGate,
  hurry: () => void
): (() => void) => {
  let held: HeldAction | null = null;
  // The action being replayed, while it waits for React to commit the audio:
  // a release in those frames still counts.
  let replayingAction: HeldAction | null = null;
  const releaseTimers = new Set<ReturnType<typeof setTimeout>>();
  // The held press's native click, still to come and never to run.
  let trailingClick: HTMLElement | null = null;
  let trailingTimer: ReturnType<typeof setTimeout> | null = null;
  let replaying = false;
  let disposed = false;

  const clearTrailingClick = () => {
    trailingClick = null;
    if (trailingTimer !== null) {
      clearTimeout(trailingTimer);
      trailingTimer = null;
    }
  };

  const hold = (
    event: Event,
    action: Omit<HeldAction, "downAt" | "inRoot" | "path">
  ) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (held) {
      // A second press while waiting: one is enough.
      return;
    }
    held = {
      ...action,
      downAt: performance.now(),
      inRoot: root.contains(action.element),
      path: pathTo(root, action.element),
    };
    gate.setWaiting(true);
    hurry();
  };

  /** The reader let go: note how long a still-held press lasted. */
  const onRelease = (input: HeldAction["input"], key?: string) => {
    const pending = held ?? replayingAction;
    if (
      pending &&
      pending.heldMs === undefined &&
      pending.input === input &&
      pending.key === key
    ) {
      pending.heldMs = performance.now() - pending.downAt;
    }
    if (trailingClick && trailingTimer === null) {
      trailingTimer = setTimeout(clearTrailingClick, TRAILING_CLICK_MS);
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    const button = buttonOf(event.target);
    if (gate.ready || event.button !== 0 || !button) {
      return;
    }
    hold(event, {
      element: button,
      focused: true,
      hotkey: false,
      input: "pointer",
    });
    // The press ends in a native click of its own, maybe after the audio is
    // ready: that click must not run the action a second time.
    trailingClick = button;
  };

  const onClick = (event: MouseEvent) => {
    if (replaying) {
      return;
    }
    const button = buttonOf(event.target);
    if (trailingClick && button === trailingClick) {
      // The click that ends a held press: the replay runs the action once,
      // even if the audio became ready between press and release.
      event.preventDefault();
      event.stopImmediatePropagation();
      clearTrailingClick();
      return;
    }
    if (gate.ready || !button) {
      return;
    }
    hold(event, {
      element: button,
      focused: document.activeElement === button,
      hotkey: false,
      input: "pointer",
    });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (replaying || gate.ready || isTyping(event.target)) {
      return;
    }
    const button = buttonOf(event.target);
    if (button && (event.key === "Enter" || event.key === " ")) {
      hold(event, {
        element: button,
        focused: true,
        hotkey: false,
        input: "key",
        key: event.key,
      });
      // Space clicks on release.
      trailingClick = button;
      return;
    }
    if (controlForKey(root, event) && event.target instanceof HTMLElement) {
      hold(event, {
        element: event.target,
        focused: true,
        hotkey: true,
        input: "key",
        key: event.key,
      });
    }
  };

  // A grid with page-wide hotkeys hears keys pressed anywhere, so catch those
  // before the document does.
  const onDocumentKeyDown = (event: KeyboardEvent) => {
    if (
      replaying ||
      gate.ready ||
      isTyping(event.target) ||
      (event.target instanceof Node && root.contains(event.target))
    ) {
      return;
    }
    const grid = root.querySelector(GLOBAL_HOTKEYS);
    const target =
      event.target instanceof HTMLElement ? event.target : document.body;
    if (grid && controlForKey(grid, event)) {
      hold(event, {
        element: target,
        focused: false,
        hotkey: true,
        input: "key",
        key: event.key,
      });
    }
  };

  const onPointerUp = () => {
    onRelease("pointer");
  };
  const onKeyUp = (event: KeyboardEvent) => {
    onRelease("key", event.key);
  };

  const dispatch = (element: HTMLElement, event: Event) => {
    replaying = true;
    try {
      element.dispatchEvent(event);
    } finally {
      replaying = false;
    }
  };

  /** Presses a control that plays while held, and lets go as the reader did. */
  const pressAndRelease = (element: HTMLElement, action: HeldAction) => {
    const keyEvent = (type: "keydown" | "keyup") =>
      new KeyboardEvent(type, { bubbles: true, key: action.key ?? "" });
    dispatch(
      element,
      action.input === "pointer"
        ? pointerEvent("pointerdown")
        : keyEvent("keydown")
    );
    const release = () => {
      dispatch(
        element,
        action.input === "pointer"
          ? pointerEvent("pointerup")
          : keyEvent("keyup")
      );
    };
    if (action.heldMs !== undefined) {
      const timer = setTimeout(
        () => {
          releaseTimers.delete(timer);
          release();
        },
        Math.max(MIN_HOLD_MS, action.heldMs)
      );
      releaseTimers.add(timer);
    }
    // Otherwise the reader is still holding: their own release lets go.
  };

  const replay = async () => {
    const action = held;
    if (!(action && gate.ready)) {
      return;
    }
    held = null;
    replayingAction = action;
    await afterCommit();
    replayingAction = null;
    gate.setWaiting(false);
    if (disposed) {
      return;
    }
    // A control in the preview that re-rendered is found again by its place.
    const element =
      action.inRoot && !action.element.isConnected
        ? resolvePath(root, action.path)
        : action.element;
    if (!element?.isConnected) {
      return;
    }
    if (action.focused) {
      element.focus();
    }
    const control = action.hotkey
      ? controlForKey(root, new KeyboardEvent("keydown", { key: action.key }))
      : element;
    if (playsWhileHeld(control)) {
      pressAndRelease(element, action);
    } else if (action.hotkey) {
      for (const type of ["keydown", "keyup"] as const) {
        dispatch(
          element,
          new KeyboardEvent(type, { bubbles: true, key: action.key })
        );
      }
    } else {
      replaying = true;
      try {
        element.click();
      } finally {
        replaying = false;
      }
    }
  };

  const onIntent = () => {
    if (!gate.ready) {
      hurry();
    }
  };

  const unsubscribe = gate.subscribe(() => {
    replay();
  });
  root.addEventListener("pointerdown", onPointerDown, true);
  root.addEventListener("click", onClick, true);
  root.addEventListener("keydown", onKeyDown, true);
  root.addEventListener("focusin", onIntent);
  root.addEventListener("pointerover", onIntent, { passive: true });
  document.addEventListener("keydown", onDocumentKeyDown, true);
  window.addEventListener("pointerup", onPointerUp, true);
  window.addEventListener("pointercancel", onPointerUp, true);
  window.addEventListener("keyup", onKeyUp, true);
  return () => {
    disposed = true;
    clearTrailingClick();
    for (const timer of releaseTimers) {
      clearTimeout(timer);
    }
    releaseTimers.clear();
    unsubscribe();
    root.removeEventListener("pointerdown", onPointerDown, true);
    root.removeEventListener("click", onClick, true);
    root.removeEventListener("keydown", onKeyDown, true);
    root.removeEventListener("focusin", onIntent);
    root.removeEventListener("pointerover", onIntent);
    document.removeEventListener("keydown", onDocumentKeyDown, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("pointercancel", onPointerUp, true);
    window.removeEventListener("keyup", onKeyUp, true);
  };
};
