"use client";

import { useSyncExternalStore } from "react";

import { GitHubStars } from "@/components/docs/github-stars";
import { siteConfig } from "@/lib/site";

let cachedCount: number | null = null;
let fetchStarted = false;
const listeners = new Set<() => void>();

const loadStars = async () => {
  try {
    const response = await fetch("/api/github-stars");
    if (!response.ok) {
      return;
    }
    const data: { stargazersCount?: unknown } = await response.json();
    if (
      typeof data.stargazersCount === "number" &&
      data.stargazersCount !== cachedCount
    ) {
      cachedCount = data.stargazersCount;
      for (const listener of listeners) {
        listener();
      }
    }
  } catch {
    // Keep empty count when offline or aborted.
  }
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (!fetchStarted) {
    fetchStarted = true;
    loadStars();
  }
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => cachedCount;
const getServerSnapshot = (): number | null => null;

/**
 * Navbar/sidebar link to the repo with a client-fetched star count from the
 * cached `/api/github-stars` endpoint, keeping layouts and docs fully static.
 */
export const GitHubStarsLink = () => {
  const stargazersCount = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );

  return (
    <GitHubStars
      repo={siteConfig.githubRepo}
      stargazersCount={stargazersCount}
    />
  );
};
