import type { Metadata } from "next";

import { getPageMetadata } from "@/lib/social-metadata";

import { Studio } from "./studio";

export const metadata: Metadata = getPageMetadata({
  description:
    "Mix Walzer’s Kanal (Fable) live on a 3D mixing desk in your browser: ride the faders, solo a part and change the intensity. An audiocn Labs experiment.",
  pathname: "/labs/mixing-desk",
  title: "3D mixing desk",
});
const DeskPage = () => <Studio />;
export default DeskPage;
