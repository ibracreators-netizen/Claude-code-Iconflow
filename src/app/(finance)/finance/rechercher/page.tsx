import type { Metadata } from "next";
import type { FinanceStore } from "@/lib/finance/store";
import { allowedModules, canAccess } from "@/lib/permissions";
import { financeSession } from "@/lib/finance/session";
import { searchFinance } from "../_lib/search";
import { SearchView } from "./rechercher-client";

export const metadata: Metadata = { title: "Rechercher" };

/**
 * Le magasin de Finance. À brancher ici quand il existe : la recherche couvre alors aussi les factures, les clients, les
 * ventes et les dépenses que le compte a le droit de voir. Sans lui, elle ne propose que les pages.
 */
const financeData = async (): Promise<FinanceStore | null> => null;

/** Rechercher (loupe du téléphone, barre du haut, Ctrl/⌘ + K). Le texte cherché est dans l'adresse : « ← » y ramène. */
export default async function RechercherPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { profile } = await financeSession();
  const raw = (await searchParams).q;
  const q = String((Array.isArray(raw) ? raw[0] : raw) ?? "").trim().slice(0, 80);
  const store = await financeData();
  const sections = store && q.length >= 2 ? await searchFinance(store, q, (m) => canAccess(profile, m)) : [];
  return <SearchView q={q} allowed={allowedModules(profile)} sections={sections} withData={!!store} />;
}
