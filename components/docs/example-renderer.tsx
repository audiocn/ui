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
import { hurryDemoAudio } from "@/lib/docs/demo-audio";
import { holdDemoActions } from "@/lib/docs/hold-demo-actions";
import {
  createDemoAudioGate,
  DemoAudioGateContext,
} from "@/lib/docs/use-demo-audio";
import { cn } from "@/lib/utils";

/** Start a preview this far before it scrolls into view. */
const PRELOAD_MARGIN = "200px";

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

  // Demo audio is prepared in idle time once the example mounts; an action
  // that arrives first waits for it and then runs.
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    return holdDemoActions(element, audioGate, hurryDemoAudio);
  }, [audioGate]);

  const waiting = useSyncExternalStore(
    audioGate.subscribe,
    () => audioGate.waiting,
    () => false
  );
  const audioState = useSyncExternalStore(
    audioGate.subscribe,
    () => {
      if (!audioGate.needed) {
        return "none";
      }
      return audioGate.ready ? "ready" : "preparing";
    },
    () => "none"
  );

  return (
    <div
      className={cn(
        "bg-background relative flex min-h-72 w-full justify-center rounded-xl border p-4 sm:p-10",
        align === "center" && "items-center",
        align === "start" && "items-start",
        align === "end" && "items-end",
        className
      )}
      aria-busy={!mounted}
      data-demo-audio={audioState === "none" ? undefined : audioState}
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
      {/* Shown when someone acts before the demo audio is ready. Empty, it
          stays in the accessibility tree (visually hidden), so screen readers
          know the live region before it speaks. */}
      <output
        aria-live="polite"
        className="text-muted-foreground bg-background/90 pointer-events-none absolute top-2 right-2 rounded-md border px-2 py-1 text-xs empty:sr-only"
        data-slot="demo-audio-status"
      >
        {waiting ? "Preparing audio…" : null}
      </output>
    </div>
  );
};
