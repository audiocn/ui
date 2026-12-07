"use client";

import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import { Fragment, use } from "react";
import type { CSSProperties } from "react";

import type { ExampleCodeData } from "@/lib/docs/example-code";

const requests = new Map<string, Promise<ExampleCodeData | null>>();

const fetchCode = async (name: string): Promise<ExampleCodeData | null> => {
  try {
    const response = await fetch(`/example-code/${name}`);
    if (response.ok) {
      return await response.json();
    }
  } catch {
    // Offline or blocked: the tab says so below.
  }
  // Let the next open of the tab try again.
  requests.delete(name);
  return null;
};

/**
 * Starts loading an example's highlighted code, once per page. Call it when
 * the reader points at the Code tab so the code is there by the click.
 * Resolves to null when the code could not load.
 */
export const preloadExampleCode = (
  name: string
): Promise<ExampleCodeData | null> => {
  let request = requests.get(name);
  if (!request) {
    request = fetchCode(name);
    requests.set(name, request);
  }
  return request;
};

/**
 * The highlighted source of a docs example, the same markup the server's
 * code blocks render. Suspends until the code has loaded.
 */
export const ExampleCode = ({ name }: { name: string }) => {
  const data = use(preloadExampleCode(name));
  if (!data) {
    return (
      <p className="text-muted-foreground rounded-xl border p-4 text-sm">
        The code could not load. Open the tab again to retry.
      </p>
    );
  }
  const lastLine = data.lines.length - 1;

  return (
    <CodeBlock
      className={`my-0 ${data.pre.className}`}
      style={
        {
          "--shiki-dark": data.pre.style.dark,
          "--shiki-dark-bg": data.pre.style["dark-bg"],
          "--shiki-light": data.pre.style.light,
          "--shiki-light-bg": data.pre.style["light-bg"],
        } as CSSProperties
      }
      tabIndex={0}
    >
      <Pre>
        <code>
          {data.lines.map((tokens, line) => (
            // Lines never reorder, so their position is their identity.
            // oxlint-disable-next-line no-array-index-key
            <Fragment key={line}>
              <span className="line">
                {tokens.map(([text, style], token) => (
                  // oxlint-disable-next-line no-array-index-key
                  <span
                    key={token}
                    style={
                      {
                        "--shiki-dark": data.styles[style]?.dark,
                        "--shiki-dark-font-style":
                          data.styles[style]?.["dark-font-style"],
                        "--shiki-light": data.styles[style]?.light,
                        "--shiki-light-font-style":
                          data.styles[style]?.["light-font-style"],
                      } as CSSProperties
                    }
                  >
                    {text}
                  </span>
                ))}
              </span>
              {line < lastLine ? "\n" : null}
            </Fragment>
          ))}
        </code>
      </Pre>
    </CodeBlock>
  );
};
