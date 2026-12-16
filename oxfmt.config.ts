import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    ".agents/**",
    ".claude/**",
    ".source/**",
    "public/r/**",
    "scripts/walzer/songs/**",
    "test-results/**",
    "playwright-report/**",
  ],
});
