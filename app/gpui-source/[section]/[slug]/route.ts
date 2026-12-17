import { readdir } from "node:fs/promises";
import path from "node:path";

import { gpuiModulePath } from "@/lib/docs/gpui-source";
import { readSource } from "@/lib/docs/read-source";

export const revalidate = false;
export const dynamicParams = false;

const SECTIONS = ["components", "blocks", "hooks"] as const;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const MDX_FILE = /\.mdx$/u;

const modulePathFor = (section: string, slug: string) =>
  SLUG.test(section) && SLUG.test(slug)
    ? gpuiModulePath(`/docs/gpui/${section}/${slug}`)
    : undefined;

/** One plain-text file per GPUI docs page that documents a crate module. */
export const generateStaticParams = async () => {
  const listings = await Promise.all(
    SECTIONS.map(async (section) => ({
      files: await readdir(
        path.join(
          // oxlint-disable-next-line no-inline-comments
          /* turbopackIgnore: true */ process.cwd(),
          "content/docs/gpui",
          section
        )
      ),
      section,
    }))
  );
  return listings.flatMap(({ section, files }) =>
    files
      .filter((file) => MDX_FILE.test(file))
      .map((file) => file.replace(MDX_FILE, ""))
      // `index.mdx` is the section overview (`/docs/gpui/components`), not a module.
      .filter((slug) => slug !== "index" && modulePathFor(section, slug))
      .map((slug) => ({ section, slug }))
  );
};

/**
 * The Rust module a GPUI docs page documents, as plain text, for the page's
 * "Copy component source" action. Served by this site (built statically), so
 * it works while the repository is private and matches the deployed docs.
 */
export const GET = async (
  _request: Request,
  { params }: { params: Promise<{ section: string; slug: string }> }
) => {
  const { section, slug } = await params;
  const file = modulePathFor(section, slug);
  if (!file) {
    return new Response("Not found", { status: 404 });
  }
  let code: string;
  try {
    code = await readSource(file);
  } catch {
    // Production builds 404 before this runs (`dynamicParams`); `next dev` reaches it.
    return new Response("Not found", { status: 404 });
  }
  return new Response(`${code}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
