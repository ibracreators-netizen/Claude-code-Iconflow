"use server";
import { revalidatePath } from "next/cache";
import { getStore } from "@/lib/auth/session";
import { run } from "@/lib/actions/result";
import { hasFullAccess } from "@/lib/permissions";
import { StoreError } from "@/lib/data/store";
import { issueCockpitToken, revealCockpitToken, setCockpitEnabled, type CockpitCard } from "@/lib/api/auth-server";

/*
 * Accès API du cockpit fondateur (Studio › Paramètres) : créer, remplacer, couper ou rallumer le jeton.
 * Réservé à un administrateur à accès complet, vérifié ici côté serveur à chaque appel.
 */
async function admin() {
  const store = await getStore();
  if (!hasFullAccess(store.session.profile)) throw new StoreError("admin_only");
  return store.session;
}
const rev = () => revalidatePath("/studio/parametres");

/** « Créer le jeton » (première fois) ou « Remplacer le jeton » : l'ancien cesse aussitôt de marcher. */
export async function issueCockpitTokenAction() {
  return run(async (): Promise<{ card: CockpitCard; token: string }> => { const s = await admin(); const r = await issueCockpitToken(s.user.id); rev(); return r; });
}
/** « Afficher » ou « Copier » : le jeton en clair, seulement pour l'administrateur qui le demande. */
export async function revealCockpitTokenAction() {
  return run(async (): Promise<string> => { await admin(); return revealCockpitToken(); });
}
/** « Accès actif » : couper ou rallumer l'accès (le même jeton remarche une fois rallumé). */
export async function setCockpitAccessAction(enabled: boolean) {
  return run(async (): Promise<CockpitCard> => { await admin(); const card = await setCockpitEnabled(enabled === true); rev(); return card; });
}
