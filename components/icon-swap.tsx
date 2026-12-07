"use client";

import type { ComponentProps, ReactNode } from "react";
import { useCallback, useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

export function IconSwap({ children }: { children?: ReactNode }) {
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (container) {
      container.dataset.iconSwapReady = "";
    }
  }, []);

  return (
    <span className="contents" ref={containerRef}>
      {children}
    </span>
  );
}

export function IconSwapItem({
  as: Component = "div",
  className,
  ...props
}: ComponentProps<"div"> & {
  as?: "div" | "span";
}) {
  const animateOnSwap = useCallback((node: HTMLElement | null) => {
    if (node?.closest("[data-icon-swap-ready]")) {
      node.dataset.iconSwapAnimate = "";
    }
  }, []);

  return (
    <Component
      className={cn(
        "data-icon-swap-animate:motion-safe:animate-icon-swap-in",
        className
      )}
      ref={animateOnSwap}
      {...props}
    />
  );
}
