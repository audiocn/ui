import type { Metadata } from "next";
import Link from "next/link";

import { getPageMetadata } from "@/lib/social-metadata";

export const metadata: Metadata = getPageMetadata({
  description:
    "Experimental audio tools from audiocn. Try the 3D mixing desk and mix Walzer’s Kanal (Fable) live in your browser.",
  pathname: "/labs",
  title: "Labs",
});

const Labs = () => (
  <main className="mx-auto w-full max-w-3xl px-6 py-16">
    <h1 className="font-heading text-4xl font-medium">Labs</h1>
    <p className="text-muted-foreground mt-3">
      Experimental audio tools from audiocn.
    </p>
    <Link
      className="bg-card hover:bg-muted mt-8 block rounded-xl border p-6"
      href="/labs/mixing-desk"
      prefetch={false}
    >
      <h2 className="font-heading text-2xl">3D mixing desk ↗</h2>
      <p className="text-muted-foreground mt-2">
        Mix Walzer’s Kanal (Fable) live. Ride the faders, solo a part or change
        the intensity of the arrangement.
      </p>
    </Link>
  </main>
);
export default Labs;
