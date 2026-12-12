import { highlightHast } from "fumadocs-core/highlight";
import { describe, expect, it } from "vitest";

import { codeThemes } from "@/lib/docs/code-themes";
import { packHighlightedCode } from "@/lib/docs/example-code";

const highlight = (code: string) =>
  highlightHast(code, { defaultColor: false, lang: "tsx", themes: codeThemes });

describe("packHighlightedCode", () => {
  it("keeps every line and its text, with shared token colours", async () => {
    const code = 'const a = 1;\n\n// a comment <b>\nexport default "a";';
    const packed = packHighlightedCode(await highlight(code));

    expect(packed.lines).toHaveLength(4);
    expect(
      packed.lines.map((tokens) => tokens.map(([text]) => text).join(""))
    ).toEqual(code.split("\n"));
    expect(packed.pre.className).toContain("shiki");
    expect(packed.pre.style.dark).toMatch(/^#/u);
    expect(packed.pre.style["light-bg"]).toMatch(/^#/u);
    // Tokens point into one table of colours, with no duplicates.
    const keys = packed.styles.map((style) => JSON.stringify(style));
    expect(new Set(keys).size).toBe(keys.length);
    for (const tokens of packed.lines) {
      for (const [, style] of tokens) {
        expect(style).toBeLessThan(packed.styles.length);
      }
    }
  });
});
