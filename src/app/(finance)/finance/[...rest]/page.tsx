import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { financeSession } from "@/lib/finance/session";

export const metadata: Metadata = { title: "Page introuvable" };

/** Toute adresse inconnue sous /finance : « Cette page n'existe pas », dans le cadre de Finance (et non l'écran général). */
export default async function UnknownPage() {
  await financeSession();
  notFound();
}
