import { readdir } from "node:fs/promises";
import path from "node:path";

import { highlightHast } from "fumadocs-core/highlight";

import { codeThemes } from "@/lib/docs/code-themes";
import { EXAMPLE_NAME, packHighlightedCode } from "@/lib/docs/example-code";
import { readSource } from "@/lib/docs/read-source";

export const revalidate = false;
export const dynamicParams = false;

const EXAMPLE_FILE = /\.tsx$/u;

/** Every example, highlighted at build time and served as a static file. */
export const generateStaticParams = async () => {
  const files = await readdir(
    path.join(
      // oxlint-disable-next-line no-inline-comments
      /* turbopackIgnore: true */ process.cwd(),
      "components/examples"
    )
  );
  return files
    .filter((file) => EXAMPLE_FILE.test(file))
    .map((file) => ({ name: file.replace(EXAMPLE_FILE, "") }));
};

/**
 * The highlighted source of one docs example, fetched when a reader opens a
 * preview's Code tab instead of shipping every hidden tab with the page.
 */
export const GET = async (
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) => {
  const { name } = await params;
  if (!EXAMPLE_NAME.test(name)) {
    return new Response("Not found", { status: 404 });
  }
  let code: string;
  try {
    code = await readSource(`components/examples/${name}.tsx`);
  } catch {
    // Unknown example. Production builds 404 before this runs
    // (`dynamicParams`); `next dev` reaches it.
    return new Response("Not found", { status: 404 });
  }
  const hast = await highlightHast(code, {
    defaultColor: false,
    lang: "tsx",
    themes: codeThemes,
  });
  return Response.json(packHighlightedCode(hast));
};
