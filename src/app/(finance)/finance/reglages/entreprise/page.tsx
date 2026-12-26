import type { Metadata } from "next";
import { Company } from "../_components/sections";

export const metadata: Metadata = { title: "Entreprise" };
export default function Page() { return <Company />; }
