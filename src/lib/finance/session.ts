import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getSession } from "@/lib/auth/session";
import { StoreError, type Session } from "@/lib/data/store";
import { demoTables } from "@/lib/marketing/demo-store";
import { canAccess, canAccessSpace, homeFor, type ModuleKey } from "@/lib/permissions";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { nextFinancePage } from "./access";
import { DemoFinance } from "./demo-store";
import type { FinanceStore } from "./store";
import { SupabaseFinance } from "./supabase-store";

export { financeHome, nextFinancePage } from "./access";

/** Magasin Finance lié à la session (RLS en production, mémoire en démo). Le droit d'entrer se vérifie dans les fonctions ci-dessous. */
const financeStore = cache(async (): Promise<FinanceStore> => {
  const session = await getSession();
  if (!session) redirect("/login?next=/finance");
  if (session.demo || !isSupabaseConfigured()) return new DemoFinance(session, demoTables);
  return new SupabaseFinance(await createClient(), session);
});

/**
 * Entrer dans Finance (pour le cadre, le profil, les applications) : administrateur, ou comptable avec au moins une page.
 * Un client ou un commercial est renvoyé chez lui ; un membre de Studio à droits limités, ou un comptable à qui il ne reste
 * aucune page, au hub, qui dit pourquoi.
 */
export async function requireFinanceSpace(): Promise<FinanceStore> {
  const store = await financeStore(), { profile } = store.session;
  if (profile.role === "client" || profile.role === "marketing") redirect(homeFor(profile));
  if (!canAccessSpace(profile, "finance")) redirect("/hub?refuse=finance");
  return store;
}

/** Page de Finance : si le compte n'a pas le droit `module`, il ouvre sa première page permise. */
export async function requireFinance(module: ModuleKey): Promise<FinanceStore> {
  const store = await requireFinanceSpace(), { profile } = store.session;
  if (!canAccess(profile, module)) redirect(nextFinancePage(profile, module));
  return store;
}
/** La session seule, pour une page qui ne lit pas les comptes (profil, équipe, paramètres, recherche). `module` : le droit que demande la page. */
export async function financeSession(module?: ModuleKey): Promise<Session> {
  return (await (module ? requireFinance(module) : requireFinanceSpace())).session;
}
/** Magasin pour une server action ou un export : l'un des modules suffit. Sinon StoreError("forbidden_module"). */
export async function getFinanceStoreFor(...modules: ModuleKey[]): Promise<FinanceStore> {
  const store = await financeStore();
  if (!modules.some((m) => canAccess(store.session.profile, m))) throw new StoreError("forbidden_module");
  return store;
}
