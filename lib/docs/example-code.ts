import type { Element, ElementContent, Root } from "hast";

/**
 * A highlighted example in a compact form: the `<pre>`'s class and colours, a
 * table of token colours, and each line as `[text, style index]` tokens. A
 * style index of -1 means plain text. Served from `/example-code/<name>` and
 * rendered by `ExampleCode` when someone opens a preview's Code tab, so the
 * docs page itself carries no highlighted code for hidden tabs.
 */
export interface ExampleCodeData {
  pre: { className: string; style: ShikiVars };
  styles: ShikiVars[];
  lines: [string, number][][];
}

/** Shiki's dual-theme custom properties, as `--shiki-<name>`. */
export interface ShikiVars {
  dark?: string;
  light?: string;
  "dark-bg"?: string;
  "light-bg"?: string;
  "dark-font-style"?: string;
  "light-font-style"?: string;
  "dark-font-weight"?: string;
  "light-font-weight"?: string;
  "dark-text-decoration"?: string;
  "light-text-decoration"?: string;
}

const SHIKI_PREFIX = "--shiki-";

/** Reads a Shiki style attribute. Anything but its custom properties is dropped. */
const parseShikiVars = (style: string): ShikiVars => {
  const vars: Record<string, string> = {};
  for (const declaration of style.split(";")) {
    const colon = declaration.indexOf(":");
    const property = declaration.slice(0, colon).trim();
    if (colon > 0 && property.startsWith(SHIKI_PREFIX)) {
      vars[property.slice(SHIKI_PREFIX.length)] = declaration
        .slice(colon + 1)
        .trim();
    }
  }
  return vars as ShikiVars;
};

export const EXAMPLE_NAME = /^[a-z0-9-]+$/u;

const textOf = (node: ElementContent): string => {
  if (node.type === "text") {
    return node.value;
  }
  if (node.type === "element") {
    return node.children.map(textOf).join("");
  }
  return "";
};

const property = (node: Element, name: string): string => {
  const value = node.properties[name];
  if (Array.isArray(value)) {
    return value.join(" ");
  }
  return typeof value === "string" ? value : "";
};

const isElement = (node: ElementContent | Root["children"][number]) =>
  node.type === "element";

/** Packs Shiki's hast for one code block into `ExampleCodeData`. */
export const packHighlightedCode = (root: Root): ExampleCodeData => {
  const pre = root.children.find(isElement) as Element | undefined;
  const code = pre?.children.find(isElement) as Element | undefined;
  if (!(pre && code)) {
    throw new Error("Expected a <pre><code> block from the highlighter.");
  }
  const styleIndex = new Map<string, number>();
  const styles: ShikiVars[] = [];
  const indexFor = (style: string) => {
    if (style === "") {
      return -1;
    }
    let index = styleIndex.get(style);
    if (index === undefined) {
      index = styles.length;
      styles.push(parseShikiVars(style));
      styleIndex.set(style, index);
    }
    return index;
  };

  const lines: [string, number][][] = [];
  for (const line of code.children) {
    // Lines are `<span class="line">`, separated by "\n" text nodes.
    if (line.type !== "element") {
      continue;
    }
    lines.push(
      line.children.map((token): [string, number] => [
        textOf(token),
        token.type === "element" ? indexFor(property(token, "style")) : -1,
      ])
    );
  }

  return {
    lines,
    pre: {
      className: property(pre, "class"),
      style: parseShikiVars(property(pre, "style")),
    },
    styles,
  };
};
