"use server";
/**
 * Actions du Cockpit. Chacune : administrateur à accès complet, saisie contrôlée (schemas.ts), geste (operations.ts), page
 * rafraîchie. Tout s'écrit chez le propriétaire rendu par my_cockpit(). Elles rendent { ok: true, data } ou { ok: false, error }
 * avec une phrase prête à montrer ; elles ne lèvent jamais d'erreur vers la page.
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { z } from "zod";
import { run, type ActionResult } from "@/lib/actions/result";
import { cockpitError } from "@/lib/cockpit/errors";
import * as op from "@/lib/cockpit/operations";
import * as S from "@/lib/cockpit/schemas";
import { getCockpitStore } from "@/lib/cockpit/session";
import type { CockpitStore } from "@/lib/cockpit/store";
import type { Account, AccountKind, CockpitPrefs, MeasureKey, MetricKey, Provider } from "@/lib/cockpit/types";
import { dayOf } from "@/lib/finance/calc";

async function act<R>(operation: (store: CockpitStore, ctx: op.Ctx) => Promise<R>): Promise<ActionResult<R>> {
  return run(async () => {
    try {
      const result = await operation(await getCockpitStore(), { today: dayOf(new Date()) });
      revalidatePath("/cockpit", "layout");
      return result;
    } catch (e) { throw cockpitError(e); }
  });
}
const checked = <T extends z.ZodType, R>(schema: T, input: unknown, operation: (store: CockpitStore, v: z.output<T>, ctx: op.Ctx) => Promise<R>) => act((store, ctx) => operation(store, S.parse(schema, input), ctx));

/** Le point du matin. Une valeur null efface celle du jour ; absente, elle ne change pas. `activite` : minutes. */
export async function saveCheckin(input: { day: string; sommeil?: number | string | null; energie?: number | null; activite?: number | string | null }): Promise<ActionResult<{ day: string }>> { return checked(S.checkinSchema, input, op.saveCheckin); }
/** Une mesure à la main (argent versé, vues Instagram…). null efface. `account` : compte Instagram ou publicitaire. */
export async function saveMeasure(input: { key: MeasureKey; day: string; value: number | string | null; account?: string }): Promise<ActionResult<{ day: string }>> { return checked(S.measureSchema, input, op.saveMeasure); }
/** Crée (id = crypto.randomUUID() gardé jusqu'à la réponse) ou modifie un compte ; `amount` enregistre aussi son solde du jour. */
export async function saveAccount(input: { id: string; name: string; kind: AccountKind; amount?: number | string | null; day?: string }): Promise<ActionResult<{ account: Account }>> { return checked(S.accountSchema, input, op.saveAccount); }
/** Ferme un compte à une date (il reste dans l'historique), ou le rouvre avec null. */
export async function closeAccount(input: { id: string; closed_on: string | null }): Promise<ActionResult<{ id: string }>> { return checked(S.closeSchema, input, op.closeAccount); }
/** Efface un compte et tout son historique de soldes. */
export async function deleteAccount(input: { id: string }): Promise<ActionResult<{ id: string }>> { return checked(S.idSchema, input, op.deleteAccount); }
/** Les soldes d'un jour, en un geste. */
export async function saveBalances(input: { day: string; items: { account_id: string; amount: number | string }[] }): Promise<ActionResult<{ count: number }>> { return checked(S.balancesSchema, input, op.saveBalances); }
/** Objectifs : null revient au repère du catalogue ou à ta normale. */
export async function saveTargets(input: { targets: Partial<Record<MetricKey, number | string | null>> }): Promise<ActionResult<{ count: number }>> { return checked(S.targetsSchema, input, op.saveTargets); }
export async function saveCockpitPrefs(input: Partial<Omit<CockpitPrefs, "monthly_spend">> & { monthly_spend?: number | string | null }): Promise<ActionResult<{ prefs: CockpitPrefs }>> { return checked(S.prefsSchema, input, op.savePrefs); }
/** Nouvelle clé du lien santé. Elle n'est montrée qu'ici, une fois ; l'ancienne cesse de marcher. */
export async function createHealthKey(): Promise<ActionResult<{ key: string; url: string }>> {
  return act(async (store) => {
    const h = await headers(), host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000", scheme = h.get("x-forwarded-proto")?.split(",")[0].trim() || (/^(localhost|127\.)/.test(host) ? "http" : "https");
    const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "") || `${scheme}://${host}`;
    return op.createHealthKey(store, `${base}/api/cockpit/sante`);
  });
}
export async function cutConnection(input: { provider: Provider }): Promise<ActionResult<{ provider: Provider }>> { return checked(S.providerSchema, input, op.cutConnection); }
/** Ouvrir mon cockpit à mon second compte administrateur ; l'accepter depuis ce compte ; couper le lien, d'un côté ou de l'autre. */
export async function openCockpitTo(input: { profile_id: string }): Promise<ActionResult<{ profile_id: string }>> { return checked(S.profileSchema, input, op.openTo); }
export async function acceptCockpit(): Promise<ActionResult<{ owner_id: string }>> { return act((store) => op.accept(store)); }
export async function cutCockpitLink(input: { profile_id: string }): Promise<ActionResult<{ profile_id: string }>> { return checked(S.profileSchema, input, op.cut); }
