import { createContext } from "react";

import type { SearchGroup } from "@/lib/search-groups";

export const SearchGroupsContext = createContext<SearchGroup[]>([]);
