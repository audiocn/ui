import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

import { gpuiDemoRootForBuild } from "./lib/docs/gpui-demo-root";

const withMDX = createMDX();

const nextConfig: NextConfig = {
  devIndicators: process.env.AUDIOCN_SOCIAL_CAPTURE === "1" ? false : undefined,
  // Where the GPUI previews load the wasm gallery from (see gpui-demo-root.ts).
  env: { NEXT_PUBLIC_GPUI_DEMO_ROOT: gpuiDemoRootForBuild(process.env) },
  experimental: {
    optimizePackageImports: ["@phosphor-icons/react", "@base-ui/react"],
  },
  outputFileTracingIncludes: {
    "/docs/**/*": [
      "./content/docs/**/*",
      "./components/**/*",
      "./hooks/**/*",
      "./lib/**/*",
    ],
  },
  redirects: () =>
    Promise.resolve([
      {
        destination: "/labs/mixing-desk",
        permanent: true,
        source: "/mix-set-3d",
      },
    ]),
  // Serves the Markdown twin of a docs page at `<page>.md`, for AI agents.
  rewrites: () =>
    Promise.resolve([
      { destination: "/llms.mdx/:path*", source: "/docs/:path*.md" },
    ]),
};

export default withMDX(nextConfig);
