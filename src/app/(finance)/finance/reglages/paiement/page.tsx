import type { Metadata } from "next";
import { Payment } from "../_components/sections";

export const metadata: Metadata = { title: "Paiement" };
export default function Page() { return <Payment />; }
