"use client";

import { useTheme } from "next-themes";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties } from "react";

import { useSiteTheme } from "@/components/docs/theme-picker";
import { cn } from "@/lib/utils";

interface GpuiPreviewProps {
  className?: string;
  /** The gallery page, as in `crates/gallery/src/demos` (`knob`, `level-meter`). */
  demo: string;
  /**
   * Where the wasm gallery is served from; defaults to
   * `NEXT_PUBLIC_GPUI_DEMO_ROOT`. `null`: this build has no live demos.
   */
  demoRoot?: string | null;
  /** Load straight away instead of when scrolled near. */
  eager?: boolean;
  /** Height before the demo has measured itself, in CSS pixels. */
  initialHeight?: number;
  /** The example on that page; `default` is the first one. */
  variant?: string;
}

const subscribeNothing = () => () => {
  // Nothing changes: the value only differs between server and client.
};
const MIN_HEIGHT = 288;
/** After the page loads, how long the wasm gets to start before we give up. */
export const GPUI_READY_TIMEOUT_MS = 20_000;

/** `NEXT_PUBLIC_GPUI_DEMO_ROOT` without a trailing slash; empty or unset is `null`. */
export const resolveGpuiDemoRoot = (
  value: string | undefined
): string | null => {
  const root = value?.trim().replace(/\/+$/u, "");
  return root || null;
};

/**
 * Where the wasm build of the gallery lives: a path on this site (`/gpui`
 * after `pnpm gpui:build`) or another origin serving CI's `gpui-demos`
 * artifact. Unset, `pnpm build` ships no live GPUI demos.
 */
export const GPUI_DEMO_ROOT = resolveGpuiDemoRoot(
  process.env.NEXT_PUBLIC_GPUI_DEMO_ROOT
);

type Status = "loading" | "ready" | "failed";

/**
 * A live GPUI example: the real Rust component, compiled to WebAssembly and
 * drawn by GPUI's web platform. GPUI owns the whole document it runs in, so
 * each example is its own iframe; the wasm module is shared through the HTTP
 * cache. The demo reports its height, and follows the site's light/dark mode
 * and colour theme. Without a demo root, or when the demo doesn't start, the
 * box says so and the Code tab still has the Rust.
 */
export const GpuiPreview = ({
  className,
  demo,
  demoRoot = GPUI_DEMO_ROOT,
  eager,
  initialHeight = MIN_HEIGHT,
  variant = "default",
}: GpuiPreviewProps) => {
  const { resolvedTheme } = useTheme();
  const [preset] = useSiteTheme();
  // Wait for the client, so the iframe loads once and in the right theme.
  const mounted = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false
  );
  const frame = useRef<HTMLIFrameElement>(null);
  // Status per src, so a theme change (a new src) starts over.
  const [state, setState] = useState<{ src: string; status: Status } | null>(
    null
  );
  const [height, setHeight] = useState(initialHeight);

  const theme = resolvedTheme === "dark" ? "dark" : "light";
  const params = new URLSearchParams({ demo, preset, theme, variant });
  const src =
    mounted && demoRoot !== null ? `${demoRoot}/index.html?${params}` : null;
  const status: Status = state?.src === src ? state.status : "loading";

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const iframe = frame.current;
      if (!iframe || event.source !== iframe.contentWindow) {
        return;
      }
      const data = event.data as { type?: string; height?: number };
      if (data?.type === "audiocn-gpui:ready") {
        const ready = iframe.getAttribute("src");
        if (ready) {
          setState({ src: ready, status: "ready" });
        }
      } else if (
        data?.type === "audiocn-gpui:size" &&
        typeof data.height === "number"
      ) {
        setHeight(Math.max(MIN_HEIGHT, Math.ceil(data.height)));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // A missing bundle still "loads" (an error page), so give up when the
  // demo hasn't said it's ready a while after its page loaded.
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!src || loadedSrc !== src || status !== "loading") {
      return;
    }
    const timer = window.setTimeout(() => {
      setState((current) =>
        current?.src === src && current.status === "ready"
          ? current
          : { src, status: "failed" }
      );
    }, GPUI_READY_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [loadedSrc, src, status]);

  const ready = status === "ready";
  let message = "Loading GPUI";
  if (demoRoot === null) {
    message = "Live GPUI demo not in this build — see the Code tab";
  } else if (status === "failed") {
    message = "GPUI demo didn't load — see the Code tab";
  }

  return (
    <div
      className={cn("relative h-(--gpui-height) w-full", className)}
      data-slot="gpui-preview"
      data-status={demoRoot === null ? "unavailable" : status}
      style={{ "--gpui-height": `${height}px` } as CSSProperties}
    >
      {src && status !== "failed" && (
        // The demo is the gallery's own page; it needs scripts and its origin to load the wasm.
        // oxlint-disable-next-line react/iframe-missing-sandbox
        <iframe
          className={cn(
            "absolute inset-0 size-full rounded-xl border-0 transition-opacity duration-300",
            ready ? "opacity-100" : "opacity-0"
          )}
          key={src}
          loading={eager ? "eager" : "lazy"}
          onError={() => setState({ src, status: "failed" })}
          onLoad={() => setLoadedSrc(src)}
          ref={frame}
          src={src}
          title={`${demo} ${variant} — live GPUI example`}
        />
      )}
      <div
        aria-hidden={ready}
        className={cn(
          "text-muted-foreground pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center font-mono text-xs tracking-widest uppercase transition-opacity duration-300",
          ready ? "opacity-0" : "opacity-100"
        )}
      >
        {message}
      </div>
    </div>
  );
};
