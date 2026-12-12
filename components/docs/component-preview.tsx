import { ComponentPreviewTabs } from "@/components/docs/component-preview-tabs";

interface ComponentPreviewProps {
  align?: "center" | "start" | "end";
  className?: string;
  name: string;
}

/**
 * A live example and its code. The code is served from `/example-code/<name>`
 * and loads when the Code tab opens.
 */
export const ComponentPreview = ({
  align,
  className,
  name,
}: ComponentPreviewProps) => (
  <ComponentPreviewTabs align={align} className={className} name={name} />
);
