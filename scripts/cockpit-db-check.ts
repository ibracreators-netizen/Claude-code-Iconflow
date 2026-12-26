/**
 * Vérification du Cockpit sur une vraie base LOCALE (migrations 0030 et 0031 passées, PostgREST devant) : lectures et écritures
 * de SupabaseCockpit, avec la session (règles de la base) et avec la clé service (l'isolement est alors dans le code), lien
 * santé, et mêmes chiffres par les tables que par les fonctions de la base. Elle écrit et efface : elle refuse toute adresse
 * qui n'est pas sur cette machine.
 *
 * Il faut : COCKPIT_DB_REST (ex. http://127.0.0.1:3671), COCKPIT_DB_JWT_SECRET, COCKPIT_DB_ADMINS (deux administrateurs à accès
 * complet, séparés par une virgule), COCKPIT_DB_LIMITED (un membre à droits limités).
 * Lancer : NODE_OPTIONS=--conditions=react-server pnpm dlx tsx scripts/cockpit-db-check.ts
 */
import { createHmac, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cockpitMessage } from "../src/lib/cockpit/errors";
import { hashKey, newHealthKey } from "../src/lib/cockpit/health";
import { handleHealth, newHealthLimits } from "../src/lib/cockpit/health-http";
import { healthAccess } from "../src/lib/cockpit/health-server";
import { financeFacts, gatherFacts, marketingFromTables, salesFromTables } from "../src/lib/cockpit/load-core";
import * as op from "../src/lib/cockpit/operations";
import { SupabaseCockpit, closeLinksOf, ownerFor, sessionOwner } from "../src/lib/cockpit/supabase-store";
import type { MeasureInput } from "../src/lib/cockpit/store";
import type { Session } from "../src/lib/data/store";
import type { Profile } from "../src/lib/data/types";
import { addDays, dayOf } from "../src/lib/finance/calc";
import { SupabaseFinance } from "../src/lib/finance/supabase-store";
import { SupabaseDb } from "../src/lib/marketing/db-supabase";

const REST = process.env.COCKPIT_DB_REST ?? "", SECRET = process.env.COCKPIT_DB_JWT_SECRET ?? "", [A, B] = (process.env.COCKPIT_DB_ADMINS ?? "").split(","), LIMITED = process.env.COCKPIT_DB_LIMITED ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(REST) || !SECRET || !A || !B || !LIMITED) { console.error("Base locale seulement : renseigne COCKPIT_DB_REST, COCKPIT_DB_JWT_SECRET, COCKPIT_DB_ADMINS et COCKPIT_DB_LIMITED."); process.exit(2); }

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) { pass++; console.log(`  ok  ${name}`); } else { fail++; console.log(`ÉCHEC ${name} ${typeof extra === "string" ? extra : JSON.stringify(extra)}`); } };
const refused = async (name: string, work: () => Promise<unknown>, words: RegExp) => { try { const r = await work(); ok(name, false, `accepté : ${JSON.stringify(r)}`); } catch (e) { ok(name, words.test(cockpitMessage(e)), cockpitMessage(e)); } };

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims: object) => { const h = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600, ...claims })}`; return `${h}.${createHmac("sha256", SECRET).update(h).digest("base64url")}`; };
/** Chaque requête de la clé service vers une table du cockpit, pour vérifier qu'elle porte toujours un propriétaire. */
const service: { url: string; body: string }[] = [];
const client = (claims: { role: string; sub?: string }): SupabaseClient => createClient(REST, jwt(claims), {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (input, init) => { const url = String(input).replace("/rest/v1", ""); if (claims.role === "service_role" && /\/cockpit_/.test(url)) service.push({ url: decodeURIComponent(url), body: `${init?.method ?? "GET"} ${String(init?.body ?? "")}` }); return fetch(url, init); } },
});
const admin = client({ role: "service_role" }), as = (id: string) => client({ role: "authenticated", sub: id });
const byUser = (id: string) => { const sb = as(id); return new SupabaseCockpit(sb, id, () => sessionOwner(sb), () => admin); }, byToken = (id: string) => new SupabaseCockpit(admin, id, () => ownerFor(admin, id), () => null);
const today = dayOf(new Date()), ctx = { today }, all = { since: "2015-01-01", today }, must = async <T,>(q: PromiseLike<{ data: T; error: { message: string } | null }>) => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };

async function main() {
  for (const t of ["cockpit_viewers", "cockpit_settings", "cockpit_measures", "cockpit_accounts", "cockpit_reads", "cockpit_connections"]) await must(admin.from(t).delete().in(t === "cockpit_viewers" ? "viewer_id" : "owner_id", [A, B]).select());
  service.length = 0;
  const a = byUser(A), b = byUser(B), tokenA = byToken(A), tokenB = byToken(B);

  console.log("Session : mes données");
  ok("mon cockpit est le mien", (await a.owner()) === A && (await tokenA.owner()) === A);
  await refused("membre à droits limités : aucun cockpit", () => byUser(LIMITED).personal(all), /réservé à un administrateur/);
  await op.saveCheckin(a, { day: today, sommeil: "7h30", energie: 4, activite: 40 }, ctx); await op.saveCheckin(a, { day: today, energie: null }, ctx);
  let p = await a.personal(all); ok("point du matin écrit, relu, effacé", p.measures.map((m) => `${m.key}=${m.value}:${m.source}`).sort().join() === "activite=40:toi,sommeil=7.5:toi", p.measures);
  const id = randomUUID(), loan = randomUUID(); await op.saveAccount(a, { id, name: "Livret A", kind: "epargne", amount: "5 200,50" }, ctx); await op.saveAccount(a, { id, name: "Livret A bis", kind: "epargne" }, ctx); await op.saveAccount(a, { id: loan, name: "Prêt", kind: "dette", amount: -9000, day: addDays(today, -30) }, ctx);
  p = await a.personal(all); ok("comptes et soldes", p.accounts.map((x) => `${x.name}/${x.position}`).join() === "Livret A bis/1,Prêt/2" && p.balances.map((x) => x.amount).join() === "9000,5200.5", [p.accounts, p.balances]);
  ok("soldes du jour, deux comptes d'un coup", (await op.saveBalances(a, { day: today, items: [{ account_id: id, amount: "6 000" }, { account_id: loan, amount: 8800 }] }, ctx)).count === 2);
  await op.closeAccount(a, { id: loan, closed_on: today }, ctx); await op.closeAccount(a, { id: loan, closed_on: null }, ctx);
  await a.saveTargets({ leads: 40, verse: 3000 }); await a.saveTargets({ leads: null }); await a.savePrefs({ monthly_spend: 2200 }); await a.savePrefs({ off: ["energie"] });
  ok("réglages : objectifs et préférences ne s'écrasent pas", JSON.stringify(await a.settings()) === JSON.stringify({ targets: { verse: 3000 }, prefs: { off: ["energie"], accounts_off: [], monthly_spend: 2200, claude_private: false } }), await a.settings());
  await refused("date refusée par la base : phrase claire", () => a.putMeasures([{ key: "pas", account: "", day: addDays(today, 9), value: 3, source: "toi" }]), /n'est pas acceptée/);

  console.log("Sources automatiques");
  let w = await tokenA.putMeasures([{ key: "sommeil", account: "", day: today, value: 5, source: "claude" }, { key: "vfc", account: "", day: today, value: 50, source: "claude" }]);
  ok("une saisie n'est jamais remplacée", w.saved === 1 && w.kept[0].key === "sommeil" && (await a.personal(all)).measures.find((m) => m.key === "sommeil")?.value === 7.5, w);
  w = await tokenA.putMeasures([{ key: "vfc", account: "", day: today, value: 52, source: "sante" }]); ok("une source automatique remplace l'autre", w.saved === 1 && (await a.personal(all)).measures.find((m) => m.key === "vfc")?.value === 52);
  await tokenA.putMeasures([{ key: "pas", account: "", day: today, value: 9000, source: "sante", max: true }]); await tokenA.putMeasures([{ key: "pas", account: "", day: today, value: 3000, source: "sante", max: true }]); ok("un envoi partiel ne fait pas baisser le total", (await a.personal(all)).measures.find((m) => m.key === "pas")?.value === 9000);
  // Course : quinze envois automatiques pendant que je saisis. Quel que soit l'ordre, ma valeur reste.
  const d1 = addDays(today, -1), auto = (value: number): MeasureInput[] => [{ key: "sommeil", account: "", day: d1, value, source: "sante" }];
  await Promise.all([...Array.from({ length: 15 }, (_, i) => tokenA.putMeasures(auto(4 + i / 10))), a.putMeasures([{ key: "sommeil", account: "", day: d1, value: 8, source: "toi" }]), ...Array.from({ length: 15 }, (_, i) => tokenA.putMeasures(auto(5 + i / 10)))]);
  await tokenA.putMeasures(auto(3)); const raced = (await a.personal(all)).measures.filter((m) => m.key === "sommeil" && m.day === d1); ok("envois simultanés : une ligne, la mienne", raced.length === 1 && raced[0].value === 8 && raced[0].source === "toi", raced);
  const history = Array.from({ length: 2300 }, (_, i): MeasureInput => ({ key: i % 2 ? "ig_vues" : "ig_visites", account: "@essai", day: addDays(today, -(i >> 1) - 1), value: i, source: "claude" }));
  const t0 = Date.now(); w = await tokenA.putMeasures(history); const again = await tokenA.putMeasures(history); ok(`2 300 lignes écrites, puis renvoyées sans doublon (${Date.now() - t0} ms)`, w.saved === 2300 && again.saved === 2300 && (await a.personal(all)).measures.filter((m) => m.account === "@essai").length === 2300);
  ok("noms de comptes déjà vus", (await a.measureAccounts("ig_vues")).join() === "@essai");
  ok("solde par nom ; le mien reste", JSON.stringify(await op.recordBalances(tokenA, [{ account: "livret a BIS", amount: 1 }], { canList: true }, ctx)) === JSON.stringify({ saved: 0, kept: ["Livret A bis"] }) && (await op.recordBalances(tokenA, [{ account: "livret a BIS", amount: 5000 }], { canList: true, day: addDays(today, -10) }, ctx)).saved === 1);
  ok("lecture du jour : ajoutée, puis remplacée", (await tokenA.saveRead({ day: today, body: "Un.", source: "claude" })) && (await tokenA.saveRead({ day: today, body: "Deux.", source: "claude" })) && (await a.personal(all)).read?.body === "Deux.");
  await a.saveRead({ day: today, body: "La mienne.", source: "toi" }); ok("… mais jamais la mienne", !(await tokenA.saveRead({ day: today, body: "Trois.", source: "claude" })) && (await a.personal(all)).read?.body === "La mienne.");

  console.log("Isolement entre deux administrateurs");
  const blank = (x: Awaited<ReturnType<SupabaseCockpit["personal"]>>) => !x.measures.length && !x.accounts.length && !x.balances.length && !x.read && !x.connections.length;
  ok("l'autre ne voit rien, par la session", blank(await b.personal(all)) && (await b.settings()).prefs.monthly_spend === null);
  ok("l'autre ne voit rien, par son jeton (clé service)", blank(await tokenB.personal(all)) && (await tokenB.settings()).prefs.monthly_spend === null && !(await tokenB.measureAccounts("ig_vues")).length);
  for (const [who, s] of [["session", b], ["jeton", tokenB]] as const) {
    await refused(`${who} : solde sur le compte de l'autre`, () => s.putBalances([{ account_id: id, day: today, amount: 1, source: "toi" }]), /n'existe plus/);
    await refused(`${who} : renommer le compte de l'autre`, () => s.saveAccount({ id, name: "Pirate", kind: "autre" }), /existe déjà/);
    await refused(`${who} : fermer le compte de l'autre`, () => s.closeAccount(id, today), /n'existe plus/); await refused(`${who} : effacer le compte de l'autre`, () => s.deleteAccount(id), /n'existe plus/);
    await s.removeMeasures([{ key: "sommeil", account: "", day: today }]); await s.putMeasures([{ key: "sommeil", account: "", day: today, value: 1, source: "claude" }]);
  }
  p = await a.personal(all); ok("rien n'a bougé chez moi", p.accounts[0].name === "Livret A bis" && p.measures.find((m) => m.key === "sommeil" && m.day === today)?.value === 7.5 && p.balances.find((x) => x.account_id === id && x.day === today)?.amount === 6000);

  console.log("Second compte");
  await op.openTo(a, { profile_id: B }); ok("proposé : rien ne change encore", (await byUser(B).owner()) === B && (await ownerFor(admin, B)) === B && (await byUser(B).sharing()).from?.id === A);
  await refused("un membre limité n'est pas invitable", () => op.openTo(a, { profile_id: LIMITED }), /administrateur à accès complet/);
  const b2 = byUser(B); await refused("accepter l'invitation d'un autre que celui affiché", () => op.accept(b2, { profile_id: LIMITED }), /plus là/); await op.accept(b2, { profile_id: A }); ok("accepté : même cockpit, par la session et par le jeton", (await b2.owner()) === A && (await byToken(B).owner()) === A && (await b2.accounts()).length === 2 && (await a.sharing()).opened[0]?.accepted === true && !(await a.sharing()).others.some((x) => x.id === B));
  await op.saveCheckin(b2, { day: addDays(today, -2), energie: 5 }, ctx); ok("ses saisies vont dans ce cockpit", (await a.personal(all)).measures.some((m) => m.key === "energie" && m.day === addDays(today, -2)));
  await refused("l'invité ne crée pas de clé santé ici", () => op.createHealthKey(b2, "x"), /celui d'un autre compte/);
  await must(admin.from("profiles").update({ disabled_at: new Date().toISOString() }).eq("id", A).select("id")); ok("propriétaire désactivé : son cockpit se referme, par la session et par le jeton", (await byUser(B).owner()) === B && (await byToken(B).owner()) === B); await must(admin.from("profiles").update({ disabled_at: null }).eq("id", A).select("id"));
  await closeLinksOf(admin, B); ok("invité qui perd l'accès : son accord tombe, un retour ne le rétablit pas", (await byUser(B).owner()) === B && !(await a.sharing()).opened.length); await op.openTo(a, { profile_id: B }); await op.accept(byUser(B), { profile_id: A }); await closeLinksOf(null, B);
  await op.cut(byUser(B), { profile_id: A }); ok("coupé : chacun chez soi", (await byUser(B).owner()) === B && (await byToken(B).owner()) === B); await refused("couper deux fois", () => op.cut(byUser(B), { profile_id: A }), /n'existe plus/);

  console.log("Lien santé");
  const key = newHealthKey(); await a.saveHealthKey(hashKey(key)); await b.saveHealthKey(hashKey(newHealthKey()));
  const raw = await as(A).from("cockpit_connections").select("secret"); ok("l'empreinte n'est pas lisible par la session", !!raw.error && (await a.personal(all)).connections[0].provider === "sante" && !JSON.stringify(await a.personal(all)).includes(hashKey(key)), raw.data);
  const logs: string[] = [], access = healthAccess(admin, false), limits = newHealthLimits(), post = async (k: string, body: unknown) => { const r = await handleHealth(new Request("http://x/api/cockpit/sante", { method: "POST", headers: { "x-cle": k }, body: JSON.stringify(body) }), { ...access, limits, now: () => new Date(), logError: (l) => logs.push(l) }); return { status: r.status, text: await r.text() }; };
  const d3 = addDays(today, -3), night = { data: { metrics: [{ name: "sleep_analysis", units: "hr", data: [{ date: `${d3} 00:00:00 +0100`, totalSleep: 6.8, sleepEnd: `${d3} 06:40:00 +0100` }] }, { name: "step_count", units: "count", data: [{ date: `${d3} 00:00:00 +0100`, qty: 8123 }] }] } };
  let r = await post(key, night); await post(key, night); p = await a.personal(all);
  ok("envoi écrit chez moi, une seule fois, connexion à jour", r.status === 200 && p.measures.filter((m) => m.day === d3 && m.source === "sante").map((m) => `${m.key}=${m.value}`).join() === "pas=8123,sommeil=6.8" && !!p.connections[0].last_sync_at && !p.connections[0].last_error, r);
  ok("… et rien chez l'autre", !(await b.personal(all)).measures.some((m) => m.day === d3));
  r = await post(newHealthKey(), night); ok("clé inconnue : 401", r.status === 401);
  await must(admin.from("profiles").update({ permissions: ["clients"] }).eq("id", A).select("id")); r = await post(key, night); await must(admin.from("profiles").update({ permissions: null }).eq("id", A).select("id")); ok("compte qui n'est plus administrateur : 401", r.status === 401);
  ok("liste des empreintes, pour laisser passer la vraie clé pendant un flot de fausses", (await access.hashes()).includes(hashKey(key)));
  await op.createHealthKey(a, "x"); ok("clé remplacée : l'ancienne ne marche plus", (await post(key, night)).status === 401); await a.cutConnection("sante"); ok("connexion coupée", !(await a.personal(all)).connections.length && (await b.personal(all)).connections.length === 1); ok("rien au journal", !logs.length, logs);

  console.log("Clé service : un propriétaire dans chaque requête");
  // Deux exceptions voulues : retrouver le propriétaire d'une clé santé, et lister les seules empreintes pendant un flot de fausses clés.
  const loose = service.filter(({ url, body }) => !/owner_id=|cockpit_viewers|provider=eq\.sante&secret=eq|select=secret&provider=eq\.sante&limit=/.test(url) && !/"owner_id":/.test(body) && !/\/cockpit_balances/.test(url)); ok(`${service.length} requêtes vers le cockpit, aucune sans propriétaire`, service.length > 40 && !loose.length, loose.slice(0, 3));
  const wide = service.filter(({ url, body }) => /\/cockpit_balances/.test(url) && !/account_id=(in|eq)\./.test(url) && !/"account_id":/.test(body)); ok("les soldes : toujours par compte vérifié", !wide.length, wide.slice(0, 2));

  console.log("Marketing et Finance : mêmes chiffres par les tables et par la session");
  const session = (over: Partial<Profile> = {}): Session => ({ user: { id: A, email: "" }, demo: false, profile: { id: A, role: "agency", permissions: null, client_id: null, display_name: null, email: null, avatar_url: null, title: null, disabled_at: null, invited_by: null, created_at: "", ...over } as Profile });
  const sbA = as(A), db = new SupabaseDb(admin, A), rpc = async (fn: string) => ((await must(sbA.rpc(fn))) as Record<string, unknown>[]), sort = <T extends object>(l: T[], k: keyof T) => [...l].sort((x, y) => String(x[k]).localeCompare(String(y[k])));
  const m = await marketingFromTables(db), fp = await rpc("marketing_funnel_prospects"), fa = await rpc("marketing_funnel_appointments"), pickAs = (row: Record<string, unknown>, like: object) => Object.fromEntries(Object.keys(like).map((k) => [k, row[k]]));
  ok(`prospects (${fp.length}) et rendez-vous (${fa.length}) identiques`, fp.length > 0 && fa.length > 0 && JSON.stringify(sort(m.prospects, "id")) === JSON.stringify(sort(fp.map((x) => pickAs(x, m.prospects[0])), "id")) && JSON.stringify(sort(m.appointments, "id")) === JSON.stringify(sort(fa.map((x) => pickAs(x, m.appointments[0])), "id")), [m.prospects[0], fp[0]]);
  ok("aucune coordonnée lue", !/email|phone|"name"/.test(JSON.stringify([m.prospects, m.appointments])));
  const mine = new SupabaseFinance(sbA, session()), sales = await mine.sales(), tables = await salesFromTables(db), light = (l: typeof sales) => sort(l, "prospect_id").map((s) => [s.prospect_id, s.amount_ht, Date.parse(s.signed_at), s.closer_id, s.client_id]);
  ok(`ventes (${sales.length}) : mêmes montants, mêmes dates de signature`, sales.length > 0 && JSON.stringify(light(sales)) === JSON.stringify(light(tables)), [light(sales), light(tables)]);
  const f1 = await financeFacts(mine, today), f2 = await financeFacts(new SupabaseFinance(admin, session()), today, () => salesFromTables(db)), money = (f: typeof f1) => JSON.stringify([f.ledger.views.map((v) => [v.invoice.id, v.ttc, v.due, v.paid]).sort(), f.ledger.receipts.length, f.expenses.length, f.prefs]);
  ok(`factures (${f1.ledger.views.length}), paiements, dépenses, réglages identiques`, f1.ledger.views.length > 0 && money(f1) === money(f2));
  const facts = await gatherFacts({ store: a, marketing: () => marketingFromTables(db), finance: (t) => financeFacts(mine, t) }); ok("tout ensemble", facts.marketing.ok && facts.finance.ok && facts.personal.ok && facts.settings.prefs.monthly_spend === 2200);

  await must(admin.from("cockpit_accounts").delete().in("owner_id", [A, B]).select()); await must(admin.from("cockpit_measures").delete().in("owner_id", [A, B]));
  console.log(`${pass} vérifications passées, ${fail} en échec`);
  if (fail) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
