"use server";
import type { ActionResult } from "@/lib/actions/result";
import type { Account, AccountKind, CockpitPrefs, MeasureKey, MetricKey, Provider } from "@/lib/cockpit/types";

/* Provisoire (contrat) : les noms, les arguments et les retours ne changent plus ; le contenu vient avec les données. */
const later = async (...asked: unknown[]) => ({ ok: false as const, error: asked.length ? "Pas encore disponible." : "Pas encore disponible." });

/** Le point du matin. Une valeur null efface celle du jour ; absente, elle ne change pas. `activite` : minutes. */
export async function saveCheckin(input: { day: string; sommeil?: number | string | null; energie?: number | null; activite?: number | string | null }): Promise<ActionResult<{ day: string }>> { return later(input); }
/** Une mesure à la main (argent versé, vues Instagram…). null efface. `account` : compte Instagram ou publicitaire. */
export async function saveMeasure(input: { key: MeasureKey; day: string; value: number | string | null; account?: string }): Promise<ActionResult<{ day: string }>> { return later(input); }
/** Crée (id = crypto.randomUUID() gardé jusqu'à la réponse) ou modifie un compte ; `amount` enregistre aussi son solde du jour. */
export async function saveAccount(input: { id: string; name: string; kind: AccountKind; amount?: number | string | null; day?: string }): Promise<ActionResult<{ account: Account }>> { return later(input); }
/** Ferme un compte à une date (il reste dans l'historique), ou le rouvre avec null. */
export async function closeAccount(input: { id: string; closed_on: string | null }): Promise<ActionResult<{ id: string }>> { return later(input); }
/** Efface un compte et tout son historique de soldes. */
export async function deleteAccount(input: { id: string }): Promise<ActionResult<{ id: string }>> { return later(input); }
/** Les soldes d'un jour, en un geste. */
export async function saveBalances(input: { day: string; items: { account_id: string; amount: number | string }[] }): Promise<ActionResult<{ count: number }>> { return later(input); }
/** Objectifs : null revient au repère du catalogue ou à ta normale. */
export async function saveTargets(input: { targets: Partial<Record<MetricKey, number | string | null>> }): Promise<ActionResult<{ count: number }>> { return later(input); }
export async function saveCockpitPrefs(input: Partial<Omit<CockpitPrefs, "monthly_spend">> & { monthly_spend?: number | string | null }): Promise<ActionResult<{ prefs: CockpitPrefs }>> { return later(input); }
/** Nouvelle clé du lien santé. Elle n'est montrée qu'ici, une fois ; l'ancienne cesse de marcher. */
export async function createHealthKey(): Promise<ActionResult<{ key: string; url: string }>> { return later(); }
export async function cutConnection(input: { provider: Provider }): Promise<ActionResult<{ provider: Provider }>> { return later(input); }
/** Ouvrir mon cockpit à mon second compte administrateur ; l'accepter depuis ce compte ; couper le lien, d'un côté ou de l'autre. */
export async function openCockpitTo(input: { profile_id: string }): Promise<ActionResult<{ profile_id: string }>> { return later(input); }
export async function acceptCockpit(): Promise<ActionResult<{ owner_id: string }>> { return later(); }
export async function cutCockpitLink(input: { profile_id: string }): Promise<ActionResult<{ profile_id: string }>> { return later(input); }
