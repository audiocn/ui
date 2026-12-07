"use client";

import type { SharedProps } from "fumadocs-ui/contexts/search";
import { lazy } from "react";

const DocsSearchDialog = lazy(async () => {
  const { DocsSearchDialog: Dialog } =
    await import("@/components/docs/search-dialog");
  return { default: Dialog };
});

/** Loads the search dialog chunk on first open instead of on every route. */
export const LazyDocsSearchDialog = (props: SharedProps) => (
  <DocsSearchDialog {...props} />
);
