import { siteConfig } from "@/lib/site";

const ONE_HOUR_IN_SECONDS = 3600;
const ONE_DAY_IN_SECONDS = 86_400;

/**
 * Returns the repository's GitHub star count, cached hourly at the edge so
 * docs and home pages stay fully static instead of revalidating hourly.
 */
export const GET = async () => {
  let stargazersCount = 0;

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
        stargazersCount = data.stargazers_count;
      }
    }
  } catch {
    // Keep fallback 0 when GitHub is unreachable or private.
  }

  return Response.json(
    { stargazersCount },
    {
      headers: {
        "Cache-Control": `public, s-maxage=${ONE_HOUR_IN_SECONDS}, stale-while-revalidate=${ONE_DAY_IN_SECONDS}`,
      },
    }
  );
};
