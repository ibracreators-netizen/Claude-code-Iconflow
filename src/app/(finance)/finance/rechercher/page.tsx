import type { Metadata } from "next";
import { allowedModules, canAccess } from "@/lib/permissions";
import { requireFinanceSpace } from "@/lib/finance/session";
import { searchFinance } from "../_lib/search";
import { SearchView } from "./rechercher-client";

export const metadata: Metadata = { title: "Rechercher" };

/** Rechercher (loupe du téléphone, barre du haut, Ctrl/⌘ + K). Le texte cherché est dans l'adresse : « ← » y ramène. */
export default async function RechercherPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const store = await requireFinanceSpace(), { profile } = store.session;
  const raw = (await searchParams).q;
  const q = String((Array.isArray(raw) ? raw[0] : raw) ?? "").trim().slice(0, 80);
  const sections = q.length >= 2 ? await searchFinance(store, q, (m) => canAccess(profile, m)) : [];
  return <SearchView q={q} allowed={allowedModules(profile)} sections={sections} />;
}
