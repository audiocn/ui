import type { DemoAudioGate } from "@/lib/docs/use-demo-audio";

/** An action that arrived before the demo's audio, to run once it's ready. */
interface HeldAction {
  /** Child indexes from the preview to the element, to find it again. */
  path: number[];
  element: HTMLElement;
  /** A hotkey to send again; otherwise the element is clicked. */
  hotkey?: string;
  focused: boolean;
}

const TEXT_ENTRY = "input, textarea, select, [contenteditable='true']";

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

/** A single-character key that one of the demo's controls listens for. */
const hotkeyFor = (root: Element, event: KeyboardEvent): string | null => {
  if (
    event.key.length !== 1 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  ) {
    return null;
  }
  const key = event.key.toLowerCase();
  for (const element of root.querySelectorAll("[aria-keyshortcuts]")) {
    const shortcuts = element.getAttribute("aria-keyshortcuts") ?? "";
    if (shortcuts.toLowerCase().split(" ").includes(key)) {
      return event.key;
    }
  }
  return null;
};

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

/**
 * Until the preview's demo audio is ready, holds back the first press, tap,
 * Enter, Space or hotkey on one of its controls, asks for the audio at once
 * (`hurry`) and runs the action again when it's ready: one press is enough
 * even if the audio wasn't there yet. Pointing at or focusing the demo also
 * hurries it. Returns a cleanup function.
 */
export const holdDemoActions = (
  root: HTMLElement,
  gate: DemoAudioGate,
  hurry: () => void
): (() => void) => {
  let held: HeldAction | null = null;
  let disposed = false;

  const hold = (event: Event, action: Omit<HeldAction, "path">) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (held) {
      // The rest of the same press (its click) or a second one: one is enough.
      return;
    }
    held = { ...action, path: pathTo(root, action.element) };
    gate.setWaiting(true);
    hurry();
  };

  const onPointerDown = (event: PointerEvent) => {
    const button = buttonOf(event.target);
    if (gate.ready || event.button !== 0 || !button) {
      return;
    }
    hold(event, { element: button, focused: true });
  };

  const onClick = (event: MouseEvent) => {
    const button = buttonOf(event.target);
    if (gate.ready || !button) {
      return;
    }
    hold(event, {
      element: button,
      focused: document.activeElement === button,
    });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (gate.ready || !(event.target instanceof HTMLElement)) {
      return;
    }
    if (event.target.closest(TEXT_ENTRY)) {
      return;
    }
    const button = buttonOf(event.target);
    if (button && (event.key === "Enter" || event.key === " ")) {
      hold(event, { element: button, focused: true });
      return;
    }
    const hotkey = hotkeyFor(root, event);
    if (hotkey) {
      hold(event, { element: event.target, focused: true, hotkey });
    }
  };

  const replay = async () => {
    const action = held;
    if (!(action && gate.ready)) {
      return;
    }
    held = null;
    await afterCommit();
    gate.setWaiting(false);
    if (disposed) {
      return;
    }
    const element = action.element.isConnected
      ? action.element
      : resolvePath(root, action.path);
    if (!element) {
      return;
    }
    if (action.focused) {
      element.focus();
    }
    if (action.hotkey) {
      for (const type of ["keydown", "keyup"] as const) {
        element.dispatchEvent(
          new KeyboardEvent(type, { bubbles: true, key: action.hotkey })
        );
      }
    } else {
      element.click();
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
  return () => {
    disposed = true;
    unsubscribe();
    root.removeEventListener("pointerdown", onPointerDown, true);
    root.removeEventListener("click", onClick, true);
    root.removeEventListener("keydown", onKeyDown, true);
    root.removeEventListener("focusin", onIntent);
    root.removeEventListener("pointerover", onIntent);
  };
};
