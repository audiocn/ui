"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";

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
  const audioGate = useMemo(() => createDemoAudioGate(), []);

  useEffect(() => {
    const element = ref.current;
    if (!element) {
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
      data-slot="component-preview"
      ref={ref}
    >
      <DemoAudioGateContext.Provider value={audioGate}>
        {near ? (
          <Suspense fallback={null}>
            <Example name={name} />
          </Suspense>
        ) : null}
      </DemoAudioGateContext.Provider>
    </div>
  );
};
