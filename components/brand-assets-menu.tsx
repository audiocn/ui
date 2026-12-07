"use client";

// Adapted from @ncdai/brand-assets-menu (MIT). See THIRD_PARTY_NOTICES.md.
import { lazy, Suspense, useRef, useState } from "react";
import type { ReactElement } from "react";

import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";

const loadContent = () => import("@/components/brand-assets-menu-content");
// The items, icons and brand SVGs load when the menu is about to open, so
// they never weigh on a page that nobody right-clicks.
const BrandAssetsMenuContent = lazy(loadContent);

const preloadContent = () => {
  loadContent();
};

export const BrandAssetsMenu = ({ children }: { children: ReactElement }) => {
  const touchMenuOpened = useRef(false);
  const [opened, setOpened] = useState(false);

  return (
    <ContextMenu
      onOpenChange={(open, details) => {
        if (open) {
          setOpened(true);
        }
        if (open && details.event.type.startsWith("touch")) {
          touchMenuOpened.current = true;
        }
      }}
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
      {opened ? (
        <Suspense fallback={null}>
          <BrandAssetsMenuContent />
        </Suspense>
      ) : null}
    </ContextMenu>
  );
};
