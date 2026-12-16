import type { Metadata } from "next";

import { Studio } from "./studio";

export const metadata: Metadata = { title: "3D mixing desk" };
const DeskPage = () => <Studio />;
export default DeskPage;
