"use client";

import { Suspense } from "react";
import type { ReactNode } from "react";

import {
  ExampleCode,
  preloadExampleCode,
} from "@/components/docs/example-code";
import { ExampleRenderer } from "@/components/docs/example-renderer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface ComponentPreviewTabsProps {
  align?: "center" | "start" | "end";
  className?: string;
  name: string;
}

const CodePlaceholder = ({ children }: { children?: ReactNode }) => (
  <div className="bg-card text-muted-foreground flex min-h-48 items-center justify-center rounded-xl border p-4 text-sm">
    {children}
  </div>
);

/**
 * A live preview and its source. The source is highlighted at build time but
 * only fetched when the Code tab opens (or is pointed at), so hidden code
 * costs the page nothing.
 */
export const ComponentPreviewTabs = ({
  align = "center",
  className,
  name,
}: ComponentPreviewTabsProps) => {
  const preload = () => {
    preloadExampleCode(name);
  };

  return (
    <div className="not-prose my-6">
      <Tabs defaultValue="preview">
        <TabsList variant="line">
          <TabsTrigger value="preview">Preview</TabsTrigger>
          <TabsTrigger onFocus={preload} onPointerEnter={preload} value="code">
            Code
          </TabsTrigger>
        </TabsList>
        <TabsContent value="preview">
          <ExampleRenderer align={align} className={className} name={name} />
        </TabsContent>
        <TabsContent
          className="[&_figure]:my-0 [&_pre]:max-h-[32rem]"
          value="code"
        >
          <Suspense fallback={<CodePlaceholder>Loading code…</CodePlaceholder>}>
            <ExampleCode name={name} />
          </Suspense>
        </TabsContent>
      </Tabs>
    </div>
  );
};
