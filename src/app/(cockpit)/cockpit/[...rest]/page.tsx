import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cockpitSession } from "../_lib/session";

export const metadata: Metadata = { title: "Page introuvable" };

/** Toute adresse inconnue sous /cockpit : « Cette page n'existe pas », dans le cadre du Cockpit. */
export default async function UnknownPage() {
  await cockpitSession();
  notFound();
}
