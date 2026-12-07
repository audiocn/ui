"use client";

import dynamic from "next/dynamic";

import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useIdle } from "@/lib/idle";
import { cn } from "@/lib/utils";

// WebGL setup and the ogl bundle wait until the page is idle, so the hero
// text paints and the page hydrates without competing with them.
const WebThreads = dynamic(
  async () => {
    const threads = await import("@/components/home/web-threads");
    return threads.WebThreads;
  },
  { ssr: false }
);

/**
 * Woven threads behind the hero, still under reduced motion. Light mode
 * inverts the dark render: over white that gives dark threads exactly as
 * strong as the light ones on the dark page, with no grey veil between them.
 */
export const HeroThreads = () => {
  const reducedMotion = useReducedMotion();
  const idle = useIdle();

  if (!idle) {
    return null;
  }

  return (
    <WebThreads
      brightness={0.55}
      className={cn(
        "invert dark:invert-0",
        // Under reduced motion the threads appear without fading in.
        !reducedMotion && "animate-in fade-in duration-700"
      )}
      color1="#ffffff"
      color2="#666666"
      color3="#ffffff"
      falloff={0.59}
      fanMode="center"
      frequency={10.5}
      glow={0.013}
      grain={false}
      grainIntensity={0.06}
      mirror
      mouseInteraction={false}
      mouseStrength={0.55}
      opacity={1}
      position={0.16}
      shimmer={false}
      speed={reducedMotion ? 0 : 0.1}
      spread={0.07}
      taper={1.5}
      thickness={1.05}
      threadCount={5}
    />
  );
};
