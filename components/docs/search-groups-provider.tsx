"use client";

import type { ReactNode } from "react";

import { SearchGroupsContext } from "@/components/docs/search-groups-context";
import type { SearchGroup } from "@/lib/search-groups";

/** Hands the docs pages, read on the server, to the search dialog. */
export const SearchGroupsProvider = ({
  groups,
  children,
}: {
  groups: SearchGroup[];
  children: ReactNode;
}) => (
  <SearchGroupsContext.Provider value={groups}>
    {children}
  </SearchGroupsContext.Provider>
);
