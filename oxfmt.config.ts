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
    // Walzer: upstream songs kept byte-identical, and their compiled output.
    "scripts/walzer/songs/**",
    "public/walzer/songs/**",
    "test-results/**",
    "playwright-report/**",
  ],
});
