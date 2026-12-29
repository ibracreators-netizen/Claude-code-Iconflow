import type { Metadata } from "next";
import { Connections } from "../_components/sections";

export const metadata: Metadata = { title: "Connexions" };
export default function Page() { return <Connections />; }
