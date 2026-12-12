import { ServerCodeBlock } from "fumadocs-ui/components/codeblock.rsc";

import { GpuiPreview } from "@/components/docs/gpui-preview";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { codeThemes } from "@/lib/docs/code-themes";
import { readGpuiExample } from "@/lib/docs/gpui-source";

interface GpuiExampleProps {
  /** Rust to show in the Code tab instead of the gallery's source. */
  code?: string;
  /** The gallery page (`knob`). */
  demo: string;
  eager?: boolean;
  /** Height before the demo measures itself. */
  height?: number;
  /** The example on that page; `default` is the first one. */
  variant?: string;
}

/**
 * `<ComponentPreview>` for GPUI: the live wasm example, and the Rust that
 * draws it, read from the gallery crate so it can't drift.
 *
 * React previews load their code by registry name (`ComponentPreviewTabs`);
 * a GPUI example has no registry entry, so its Rust is highlighted here, at
 * build time, and the preview box matches the React one.
 */
export const GpuiExample = async ({
  code,
  demo,
  eager,
  height,
  variant = "default",
}: GpuiExampleProps) => {
  const source = code ?? (await readGpuiExample(demo, variant));

  return (
    <div className="not-prose my-6">
      <Tabs defaultValue="preview">
        <TabsList variant="line">
          <TabsTrigger value="preview">Preview</TabsTrigger>
          <TabsTrigger value="code">Code</TabsTrigger>
        </TabsList>
        <TabsContent value="preview">
          <div
            className="bg-background relative flex min-h-72 w-full items-center justify-center rounded-xl border"
            data-slot="component-preview"
          >
            <GpuiPreview
              className="rounded-xl"
              demo={demo}
              eager={eager}
              initialHeight={height}
              variant={variant}
            />
          </div>
        </TabsContent>
        <TabsContent
          className="[&_figure]:my-0 [&_pre]:max-h-[32rem]"
          value="code"
        >
          <ServerCodeBlock code={source} lang="rust" themes={codeThemes} />
        </TabsContent>
      </Tabs>
    </div>
  );
};
