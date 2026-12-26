import type { Metadata } from "next";
import { Account } from "../_components/sections";

export const metadata: Metadata = { title: "Mon compte" };
export default function Page() { return <Account />; }
