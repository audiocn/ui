import { siteConfig } from "@/lib/site";

const ONE_HOUR_IN_SECONDS = 3600;
const ONE_DAY_IN_SECONDS = 86_400;

/**
 * Returns the repository's GitHub star count, cached hourly at the edge on
 * success so docs and home pages stay fully static. Fallback responses send
 * `no-store` so rate limits or transient GitHub errors are never cached.
 */
export const GET = async () => {
  try {
    const response = await fetch(
      `https://api.github.com/repos/${siteConfig.githubRepo}`,
      {
        headers: { Accept: "application/vnd.github+json" },
        next: { revalidate: ONE_HOUR_IN_SECONDS },
      }
    );
    if (response.ok) {
      const data: { stargazers_count?: unknown } = await response.json();
      if (typeof data.stargazers_count === "number") {
        return Response.json(
          { stargazersCount: data.stargazers_count },
          {
            headers: {
              "Cache-Control": `public, s-maxage=${ONE_HOUR_IN_SECONDS}, stale-while-revalidate=${ONE_DAY_IN_SECONDS}`,
            },
          }
        );
      }
    }
  } catch {
    // Fall through to uncached fallback when GitHub is unreachable.
  }

  return Response.json(
    { stargazersCount: null },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
};
