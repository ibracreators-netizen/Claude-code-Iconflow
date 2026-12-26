"use server";
import { revalidatePath } from "next/cache";
import { getStore } from "@/lib/auth/session";
import { run } from "@/lib/actions/result";
import { hasFullAccess } from "@/lib/permissions";
import { StoreError } from "@/lib/data/store";
import { issueCockpitToken, revealCockpitToken, setCockpitEnabled, type CockpitCard } from "@/lib/api/auth-server";

/*
 * Accès API du cockpit fondateur (Studio › Paramètres) : créer, remplacer, couper ou rallumer le jeton.
 * Réservé à un administrateur à accès complet, vérifié ici côté serveur à chaque appel. Afficher ou copier le jeton,
 * ou rallumer un accès coupé : seulement l'administrateur qui l'a créé (vérifié dans revealCockpitToken et
 * setCockpitEnabled). Un autre administrateur peut seulement couper l'accès ou remplacer le jeton.
 */
async function admin() {
  const store = await getStore();
  if (!hasFullAccess(store.session.profile)) throw new StoreError("admin_only");
  return store.session;
}
const rev = () => revalidatePath("/studio/parametres", "layout");

/** « Créer le jeton » (première fois) ou « Remplacer le jeton » : l'ancien cesse aussitôt de marcher. */
export async function issueCockpitTokenAction() {
  return run(async (): Promise<{ card: CockpitCard; token: string }> => { const s = await admin(); const r = await issueCockpitToken(s.user.id); rev(); return r; });
}
/** « Afficher » ou « Copier » : le jeton en clair, seulement pour l'administrateur qui l'a créé. */
export async function revealCockpitTokenAction() {
  return run(async (): Promise<string> => { const s = await admin(); return revealCockpitToken(s.user.id); });
}
/** « Accès actif » : couper l'accès (tout administrateur à accès complet) ou le rallumer (le créateur du jeton : le même jeton remarche). */
export async function setCockpitAccessAction(enabled: boolean) {
  return run(async (): Promise<CockpitCard> => { const s = await admin(); const card = await setCockpitEnabled(enabled === true, s.user.id); rev(); return card; });
}
