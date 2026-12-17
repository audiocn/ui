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

const OVERLAY_CLASS =
  "text-muted-foreground pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center font-mono text-xs tracking-widest uppercase transition-opacity duration-300";

interface GpuiDemoFrameProps {
  className?: string;
  demo: string;
  eager?: boolean;
  height: number;
  onHeight: (height: number) => void;
  src: string;
  variant: string;
}

/**
 * One load of one demo URL. The parent keys it by `src`, so a theme or preset
 * change (a new src), and a change back, always starts from "loading" with a
 * fresh iframe and a fresh timeout.
 */
const GpuiDemoFrame = ({
  className,
  demo,
  eager,
  height,
  onHeight,
  src,
  variant,
}: GpuiDemoFrameProps) => {
  const frame = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const iframe = frame.current;
      if (!iframe || event.source !== iframe.contentWindow) {
        return;
      }
      const data = event.data as { type?: string; height?: number };
      if (data?.type === "audiocn-gpui:ready") {
        setStatus("ready");
      } else if (data?.type === "audiocn-gpui:error") {
        // The deployed gallery doesn't have this example (or can't draw it).
        setStatus("failed");
      } else if (
        data?.type === "audiocn-gpui:size" &&
        typeof data.height === "number"
      ) {
        onHeight(Math.max(MIN_HEIGHT, Math.ceil(data.height)));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onHeight]);

  // A missing bundle still "loads" (an error page), so give up when the
  // demo hasn't said it's ready a while after its page loaded.
  useEffect(() => {
    if (!loaded || status !== "loading") {
      return;
    }
    const timer = window.setTimeout(() => {
      setStatus((current) => (current === "ready" ? current : "failed"));
    }, GPUI_READY_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [loaded, status]);

  const ready = status === "ready";
  return (
    <div
      className={cn("relative h-(--gpui-height) w-full", className)}
      data-slot="gpui-preview"
      data-status={status}
      style={{ "--gpui-height": `${height}px` } as CSSProperties}
    >
      {status !== "failed" && (
        // The demo is the gallery's own page: it needs scripts and its own origin to load the wasm.
        <iframe
          // A sandboxed demo that focuses itself is otherwise a console error.
          allow="focus-without-user-activation"
          className={cn(
            "absolute inset-0 size-full rounded-xl border-0 transition-opacity duration-300",
            ready ? "opacity-100" : "opacity-0"
          )}
          loading={eager ? "eager" : "lazy"}
          onError={() => setStatus("failed")}
          onLoad={() => setLoaded(true)}
          ref={frame}
          // Both together lift the sandbox only for a same-origin demo (a local `/gpui`);
          // production loads it from GitHub Pages, another origin.
          // oxlint-disable-next-line react/iframe-missing-sandbox
          sandbox="allow-scripts allow-same-origin"
          src={src}
          title={`${demo} ${variant} — live GPUI example`}
        />
      )}
      <div
        aria-hidden={ready}
        className={cn(OVERLAY_CLASS, ready ? "opacity-0" : "opacity-100")}
      >
        {status === "failed"
          ? "GPUI demo didn't load — see the Code tab"
          : "Loading GPUI"}
      </div>
    </div>
  );
};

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
  // Kept across theme changes, so the box doesn't jump while the new src loads.
  const [height, setHeight] = useState(initialHeight);

  if (demoRoot === null || !mounted) {
    const unavailable = demoRoot === null;
    return (
      <div
        className={cn("relative h-(--gpui-height) w-full", className)}
        data-slot="gpui-preview"
        data-status={unavailable ? "unavailable" : "loading"}
        style={{ "--gpui-height": `${height}px` } as CSSProperties}
      >
        <div className={cn(OVERLAY_CLASS, "opacity-100")}>
          {unavailable
            ? "Live GPUI demo not in this build — see the Code tab"
            : "Loading GPUI"}
        </div>
      </div>
    );
  }

  const theme = resolvedTheme === "dark" ? "dark" : "light";
  const params = new URLSearchParams({ demo, preset, theme, variant });
  const src = `${demoRoot}/index.html?${params}`;
  return (
    <GpuiDemoFrame
      className={className}
      demo={demo}
      eager={eager}
      height={height}
      key={src}
      onHeight={setHeight}
      src={src}
      variant={variant}
    />
  );
};
