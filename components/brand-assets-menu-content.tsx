"use client";

// Adapted from @ncdai/brand-assets-menu (MIT). See THIRD_PARTY_NOTICES.md.
import {
  DownloadSimpleIcon,
  FilePngIcon,
  FileSvgIcon,
  TextTIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";

import { BrandLogo } from "@/components/brand-logo";
import {
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
} from "@/components/ui/context-menu";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { logomarkSVG, logotypeSVG } from "@/lib/brand-assets.json";

/**
 * The items of the brand assets menu. Loaded on demand by `BrandAssetsMenu`,
 * so the icons and the brand SVGs stay out of every page's first load.
 */
const BrandAssetsMenuContent = () => {
  const { copy } = useCopyToClipboard({
    onCopyError: () =>
      toast.error("Could not copy. Download the brand assets instead."),
    onCopySuccess: () => toast.success("Copied as SVG"),
  });

  return (
    <ContextMenuContent aria-label="Brand assets" className="w-64">
      <ContextMenuGroup>
        <ContextMenuLabel>audiocn</ContextMenuLabel>
        <ContextMenuItem onClick={async () => await copy(logomarkSVG)}>
          <BrandLogo className="size-4" size={16} />
          Copy logo as SVG
        </ContextMenuItem>
        <ContextMenuItem onClick={async () => await copy(logotypeSVG)}>
          <TextTIcon />
          Copy wordmark as SVG
        </ContextMenuItem>
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ContextMenuItem
          render={
            <a
              aria-label="Download logo SVG"
              download="audiocn-logo.svg"
              href="/brand/logo.svg"
            />
          }
        >
          <FileSvgIcon />
          Download logo SVG
        </ContextMenuItem>
        <ContextMenuItem
          render={
            <a
              aria-label="Download logo PNG"
              download="audiocn-logo.png"
              href="/brand/logo.png"
            />
          }
        >
          <FilePngIcon />
          Download logo PNG
        </ContextMenuItem>
        <ContextMenuItem
          render={
            <a
              aria-label="Download brand assets"
              download="audiocn-brand-assets.zip"
              href="/brand/audiocn-brand-assets.zip"
            />
          }
        >
          <DownloadSimpleIcon />
          Download brand assets
        </ContextMenuItem>
      </ContextMenuGroup>
    </ContextMenuContent>
  );
};

export default BrandAssetsMenuContent;
