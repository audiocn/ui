"use client";

import type { CSSProperties } from "react";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSiteTheme } from "@/hooks/use-site-theme";
import { THEMES, isTheme } from "@/lib/docs/site-themes";

export { useSiteTheme } from "@/hooks/use-site-theme";

/** Docs only: switches the colour theme so every preview can be seen in it. */
export const ThemePicker = () => {
  const [theme, setTheme] = useSiteTheme();

  return (
    <Select
      items={THEMES.map(({ label, value }) => ({ label, value }))}
      onValueChange={(next) => {
        if (isTheme(next)) {
          setTheme(next);
        }
      }}
      value={theme}
    >
      <SelectTrigger aria-label="Theme" className="w-28" size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {THEMES.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              <span
                aria-hidden
                className="size-3 shrink-0 rounded-full bg-(--swatch)"
                style={{ "--swatch": option.swatch } as CSSProperties}
              />
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
};
