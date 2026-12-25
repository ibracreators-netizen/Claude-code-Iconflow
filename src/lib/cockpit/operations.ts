/**
 * Les gestes du Cockpit, une fois la saisie lue : mêmes règles pour les actions, l'API par jeton et les vérifications.
 * Module pur : le magasin et le jour (heure de Paris) sont donnés par l'appelant.
 */
import type { z } from "zod";
import { cleanText } from "@/lib/marketing/payments";
import { refuse } from "./errors";
import { newHealthKey, hashKey } from "./health";
import * as S from "./schemas";
import type { CockpitStore, MeasureInput, MeasureRef } from "./store";
import { MEASURES, type Account, type CockpitPrefs, type MeasureKey, type MeasureSource, type Provider } from "./types";

type Out<T extends z.ZodType> = z.output<T>;
export interface Ctx { today: string }
export const MAX_ACCOUNTS = 100;
const same = (a: string, b: string) => fold(a) === fold(b);
/** Sans majuscules, accents ni espaces en trop : « Livret A » et « livret a » sont le même compte. */
export const fold = (s: string): string => cleanText(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const blank = (v: unknown) => v === null || (typeof v === "string" && !v.trim());

/* ─── Santé, Instagram, versements ─────────────────────────────────────── */

export async function saveCheckin(store: CockpitStore, v: Out<typeof S.checkinSchema>, { today }: Ctx): Promise<{ day: string }> {
  const day = S.pastDay(v.day, today), put: MeasureInput[] = [], drop: MeasureRef[] = [];
  for (const key of ["sommeil", "energie", "activite"] as const) {
    const raw = v[key];
    if (raw === undefined) continue;
    if (blank(raw)) { drop.push({ key, account: "", day }); continue; }
    const r = S.readMeasure(key, raw!);
    if (r.error !== null) throw refuse(r.error);
    put.push({ key, account: "", day, value: r.value, source: "toi" });
  }
  if (!put.length && !drop.length) throw refuse("Note au moins une chose : ton sommeil, ton énergie ou ton activité.");
  if (put.length) await store.putMeasures(put);
  if (drop.length) await store.removeMeasures(drop);
  return { day };
}

/**
 * Le compte à écrire pour une mesure d'Instagram ou de publicité, retrouvé malgré une autre façon de l'écrire. Un total sans
 * compte, à côté de comptes déjà suivis un par un, compterait deux fois : un seul compte connu est repris, sinon il faut le dire.
 */
export async function accountFor(store: CockpitStore, key: MeasureKey, raw: string | null | undefined): Promise<string> {
  const name = S.accountName(key, raw);
  if (MEASURES[key].scope !== "agence") return "";
  const known = (await store.measureAccounts(key)).filter(Boolean);
  if (name) return known.find((k) => same(k, name)) ?? name;
  if (known.length > 1) throw refuse(`${MEASURES[key].label} : précise le compte (${known.slice(0, 5).join(", ")}).`);
  return known[0] ?? "";
}

export async function saveMeasure(store: CockpitStore, v: Out<typeof S.measureSchema>, { today }: Ctx): Promise<{ day: string }> {
  const day = S.pastDay(v.day, today), account = await accountFor(store, v.key, v.account), ref = { key: v.key, account, day };
  if (blank(v.value)) { await store.removeMeasures([ref]); return { day }; }
  const r = S.readMeasure(v.key, v.value!);
  if (r.error !== null) throw refuse(r.error);
  await store.putMeasures([{ ...ref, value: r.value, source: "toi" }]);
  return { day };
}

export interface AutoMeasure { key: MeasureKey; value: number | string; day?: string; account?: string | null }
/** Une liste de mesures venues de Claude ou d'un service : tout est vérifié avant d'écrire la première. */
export async function recordMeasures(store: CockpitStore, items: readonly AutoMeasure[], source: Exclude<MeasureSource, "toi">, { today }: Ctx): Promise<{ saved: number; kept: MeasureRef[] }> {
  const known = new Map<string, Promise<string>>(), rows: MeasureInput[] = [];
  for (const [i, m] of items.entries()) {
    const at = items.length > 1 ? `Mesure ${i + 1} : ` : "", day = S.pastDay(m.day ?? today, today), r = S.readMeasure(m.key, m.value), id = `${m.key}|${m.account ?? ""}`;
    if (r.error !== null) throw refuse(`${at}${r.error}`);
    if (!known.has(id)) known.set(id, accountFor(store, m.key, m.account));
    rows.push({ key: m.key, account: await known.get(id)!, day, value: r.value, source });
  }
  return store.putMeasures(rows);
}

/* ─── Comptes et soldes ────────────────────────────────────────────────── */

/** Une dette s'écrit en positif : « −12 000 » et « 12 000 » veulent dire la même chose. */
const amountFor = (account: Pick<Account, "kind" | "name">, raw: number | string) => { const n = S.readAmount(raw, `« ${account.name} » : ce montant`); return account.kind === "dette" ? Math.abs(n) : n; };

export async function saveAccount(store: CockpitStore, v: Out<typeof S.accountSchema>, { today }: Ctx): Promise<{ account: Account }> {
  const accounts = await store.accounts(), day = S.pastDay(v.day ?? today, today), amount = v.amount === undefined || blank(v.amount) ? null : amountFor(v, v.amount!);
  if (accounts.some((a) => a.id !== v.id && !a.closed_on && same(a.name, v.name))) throw refuse(`Tu as déjà un compte « ${v.name} » : donne-lui un autre nom.`);
  if (accounts.length >= MAX_ACCOUNTS && !accounts.some((a) => a.id === v.id)) throw refuse(`${MAX_ACCOUNTS} comptes au plus.`);
  const account = await store.saveAccount({ id: v.id, name: v.name, kind: v.kind });
  if (amount !== null) await store.putBalances([{ account_id: account.id, day, amount, source: "toi" }]);
  return { account };
}
export async function closeAccount(store: CockpitStore, v: Out<typeof S.closeSchema>, { today }: Ctx): Promise<{ id: string }> {
  await store.closeAccount(v.id, v.closed_on === null ? null : S.pastDay(v.closed_on, today));
  return { id: v.id };
}
export async function deleteAccount(store: CockpitStore, v: Out<typeof S.idSchema>): Promise<{ id: string }> { await store.deleteAccount(v.id); return { id: v.id }; }

export async function saveBalances(store: CockpitStore, v: Out<typeof S.balancesSchema>, { today }: Ctx): Promise<{ count: number }> {
  const day = S.pastDay(v.day, today), accounts = new Map((await store.accounts()).map((a) => [a.id, a]));
  const rows = v.items.map((i) => {
    const a = accounts.get(i.account_id);
    if (!a) throw refuse("Un de ces comptes n'existe plus. Recharge la page.");
    if (a.closed_on && day > a.closed_on) throw refuse(`« ${a.name} » est fermé à cette date.`);
    return { account_id: a.id, day, amount: amountFor(a, i.amount), source: "toi" as const };
  });
  return { count: (await store.putBalances(rows)).saved };
}
/**
 * Soldes envoyés par Claude, par nom de compte. `canList` : Claude a le droit de lire l'argent personnel ; sinon un nom
 * inconnu est refusé sans citer les comptes qui existent.
 */
export async function recordBalances(store: CockpitStore, items: readonly { account: string; amount: number | string }[], input: { day?: string; canList: boolean }, { today }: Ctx): Promise<{ saved: number; kept: string[] }> {
  const day = S.pastDay(input.day ?? today, today), open = (await store.accounts()).filter((a) => !a.closed_on || day <= a.closed_on), names = new Map(open.map((a) => [a.id, a.name]));
  const rows = items.map((i) => {
    const hits = open.filter((a) => same(a.name, i.account));
    if (!hits.length) throw refuse(`Aucun compte ouvert ne s'appelle « ${cleanText(i.account).slice(0, 80)} ».${input.canList ? (open.length ? ` Comptes : ${open.slice(0, 20).map((a) => `« ${a.name} »`).join(", ").slice(0, 150)}.` : " Crée-le dans Cockpit › Mon argent.") : " Donne son nom exact, tel qu'il est écrit dans Cockpit › Mon argent."}`);
    if (hits.length > 1) throw refuse(`Plusieurs comptes s'appellent « ${hits[0].name} » : renomme-les dans Cockpit › Mon argent.`);
    return { account_id: hits[0].id, day, amount: amountFor(hits[0], i.amount), source: "claude" as const };
  });
  const r = await store.putBalances(rows);
  return { saved: r.saved, kept: r.kept.map((id) => names.get(id) ?? "") };
}

/* ─── Réglages, connexions, second compte ──────────────────────────────── */

export async function saveTargets(store: CockpitStore, v: Out<typeof S.targetsSchema>): Promise<{ count: number }> {
  const patch = S.readTargets(v.targets), count = Object.keys(patch).length;
  if (count) await store.saveTargets(patch);
  return { count };
}
export async function savePrefs(store: CockpitStore, v: Out<typeof S.prefsSchema>): Promise<{ prefs: CockpitPrefs }> { return { prefs: await store.savePrefs(S.readPrefs(v)) }; }
/** La clé n'existe en clair que dans cette réponse : seule son empreinte est gardée. */
export async function createHealthKey(store: CockpitStore, url: string): Promise<{ key: string; url: string }> {
  // La clé survivrait au lien : le compte invité continuerait d'écrire ici après la coupure.
  if ((await store.owner()) !== store.viewer) throw refuse("Ce cockpit est celui d'un autre compte : c'est depuis lui que la clé se crée.");
  const key = newHealthKey();
  await store.saveHealthKey(hashKey(key));
  return { key, url };
}
export async function cutConnection(store: CockpitStore, v: { provider: Provider }): Promise<{ provider: Provider }> { await store.cutConnection(v.provider); return { provider: v.provider }; }

export async function openTo(store: CockpitStore, v: { profile_id: string }): Promise<{ profile_id: string }> {
  if (v.profile_id === store.viewer) throw refuse("C'est déjà ton compte : choisis ton second compte.");
  if ((await store.owner()) !== store.viewer) throw refuse("Ce compte regarde déjà le cockpit d'un autre : coupe d'abord ce lien.");
  await store.openTo(v.profile_id);
  return { profile_id: v.profile_id };
}
export async function accept(store: CockpitStore, v: { profile_id: string }): Promise<{ owner_id: string }> { return { owner_id: await store.accept(v.profile_id) }; }
export async function cut(store: CockpitStore, v: { profile_id: string }): Promise<{ profile_id: string }> { await store.cut(v.profile_id); return { profile_id: v.profile_id }; }
