import { notFound } from "next/navigation";
import { financeSession } from "../_lib/guard";

/** Toute adresse inconnue sous /finance : « Cette page n'existe pas », dans le cadre de Finance (et non l'écran général). */
export default async function UnknownPage() {
  await financeSession();
  notFound();
}
