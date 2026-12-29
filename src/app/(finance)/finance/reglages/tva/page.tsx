import type { Metadata } from "next";
import { Vat } from "../_components/sections";

export const metadata: Metadata = { title: "TVA" };
export default function Page() { return <Vat />; }
