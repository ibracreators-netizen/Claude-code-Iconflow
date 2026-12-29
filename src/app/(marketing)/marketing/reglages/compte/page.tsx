import type { Metadata } from "next";
import { Account } from "../account";

export const metadata: Metadata = { title: "Mon compte" };
export default function Page() { return <Account />; }
