"use client";

import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";

import { examples } from "@/components/docs/example-registry";
import {
  createDemoAudioGate,
  DemoAudioGateContext,
} from "@/lib/docs/use-demo-audio";
import { cn } from "@/lib/utils";

/** Start a preview this far before it scrolls into view. */
const PRELOAD_MARGIN = "200px";

/** A reader reaching for a demo: its audio should be ready by the click. */
const INTENT_EVENTS = [
  "pointerover",
  "pointerdown",
  "focusin",
  "keydown",
] as const;

// Printing, or a browser without IntersectionObserver, mounts every preview:
// a printout or PDF should show the demos, not empty boxes.
let printing = false;
const mountAllListeners = new Set<() => void>();
const onBeforePrint = () => {
  printing = true;
  // Commit before the browser lays out the page for print.
  flushSync(() => {
    for (const listener of mountAllListeners) {
      listener();
    }
  });
};
const subscribeMountAll = (listener: () => void) => {
  mountAllListeners.add(listener);
  if (mountAllListeners.size === 1) {
    window.addEventListener("beforeprint", onBeforePrint);
  }
  return () => {
    mountAllListeners.delete(listener);
    if (mountAllListeners.size === 0) {
      window.removeEventListener("beforeprint", onBeforePrint);
    }
  };
};
const readMountAll = () =>
  printing || typeof IntersectionObserver === "undefined";
// The server renders empty boxes; the browser decides after hydration.
const readMountAllOnServer = () => false;

const Example = ({ name }: { name: string }) => {
  const Component = examples[name];
  if (!Component) {
    return (
      <p className="text-muted-foreground text-sm">
        Example <code>{name}</code> not found.
      </p>
    );
  }
  return <Component />;
};

interface ExampleRendererProps {
  name: string;
  align?: "center" | "start" | "end";
  className?: string;
}

export const ExampleRenderer = ({
  name,
  align = "center",
  className,
}: ExampleRendererProps) => {
  const ref = useRef<HTMLDivElement>(null);
  // The server sends an empty preview box; the example mounts in the browser
  // when the box nears the viewport, as the home page's showcase tiles do.
  const [near, setNear] = useState(false);
  const mountAll = useSyncExternalStore(
    subscribeMountAll,
    readMountAll,
    readMountAllOnServer
  );
  const mounted = near || mountAll;
  const audioGate = useMemo(() => createDemoAudioGate(), []);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setNear(true);
        }
      },
      { rootMargin: PRELOAD_MARGIN }
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const element = ref.current;
    if (audioGate.armed || !element) {
      return;
    }
    const arm = () => {
      audioGate.arm();
      for (const type of INTENT_EVENTS) {
        element.removeEventListener(type, arm);
      }
    };
    for (const type of INTENT_EVENTS) {
      element.addEventListener(type, arm, { passive: true });
    }
    return () => {
      for (const type of INTENT_EVENTS) {
        element.removeEventListener(type, arm);
      }
    };
  }, [audioGate]);

  return (
    <div
      className={cn(
        "bg-background flex min-h-72 w-full justify-center rounded-xl border p-4 sm:p-10",
        align === "center" && "items-center",
        align === "start" && "items-start",
        align === "end" && "items-end",
        className
      )}
      aria-busy={!mounted}
      data-slot="component-preview"
      ref={ref}
    >
      <DemoAudioGateContext.Provider value={audioGate}>
        {mounted ? (
          <Suspense fallback={null}>
            <Example name={name} />
          </Suspense>
        ) : null}
      </DemoAudioGateContext.Provider>
    </div>
  );
};
