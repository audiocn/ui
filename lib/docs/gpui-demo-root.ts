/**
 * Where CI publishes main's wasm gallery: GitHub Pages, deployed by the
 * `pages` job of `.github/workflows/gpui.yml`.
 */
export const GPUI_PAGES_DEMO_ROOT = "https://audiocn.github.io/ui";

/**
 * `NEXT_PUBLIC_GPUI_DEMO_ROOT` for a `next build`, read by `next.config.ts`.
 *
 * - Set (even empty, which turns the live demos off): used as is.
 * - Unset on Vercel: main's demos on GitHub Pages, so a deploy can't ship
 *   GPUI pages whose previews only say "not in this build".
 * - Unset elsewhere: none. Try them locally with `pnpm gpui:build` and
 *   `NEXT_PUBLIC_GPUI_DEMO_ROOT=/gpui`.
 */
export const gpuiDemoRootForBuild = (
  env: Readonly<Record<string, string | undefined>>
): string =>
  env.NEXT_PUBLIC_GPUI_DEMO_ROOT ?? (env.VERCEL ? GPUI_PAGES_DEMO_ROOT : "");
