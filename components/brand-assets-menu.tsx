"use client";

// Adapted from @ncdai/brand-assets-menu (MIT). See THIRD_PARTY_NOTICES.md.
import {
  createElement,
  Suspense,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ComponentType, ReactElement } from "react";
import { toast } from "sonner";

import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";

type MenuContent = ComponentType;

const importContent = async (): Promise<MenuContent | null> => {
  try {
    const content = await import("@/components/brand-assets-menu-content");
    return content.default;
  } catch {
    // Offline, or a stale chunk after a deploy. The menu says so and closes.
    return null;
  }
};

// The items, icons and brand SVGs load when the menu is about to open, so
// they never weigh on a page that nobody right-clicks. A failed load resolves
// to null instead of throwing, so it can never take the page down.
let contentRequest: Promise<MenuContent | null> | null = null;
const loadContent = () => {
  if (!contentRequest) {
    contentRequest = importContent();
  }
  return contentRequest;
};

/** Forgets a failed load, so the next attempt fetches the chunk again. */
const forgetFailedContent = () => {
  contentRequest = null;
};

const preloadContent = async () => {
  if (!(await loadContent())) {
    forgetFailedContent();
  }
};

const LoadedContent = ({ onUnavailable }: { onUnavailable: () => void }) => {
  const Content = use(loadContent());
  useEffect(() => {
    if (!Content) {
      onUnavailable();
    }
  }, [Content, onUnavailable]);
  // The loaded module's component, not one created here.
  return Content ? createElement(Content) : null;
};

export const BrandAssetsMenu = ({ children }: { children: ReactElement }) => {
  const touchMenuOpened = useRef(false);
  const [open, setOpen] = useState(false);
  // "idle" until first opened; "failed" after the items could not load, so
  // the content unmounts and the next open tries again.
  const [content, setContent] = useState<"idle" | "shown" | "failed">("idle");
  const onUnavailable = useCallback(() => {
    setContent("failed");
    setOpen(false);
    toast.error("Could not open the brand menu. Try again in a moment.");
  }, []);

  return (
    <ContextMenu
      onOpenChange={(next, details) => {
        setOpen(next);
        if (next && content !== "shown") {
          if (content === "failed") {
            forgetFailedContent();
          }
          setContent("shown");
        }
        if (next && details.event.type.startsWith("touch")) {
          touchMenuOpened.current = true;
        }
      }}
      open={open}
    >
      <ContextMenuTrigger
        onFocus={preloadContent}
        onKeyDown={(event) => {
          if (
            event.key === "ContextMenu" ||
            (event.key === "F10" && event.shiftKey)
          ) {
            event.preventDefault();
            const bounds = event.currentTarget.getBoundingClientRect();
            // Use the primitive's normal context-menu positioning and focus flow.
            event.currentTarget.dispatchEvent(
              new MouseEvent("contextmenu", {
                bubbles: true,
                cancelable: true,
                clientX: bounds.left + bounds.width / 2,
                clientY: bounds.bottom,
              })
            );
          }
        }}
        onTouchCancel={() => {
          touchMenuOpened.current = false;
        }}
        onTouchEnd={(event) => {
          if (touchMenuOpened.current) {
            // Suppress the link's synthetic click after opening by long press.
            event.preventDefault();
            touchMenuOpened.current = false;
          }
        }}
        onPointerEnter={preloadContent}
        onTouchStart={preloadContent}
        render={children}
      />
      {content === "shown" ? (
        <Suspense fallback={null}>
          <LoadedContent onUnavailable={onUnavailable} />
        </Suspense>
      ) : null}
    </ContextMenu>
  );
};
