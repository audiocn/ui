"use client";

import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import { Fragment, use, useEffect, useReducer } from "react";
import type { CSSProperties } from "react";

import { Button } from "@/components/ui/button";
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
  // The failure stays cached so the suspended tab can read it and show the
  // error. Forgetting it here would make that render fetch again, forever.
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

/** Forgets a failed load, so the next request fetches again. */
const forgetFailure = (name: string) => {
  requests.delete(name);
};

const CodeLoadError = ({
  name,
  onRetry,
}: {
  name: string;
  onRetry: () => void;
}) => {
  // Opening the tab again retries: the tab unmounts this when it closes.
  useEffect(
    () => () => {
      forgetFailure(name);
    },
    [name]
  );
  return (
    <div className="text-muted-foreground flex items-center justify-between gap-3 rounded-xl border p-4 text-sm">
      <p>The code could not load.</p>
      <Button onClick={onRetry} size="sm" variant="outline">
        Try again
      </Button>
    </div>
  );
};

/**
 * The highlighted source of a docs example, the same markup the server's
 * code blocks render. Suspends until the code has loaded, and shows an error
 * with a retry button if it could not.
 */
export const ExampleCode = ({ name }: { name: string }) => {
  const [, retry] = useReducer((attempt: number) => attempt + 1, 0);
  const data = use(preloadExampleCode(name));
  if (!data) {
    return (
      <CodeLoadError
        name={name}
        onRetry={() => {
          forgetFailure(name);
          retry();
        }}
      />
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
          "--shiki-dark-font-style": data.pre.style["dark-font-style"],
          "--shiki-dark-font-weight": data.pre.style["dark-font-weight"],
          "--shiki-dark-text-decoration":
            data.pre.style["dark-text-decoration"],
          "--shiki-light": data.pre.style.light,
          "--shiki-light-bg": data.pre.style["light-bg"],
          "--shiki-light-font-style": data.pre.style["light-font-style"],
          "--shiki-light-font-weight": data.pre.style["light-font-weight"],
          "--shiki-light-text-decoration":
            data.pre.style["light-text-decoration"],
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
                        "--shiki-dark-font-weight":
                          data.styles[style]?.["dark-font-weight"],
                        "--shiki-dark-text-decoration":
                          data.styles[style]?.["dark-text-decoration"],
                        "--shiki-light": data.styles[style]?.light,
                        "--shiki-light-font-style":
                          data.styles[style]?.["light-font-style"],
                        "--shiki-light-font-weight":
                          data.styles[style]?.["light-font-weight"],
                        "--shiki-light-text-decoration":
                          data.styles[style]?.["light-text-decoration"],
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
