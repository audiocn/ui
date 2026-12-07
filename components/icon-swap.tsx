"use client";

import type { ComponentProps, ReactNode, Ref } from "react";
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
  ref: callerRef,
  ...props
}: ComponentProps<"div"> & {
  as?: "div" | "span";
  ref?: Ref<HTMLDivElement>;
}) {
  const animateOnSwap = useCallback(
    (node: HTMLDivElement | null) => {
      if (node?.closest("[data-icon-swap-ready]")) {
        node.dataset.iconSwapAnimate = "";
      }
      if (typeof callerRef === "function") {
        callerRef(node);
      } else if (callerRef) {
        callerRef.current = node;
      }
    },
    [callerRef]
  );

  return (
    <Component
      className={cn(
        "data-icon-swap-animate:motion-safe:animate-icon-swap-in",
        className
      )}
      {...props}
      ref={animateOnSwap}
    />
  );
}
