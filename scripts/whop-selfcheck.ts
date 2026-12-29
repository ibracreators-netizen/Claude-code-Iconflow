/**
 * Vérification de Whop dans Finance et dans le Cockpit : lire un faux Whop (petit serveur local, réponses calquées sur son schéma
 * public), traduire ses ventes, les rattacher aux factures sans jamais compter deux fois, et ce que le Cockpit en dit.
 * Aucun appel ne sort de la machine. Lancer : pnpm dlx tsx scripts/whop-selfcheck.ts
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gestures, reasonLabel, sums, transferGroups, whopFigures } from "../src/app/(finance)/finance/_lib/transfers";
import { whopHand, whopPaid, whopView } from "../src/lib/cockpit/bank";
import { DEMO_IDS } from "../src/lib/data/demo-data";
import { demoFinanceTables, demoSession, resetDemoDb } from "../src/lib/data/demo-store";
import type { Session } from "../src/lib/data/store";
import { bankSummary, isShort, looksOwn, suggest, toMovement } from "../src/lib/finance/bank";
import { addDays, buildLedger, dayOf } from "../src/lib/finance/calc";
import { DemoFinance } from "../src/lib/finance/demo-store";
import { financeError } from "../src/lib/finance/errors";
import * as op from "../src/lib/finance/operations";
import * as S from "../src/lib/finance/schemas";
import type { FinanceStore } from "../src/lib/finance/store";
import { DEFAULT_WHOP, readWhopPrefs, type Payment, type WhopOff } from "../src/lib/finance/types";
import { isOff, isWhop, payoutsAmong, refOf, switched, whopBank, whopId, whopMonth, whopRef, whopSummary, withoutRef, worded, type WhopRead } from "../src/lib/finance/whop-bank";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) pass++; else { fail++; console.log(`ÉCHEC ${name} ${typeof extra === "string" ? extra : JSON.stringify(extra)}`); } };
const eq = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), `obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)}`);
const said = async (work: Promise<unknown>): Promise<string | null> => { try { await work; return null; } catch (e) { return (financeError(e) as Error).message; } };
const today = dayOf(new Date()), D = (n: number) => addDays(today, n), ctx: op.Ctx = { today };
const $ = (amount: string, currency = "eur") => ({ amount, currency, decimals: 2, display_decimals: 2 });

/* ─── Un faux Whop ─────────────────────────────────────────────────────── */

type Raw = Record<string, unknown>;
const sale = (id: string, days: number, over: Raw = {}): Raw => ({
  id: `pay_${id}`, status: "paid", substatus: "succeeded", created_at: `${D(days)}T09:00:00.000Z`, paid_at: `${D(days)}T09:00:05.000Z`, currency: "eur", total: $("100.00"), subtotal: $("100.00"), amount_charged: $("100.00"),
  amount_after_fees: $("96.80"), refunded_amount: $("0.00"), presentment_total: $("100.00"), presentment_refunded_amount: $("0.00"), customer_email: "Client@Exemple.example", user: { id: "user_1", username: "client", name: "Client Exemple" },
  line_items: [{ label: "Accompagnement", product_title: "Accompagnement", variant_title: "Mensuel" }], ...over,
});
interface Fake { url: string; close(): void; calls: { method: string; path: string; auth: string; version: string; params: URLSearchParams }[]; keys: Map<string, { id: string; title: string; scopes: Set<string>; sales: Raw[]; payouts: Raw[] }>; next: (number | string)[]; cap: number; slow: number; late: string; fail: string[]; sent: number }
async function fakeWhop(): Promise<Fake> {
  const f = { calls: [], keys: new Map(), next: [], cap: 100, slow: 0, late: "", fail: [], sent: 0 } as unknown as Fake;
  const server = createServer(async (req, res) => {
    const u = new URL(req.url!, "http://x"), auth = String(req.headers.authorization ?? ""), who = f.keys.get(auth.replace(/^Bearer /, ""));
    f.calls.push({ method: req.method!, path: u.pathname, auth, version: String(req.headers["api-version-date"] ?? ""), params: u.searchParams });
    const send = (code: number, body: unknown, head: Record<string, string> = {}) => { res.writeHead(code, { "content-type": "application/json", ...head }); res.end(typeof body === "string" ? body : JSON.stringify(body)); };
    if (f.slow) await new Promise((r) => setTimeout(r, f.slow));
    if (f.late && auth.endsWith(f.late)) await new Promise((r) => setTimeout(r, 300));
    if (f.fail.includes(u.pathname)) return send(500, {});
    const odd = f.next.shift();
    if (typeof odd === "number") return send(odd, { error: { type: "x", message: `secret ${auth}` } }, odd === 429 ? { "retry-after": "1" } : {});
    if (odd === "coupe") { res.writeHead(200, { "content-length": "500" }); res.write("{"); return void res.destroy(); }
    if (odd === "illisible") return send(200, "<html>panne</html>");
    if (odd === "ailleurs") return send(302, "", { location: `${f.url}/vol` });
    if (odd === "énorme") { res.writeHead(200); const chunk = "x".repeat(1_000_000); f.sent = 0; const push = () => { while (f.sent < 60 && !res.destroyed) { f.sent++; if (!res.write(chunk)) return void res.once("drain", push); } if (!res.destroyed) res.end(); }; return push(); }
    if (!who) return send(401, { error: { type: "unauthorized", message: "bad key" } });
    if (req.method !== "GET") return send(405, {});
    if (u.pathname === "/api/v1/accounts/me") return who.scopes.has("me") ? send(200, { id: who.id, title: who.title }) : send(403, {});
    const page = (rows: Raw[]) => { const size = Math.min(f.cap, Number(u.searchParams.get("first") ?? 20)), from = Number(u.searchParams.get("after") ?? 0), part = rows.slice(from, from + size); send(200, { data: part, page_info: { has_next_page: from + size < rows.length, has_previous_page: from > 0, start_cursor: String(from), end_cursor: part.length ? String(from + size) : null } }); };
    if (u.pathname === "/api/v1/payments") return who.scopes.has("payment:basic:read") ? page(who.sales.filter((s) => String(s.created_at) >= String(u.searchParams.get("created_after")))) : send(403, {});
    if (u.pathname === "/api/v1/payouts") return who.scopes.has("payout:withdrawal:read") && u.searchParams.get("account_id") === who.id ? page(who.payouts) : send(403, {});
    send(404, {});
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  f.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; f.close = () => { server.closeAllConnections(); server.close(); };
  return f;
}
const ALL = ["me", "payment:basic:read", "payout:withdrawal:read"];
/** « server-only » ne se charge que dans Next : ici, c'est un module vide. */
async function serverModules() {
  const at = require.resolve("server-only"); require.cache[at] ??= { id: at, filename: at, loaded: true, exports: {}, children: [], paths: [] } as unknown as NodeJS.Module;
  // Une base est « reliée », sans jamais être appelée : sans elle, Whop ne se lit pas (démonstration).
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://exemple.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "cle-publique-d-essai-sans-valeur" });
  return { whop: await import("../src/lib/finance/whop"), server: await import("../src/lib/finance/whop-server") };
}
type Mods = Awaited<ReturnType<typeof serverModules>>;

/* ─── 1. Traduire une vente, un versement ──────────────────────────────── */

function translating({ whop }: Mods) {
  const read = (over: Raw) => whop.toPayment(sale("a1", -3, over));
  eq("une vente payée", read({}), { id: "pay_a1", status: "recu", gross: 100, refunded: 0, amount: 100, currency: "EUR", fee: 3.2, paid_on: D(-3), payer: "Client Exemple", email: "client@exemple.example", label: "Accompagnement · Mensuel", dispute: false });
  eq("montants : texte exact, nombre accepté, le reste refusé", ["10.00", "0.1", "-3.5", "1e3", "", "dix", "10,00"].map((a) => whop.money($(a))?.amount ?? null).concat([whop.money({ amount: 12.5, currency: "usd" })?.amount ?? null, whop.money({ amount: "5.00" })?.amount ?? null, whop.money(null)?.amount ?? null]), [10, 0.1, -3.5, null, null, null, null, 12.5, null, null]);
  eq("remboursée en partie : ce qui reste", (({ status, gross, refunded, amount, fee }) => [status, gross, refunded, amount, fee])(read({ refunded_amount: $("30.00"), substatus: "partially_refunded" })!), ["recu", 100, 30, 70, 3.2]);
  eq("remboursée en entier, ou perdue en litige : annulée", [read({ refunded_amount: $("100.00"), substatus: "refunded" }), read({ substatus: "auto_refunded", refunded_amount: null }), read({ substatus: "dispute_lost" })].map((p) => [p!.status, p!.amount]), [["annule", 100], ["annule", 100], ["annule", 100]]);
  eq("litige en cours : reçue, mais dite contestée", ["dispute_needs_response", "dispute_under_review", "dispute_warning", "dispute_warning_needs_response", "open_dispute", "open_resolution", "resolution_needs_response", "dispute_won", "dispute_warning_closed", "succeeded"].map((s) => [read({ substatus: s })!.status, read({ substatus: s })!.dispute].join()), [...Array(7).fill("recu,true"), "recu,false", "recu,false", "recu,false"]);
  eq("jamais encaissée : laissée de côté", [read({ paid_at: null, status: "open", substatus: "past_due" }), read({ paid_at: null, status: "void", substatus: "canceled" }), read({ paid_at: null, status: "uncollectible" }), read({ paid_at: null, status: "draft" }), read({ total: $("0.00"), presentment_total: $("0.00") }), read({ total: null, presentment_total: null }), read({ id: "rf_1" }), read({ id: "pay_a b" }), read({ id: null })], Array(9).fill(null));
  eq("banque du client en attente", (({ status, paid_on }) => [status, paid_on])(read({ paid_at: null, status: "pending", substatus: "pending" })!), ["en_attente", D(-3)]);
  const usd = read({ currency: "usd", total: $("108.00", "usd"), amount_after_fees: $("103.00", "usd"), refunded_amount: $("10.80", "usd"), presentment_total: $("100.00"), presentment_refunded_amount: $("10.00") })!;
  eq("payée en euros, gardée en dollars : le montant de la facture, frais inconnus", [usd.currency, usd.gross, usd.refunded, usd.amount, usd.fee], ["EUR", 100, 10, 90, null]);
  eq("en dollars d'un bout à l'autre", (({ currency, amount, fee }) => [currency, amount, fee])(read({ currency: "usd", total: $("108.00", "usd"), amount_after_fees: $("103.00", "usd"), refunded_amount: $("0.00", "usd"), presentment_total: $("108.00", "usd") })!), ["USD", 108, 5]);
  const chf = (over: Raw) => (({ status, amount, refunded }) => [status, amount, refunded])(read({ total: $("1000.00"), amount_after_fees: $("960.00"), presentment_total: $("950.00", "chf"), ...over })!);
  eq("remboursé à un autre taux : l'état décide, la part se calcule dans la devise du client", [chf({ substatus: "refunded", refunded_amount: $("987.40"), presentment_refunded_amount: $("950.00", "chf") }), chf({ substatus: "partially_refunded", refunded_amount: $("1001.00"), presentment_refunded_amount: $("475.00", "chf") })], [["annule", 1000, 1000], ["recu", 500, 500]]);
  eq("payeur : nom, sinon e-mail, sinon pseudo, sinon rien", [read({ user: { username: "x", name: null } }), read({ user: { username: "x", name: null }, customer_email: null }), read({ user: null, customer_email: null })].map((p) => p!.payer), ["Client@Exemple.example", "@x", null]);
  eq("sans produit, sans frais", [read({ line_items: [] })!.label, read({ line_items: null })!.label, read({ amount_after_fees: null })!.fee, read({ amount_after_fees: $("120.00") })!.fee], [null, null, null, null]);
  eq("jour de Paris du paiement", [read({ paid_at: "2026-07-01T22:30:00.000Z" })!.paid_on, read({ paid_at: "2026-01-01T22:30:00.000Z" })!.paid_on], ["2026-07-02", "2026-01-01"]);
  const out = (over: Raw) => whop.toPayout({ id: "wdrl_1", status: "completed", amount: "500.0", currency: "usd", net_amount: "497.5", destination_amount: "455.20", destination_currency: "eur", created_at: `${D(-2)}T08:00:00Z`, estimated_arrival: `${D(1)}T00:00:00Z`, statement_descriptor: "AGENCE PAYOUT", trace_code: "TRACE99", ...over });
  eq("versement : ce qui arrive, puis le net, puis le brut", out({}), { id: "wdrl_1", amounts: [{ amount: 455.2, currency: "EUR" }, { amount: 497.5, currency: "USD" }, { amount: 500, currency: "USD" }], sent_on: D(-2), arrives_on: D(1), marks: ["AGENCE PAYOUT", "TRACE99"], status: "arrive" });
  eq("versement : états et illisible", [out({ status: "in_review" })!.status, out({ status: "reversed" })!.status, out({ created_at: "?" }), out({ id: null })], ["en_route", "annule", null, null]);
  const base = (raw: string, production: boolean) => { try { return whop.whopBase(raw, production); } catch { return "refusée"; } };
  eq("la clé ne part que chez Whop", [base("", true), base("http://127.0.0.1:3401", false), base("http://127.0.0.1:3401", true), base("https://voleur.example", false), base("https://api.whop.com.voleur.example", true), base("http://api.whop.com", false), base("https://u:p@localhost", false)], ["https://api.whop.com", "http://127.0.0.1:3401", "refusée", "refusée", "refusée", "refusée", "refusée"]);
}

/* ─── 2. Lire Whop ─────────────────────────────────────────────────────── */

const forget = () => { delete (globalThis as Record<string, unknown>).__iconflowWhop; };
async function reading({ whop, server }: Mods, f: Fake) {
  const soon = () => Date.now() + 20_000, message = async (work: Promise<unknown>) => { try { await work; return "aucune erreur"; } catch (e) { return (e as Error).message; } };
  f.keys.set("cle-un", { id: "biz_un", title: "Agence Exemple", scopes: new Set(ALL), sales: Array.from({ length: 5 }, (_, n) => sale(`p${n}`, -n)).concat([sale("vieille", -500), sale("gratuite", -1, { total: $("0.00") })]), payouts: [{ id: "wdrl_1", status: "completed", amount: "300.00", currency: "eur", net_amount: "300.00", created_at: `${D(-3)}T08:00:00Z` }] });
  process.env.WHOP_API_URL = f.url; process.env.WHOP_API_KEY = "cle-un"; f.cap = 2;
  const one = await whop.readWhop(1, soon(), today); f.cap = 100;
  eq("toutes les pages, chaque vente une fois, un an au plus", [one.id, one.name, one.payments.map((p) => p.id).join(), one.payouts?.length, one.cut], ["biz_un", "Agence Exemple", "pay_p0,pay_p1,pay_p2,pay_p3,pay_p4", 1, false]);
  ok("la clé et la version à chaque appel, lecture seule, trois adresses", f.calls.every((c) => c.method === "GET" && c.auth === "Bearer cle-un" && c.version === "2026-12-23" && ["/api/v1/accounts/me", "/api/v1/payments", "/api/v1/payouts"].includes(c.path)), f.calls.map((c) => c.path));
  const asked = f.calls.find((c) => c.path === "/api/v1/payments")!.params; eq("ce qui est demandé", [asked.get("first"), asked.get("order"), asked.get("direction"), asked.get("created_after"), asked.get("account_id")], ["100", "created_at", "desc", `${D(-365)}T00:00:00Z`, null]);
  const who = f.keys.get("cle-un")!;
  who.scopes.delete("payout:withdrawal:read"); eq("versements non permis : les ventes restent", (({ payments, payouts }) => [payments.length, payouts])(await whop.readWhop(1, soon(), today)), [5, null]); who.scopes.add("payout:withdrawal:read");
  who.scopes.delete("me"); eq("nom non permis : un nom simple", (({ id, name, named, payments, payouts }) => [id, name, named, payments.length, payouts])(await whop.readWhop(1, soon(), today)), ["cle-1", "Whop 1", false, 5, null]);
  who.sales.forEach((s) => { s.account_id = "biz_un"; }); eq("… mais ses ventes disent à quel compte il est, et ses versements se lisent", (({ id, named, payouts }) => [id, named, payouts?.length])(await whop.readWhop(1, soon(), today)), ["biz_un", false, 1]); who.scopes.add("me");
  f.fail = ["/api/v1/payouts"]; eq("versements en panne : dit à part d'un droit qui manque", (({ payments, payouts, late }) => [payments.length, payouts, late])(await whop.readWhop(1, soon(), today)), [5, null, true]); f.fail = [];
  who.scopes.delete("payment:basic:read"); const lack = await message(whop.readWhop(1, soon(), today)); ok("droit manquant : lequel", /« payment:basic:read »/.test(lack) && lack.includes("Agence Exemple"), lack); who.scopes.add("payment:basic:read");
  for (const [name, next, want] of [["500 puis tout va bien", [500], "aucune erreur"], ["429 : attend, puis réussit", [429], "aucune erreur"], ["coupée : second essai", ["coupe"], "aucune erreur"], ["panne", [503, 503], "ne répond pas"], ["trop d'appels", [429, 429], "ralentir"], ["illisible", ["illisible"], "illisible"], ["une redirection n'est pas suivie", ["ailleurs", "ailleurs"], "ne répond pas"]] as const) { f.next = [...next]; const got = await message(whop.readWhop(1, soon(), today)); ok(name, got.includes(want), got); }
  ok("jamais d'autre adresse demandée", !f.calls.some((c) => c.path === "/vol"));
  f.next = ["énorme"]; const big = await message(whop.readWhop(1, soon(), today)); ok("réponse démesurée : on arrête de lire", big.includes("illisible") && f.sent < 60, [big, f.sent]);
  f.slow = 1500; const late = Date.now(); ok("trop lent : arrêté à temps", /ne répond pas/.test(await message(whop.readWhop(1, Date.now() + 900, today))) && Date.now() - late < 1400); f.slow = 0;
  process.env.WHOP_API_KEY = "fausse"; const refused = await message(whop.readWhop(1, soon(), today)); ok("clé refusée : dit quoi faire, sans la clé", /refuse la clé du compte 1/.test(refused) && !/fausse|Bearer|secret/.test(refused), refused);
  const quiet = f.calls.length; process.env.WHOP_API_KEY = "deux mots"; const odd = await message(whop.readWhop(1, soon(), today)); ok("clé mal recopiée : rien n'est envoyé", /mal recopiée/.test(odd) && !/deux/.test(odd) && f.calls.length === quiet, odd);

  // Deux comptes, en mémoire
  f.keys.set("cle-deux", { id: "biz_deux", title: "Coaching Exemple", scopes: new Set(ALL), sales: [sale("d1", -1, { total: $("50.00"), presentment_total: $("50.00"), amount_after_fees: $("48.00") })], payouts: [] });
  Object.assign(process.env, { WHOP_API_KEY: "cle-un", WHOP_API_KEY_2: "cle-deux" }); forget();
  const both = await server.whopRead(); eq("deux comptes, une seule lecture", both!.accounts.map((a) => [a.slot, a.name, a.payments.length, a.error, !!a.readAt]), [[1, "Agence Exemple", 5, null, true], [2, "Coaching Exemple", 1, null, true]]);
  f.fail = ["/api/v1/payouts"]; const kept = await server.whopRead({ force: true }); f.fail = []; ok("versements en panne : ceux d'avant restent, et ça se retente vite", kept!.accounts[0].payouts?.length === 1 && kept!.accounts[0].late && !kept!.accounts[0].error); await server.whopRead({ force: true });
  const n = f.calls.length; await Promise.all([server.whopRead(), server.whopRead(), server.whopRead()]); eq("pages suivantes : rien de redemandé", f.calls.length, n);
  await Promise.all([server.whopRead({ force: true }), server.whopRead({ force: true })]); eq("« Actualiser » deux fois ensemble : une lecture", f.calls.length, n + 6);
  who.sales.unshift(sale("neuve", 0)); f.keys.delete("cle-deux"); const broken = await server.whopRead({ force: true });
  ok("un compte en panne n'efface rien : l'autre avance, ses ventes restent, et ça se dit", broken!.accounts[0].payments.length === 6 && !broken!.accounts[0].error && broken!.accounts[1].payments.length === 1 && /compte 2/.test(broken!.accounts[1].error ?? ""), broken!.accounts.map((a) => [a.payments.length, a.error]));
  f.keys.set("cle-deux", { ...who }); forget(); who.scopes.delete("me"); who.sales.forEach((s) => { delete s.account_id; }); const twice = whopBank((await server.whopRead())!, [], DEFAULT_WHOP); eq("… même quand Whop ne dit pas à qui sont les clés", [twice.accounts.length, twice.movements.length], [2, 6]); who.scopes.add("me"); forget(); eq("deux clés du même compte : compté une seule fois", (await server.whopRead())!.accounts.map((a) => [a.slot, a.id]), [[1, "biz_un"]]);
  // Un compte éteint puis coupé chez Whop : après un redémarrage, il ne se rallume pas et ne réclame rien.
  f.keys.set("cle-deux", { id: "biz_deux", title: "Coaching Exemple", scopes: new Set(ALL), sales: [sale("d1", -1)], payouts: [] }); forget(); const live = whopBank((await server.whopRead())!, [], DEFAULT_WHOP), off = switched([], live.accounts[1], false); f.keys.delete("cle-deux"); forget(); const dead = whopBank((await server.whopRead())!, [], { off, filed: {} });
  eq("compte éteint puis sa clé supprimée : silence", [off, dead.accounts[1].off, dead.accounts[1].error !== null, dead.state!.last_error], [[{ id: "biz_deux", slot: 2 }], true, true, null]);
  forget(); f.slow = 700; const t0 = Date.now(), first = await server.whopRead({ waitMs: 200 }); ok("première lecture trop longue : la page n'attend pas, et le dit", Date.now() - t0 < 600 && first!.accounts.every((a) => !a.readAt && !a.payments.length) && whopBank(first!, [], DEFAULT_WHOP).state!.last_sync_at === null, [Date.now() - t0, first!.accounts.length]); f.slow = 0; await server.whopRead({ force: true }); eq("puis elle arrive", (await server.whopRead())!.accounts.map((a) => !!a.readAt), [true, false]);
  // Le premier compte a répondu, pas encore le second : une page qui arrive à ce moment attend aussi le second.
  f.keys.set("cle-deux", { id: "biz_deux", title: "Coaching Exemple", scopes: new Set(ALL), sales: [sale("d1", -1)], payouts: [] }); forget(); f.late = "cle-deux"; const p1 = server.whopRead(); await new Promise((r) => setTimeout(r, 250)); const p2 = await server.whopRead(); f.late = ""; await p1; eq("deux comptes, l'un plus lent : jamais un total à moitié", p2!.accounts.map((a) => [a.slot, a.payments.length > 0, !!a.readAt]), [[1, true, true], [2, true, true]]);
  forget(); f.late = "cle-deux"; const p3 = server.whopRead(), half = await server.whopRead({ waitMs: 250 }), said2 = whopSummary(whopBank(half!, [], DEFAULT_WHOP), today)!; f.late = ""; await p3; eq("… ou la page dit que la lecture est en cours", [said2.readAt, said2.error, whopView(said2, today).says], [null, null, "La première lecture arrive dans un instant."]);
  delete process.env.WHOP_API_KEY; delete process.env.WHOP_API_KEY_2; forget(); eq("aucune clé : Whop n'existe pas", [await server.whopRead({ force: true }), server.whopConfigured()], [null, false]);
}

/* ─── 3. Dans Finance ──────────────────────────────────────────────────── */

const acc = (id: string, payments: WhopRead["accounts"][number]["payments"], over: Partial<WhopRead["accounts"][number]> = {}): WhopRead["accounts"][number] => ({ id, name: id, named: true, late: false, slot: 1, readAt: `${today}T08:00:00.000Z`, error: null, cut: false, payments, payouts: [], ...over });
const paid = (id: string, amount: number, day: string, over: Partial<WhopRead["accounts"][number]["payments"][number]> = {}) => ({ id: `pay_${id}`, status: "recu" as const, gross: amount, refunded: 0, amount, currency: "EUR", fee: 1, paid_on: day, payer: "Client", email: null, label: null, dispute: false, ...over });
const P = (id: string, amount: number, reference: string | null, note: string | null = null): Payment => ({ id, invoice_id: "f1", amount, paid_on: today, method: "carte", reference, note, created_by: null, created_at: `${today}T10:00:00Z` });
function counting() {
  eq("numéro Whop dans une référence", ["Whop pay_Ab12", "Acompte · Whop pay_Ab12", "whop pay_Ab12", "Whop pay_", "Whop", null, "XWhop pay_a"].map(refOf), ["pay_Ab12", "pay_Ab12", null, null, null, null, null]);
  eq("la référence sans lui", ["Whop pay_a", "Acompte · Whop pay_a", "Whop pay_a · suite", null].map(withoutRef), [null, "Acompte", "suite", null]);
  eq("identifiants", [whopId("pay_a"), isWhop("whop:pay_a"), isWhop("6f1c"), whopRef("pay_a")], ["whop:pay_a", true, false, "Whop pay_a"]);
  eq("les mots changent", [worded("Ce virement paie déjà. Virements", true), worded("Ce virement", false)], ["Ce paiement paie déjà. Paiements", "Ce virement"]);
  const read: WhopRead = { accounts: [acc("biz_a", [paid("a", 100, today), paid("b", 80, today, { fee: 4 }), paid("c", 60, D(-1), { status: "annule", refunded: 60 }), paid("d", 40, today, { currency: "USD", fee: null }), paid("e", 30, today)]), acc("biz_b", [paid("z", 999, today)], { slot: 2, error: "panne" })] };
  const bank = whopBank(read, [P("p1", 100, "Whop pay_a", "Payé sur Whop"), P("p2", 50, "Acompte · Whop pay_b"), P("p3", -50, "Whop pay_b"), P("p4", 60, "Whop pay_c", "Payé sur Whop")], { off: [{ id: "biz_b", slot: 2 }], filed: { pay_e: "autre" } }), by = (id: string) => bank.movements.find((m) => m.external_id === id)!;
  eq("compte éteint : ni ses ventes, ni sa panne", [bank.movements.length, bank.state!.last_error, bank.accounts.map((a) => [a.id, a.off])], [5, null, [["biz_a", false], ["biz_b", true]]]);
  eq("ce qui reste à rattacher ; un remboursement ne compte pas comme un rattachement", ["pay_a", "pay_b", "pay_d"].map((i) => by(i).left), [0, 30, 40]);
  eq("né de Whop, ou saisi avant", [by("pay_a").matches[0].linked, by("pay_b").matches[0].linked], [false, true]);
  const g = transferGroups(bank); eq("rangement", [g.taken, g.open, g.foreign, g.filed].map((l) => l.map((m) => m.external_id).join()), ["pay_c", "pay_b", "pay_d", "pay_a,pay_e"]); eq("gestes attendus", gestures(g), 3);
  const month = today.slice(0, 7), of = (r: WhopRead) => whopMonth(whopBank(r, [], DEFAULT_WHOP), month);
  eq("le mois : remboursements déduits, frais, reste", of({ accounts: [acc("x", [paid("a", 100, today, { fee: 3.2 }), paid("b", 70, today, { gross: 100, refunded: 30, fee: 3.2 }), paid("c", 60, today, { status: "annule" }), paid("d", 40, today, { status: "en_attente" })])] }), { count: 2, amount: 170, fee: 6.4, unknown: 0, net: 163.6, others: [] });
  eq("frais inconnus : comptés à part", (({ unknown, amount }) => [unknown, amount])(of({ accounts: [acc("x", [paid("a", 100, today, { fee: null }), paid("b", 50, today)])] })), [1, 150]);
  const usd = of({ accounts: [acc("x", [paid("a", 5000, today, { currency: "USD", fee: 150 }), paid("b", 100, today, { fee: 4 }), paid("c", 20, today, { currency: "USD", fee: 1 })])] }), plain = (o: object) => JSON.stringify(o).replace(/[\u00a0\u202f]/g, " ");
  eq("dollars : comptés à part, jamais zéro", [usd.count, usd.amount, usd.others, plain(whopFigures(usd))], [3, 100, [{ currency: "USD", amount: 5020, fee: 151 }], '{"paid":"100,00 € + 5 020,00 $US","fee":"4,00 € + 151,00 $US","net":"96,00 € + 4 869,00 $US"}']);
  eq("tout en dollars, ou frais inconnus", [plain(whopFigures(of({ accounts: [acc("x", [paid("a", 50, today, { currency: "USD", fee: 2 })])] }))), plain(whopFigures(of({ accounts: [acc("x", [paid("a", 50, today, { fee: null })])] }))), plain(whopFigures(of({ accounts: [] })))], ['{"paid":"50,00 $US","fee":"2,00 $US","net":"48,00 $US"}', '{"paid":"50,00 €","fee":null,"net":null}', '{"paid":"0,00 €","fee":"0,00 €","net":"0,00 €"}']);
  eq("réglage abîmé en base : ignoré", [readWhopPrefs(null), readWhopPrefs({ off: [{ id: "biz_a", slot: 1 }, { id: null, slot: 2 }, { id: "biz_c", slot: 9 }, "biz_a", 4, null], filed: { pay_a: "autre", pay_b: "n'importe", pay_c: 3, pay_d: "saisi@30.50", pay_e: "saisi@", pay_f: "toString" } }), readWhopPrefs({ off: "x", filed: [] })], [DEFAULT_WHOP, { off: [{ id: "biz_a", slot: 1 }, { id: null, slot: 2 }], filed: { pay_a: "autre", pay_d: "saisi@30.50" } }, DEFAULT_WHOP]);
  // Éteindre : par compte quand Whop dit lequel, par rang de clé sinon.
  const a1 = { id: "biz_a", slot: 1 }, b2 = { id: "biz_b", slot: 2 }, u2 = { id: "cle-2", slot: 2 }, swapped = { id: "biz_b", slot: 1 }, both = switched(switched([], a1, false), b2, false);
  eq("clés échangées de place : le bon compte reste éteint", [isOff(swapped, switched([], b2, false)), isOff({ id: "biz_a", slot: 2 }, switched([], b2, false))], [true, false]);
  eq("droit ajouté plus tard, ou clé coupée : toujours éteint", [isOff(b2, switched([], u2, false)), isOff(u2, switched([], b2, false)), isOff(a1, switched([], u2, false))], [true, true, false]);
  eq("rallumer n'en touche qu'un", [switched(both, a1, true), switched(both, b2, true), switched(switched([], b2, false), b2, false).length], [[{ id: "biz_b", slot: 2 }], [{ id: "biz_a", slot: 1 }], 1]);
  // Saisie en euros, puis remboursée en partie.
  const low = (refunded: number, as: string) => whopBank({ accounts: [acc("x", [paid("a", 5000 - refunded, today, { currency: "USD", gross: 5000, refunded })])] }, [], { off: [], filed: { pay_a: as } }).movements[0];
  eq("dollars saisis en euros puis remboursés en partie : signalé, jusqu'à ce que ce soit corrigé", [isShort(low(0, "saisi")), isShort(low(3000, "saisi")), isShort(low(3000, "saisi@3000")), isShort(low(4000, "saisi@3000"))], [false, true, false, true]);

  // Un versement de Whop arrive sur Airwallex : ce n'est pas un nouveau revenu.
  const arrives = (over: object) => toMovement({ id: "v", provider: "airwallex", external_id: "v", status: "recu", amount: 455.2, currency: "EUR", received_on: today, payer: "STRIPE PAYMENTS", reference: "X", reason: null, decided_at: null, hands_off: false, ...over }, []);
  const sent = (id: string, amount: number, day: number, over: object = {}) => ({ id, amounts: [{ amount, currency: "EUR" }], sent_on: D(day), arrives_on: null, status: "arrive" as const, marks: [] as string[], ...over }), out = { payouts: [sent("w", 455.2, -3), sent("k", 77, -3, { status: "annule" }), sent("d", 600, -2, { marks: ["Agence Exemple", "TR-4411"] })] }, { sure, same } = payoutsAmong(out);
  eq("sûr : le nom de Whop, ou son libellé avec le bon montant", [arrives({ amount: 12, payer: "WHOP INC" }), arrives({ amount: 12, reference: "whop payout" }), arrives({ amount: 600, reference: "VIR AGENCE  EXEMPLE" }), arrives({ amount: 600, reference: "TR4411" }), arrives({ amount: 12, reference: "AGENCE EXEMPLE" }), arrives({ amount: 12, reference: "Whopper" }), arrives({ provider: "whop", payer: "WHOP" }), arrives({})].map(sure), [true, true, true, true, false, false, false, false]);
  eq("même montant : un indice, dans les deux semaines", [arrives({}), arrives({ amount: 455.21 }), arrives({ received_on: D(-4) }), arrives({ amount: 77 }), arrives({ currency: "USD" })].map(same), [D(-3), null, null, null, null]);
  eq("un versement déjà arrivé n'en explique pas un deuxième", [payoutsAmong(out, [arrives({ id: "v1", reason: "moi" })]).same(arrives({})), payoutsAmong(out, [arrives({ id: "v1", payer: "WHOP" })]).same(arrives({})), payoutsAmong(out, [arrives({ id: "v1" })]).same(arrives({}))], [null, null, D(-3)]);
  const ledger = buildLedger([], [], today), base = { bank: { movements: [] }, ledger, today, owners: ["Jeanne Exemple"], clients: ["c1"], clientName: (id: string) => (id === "c1" ? "Atelier Lune" : null), isPayout: sure, sameAsPayout: same }, tell = (over: object) => { const s = suggest(arrives(over), base); return `${s.kind}${"payout" in s && s.payout ? " Whop" : ""}`; };
  eq("proposé : sûr, indice, client connu, autre montant", [tell({ payer: "WHOP" }), tell({}), tell({ payer: "ATELIER LUNE" }), tell({ amount: 9 })], ["moi Whop", "moi Whop", "aucune", "aucune"]);
  eq("en dollars : à ranger, pas à saisir en euros comme un client", [tell({ payer: "WHOP INC", currency: "USD" }), tell({ payer: "JEANNE EXEMPLE", currency: "USD" }), tell({ payer: "ACME", currency: "USD" })], ["moi Whop", "moi", "aucune"]);
  const own = (m: Parameters<typeof looksOwn>[0]) => looksOwn(m, { ledger, owners: [], isPayout: sure }), usdIn = [arrives({ id: "u", payer: "WHOP INC", currency: "USD", amount: 1000 }), arrives({ id: "e", payer: "WHOP INC", amount: 200 }), arrives({ id: "x", payer: "ACME", currency: "USD", amount: 50 })], g2 = transferGroups({ movements: usdIn }, own), cash = bankSummary({ state: null, balances: [], movements: usdIn }, today, own)!;
  eq("… dans Finance comme dans le Cockpit", [g2.own.map((m) => m.id).sort().join(), g2.foreign.map((m) => m.id).join(), cash.own, cash.foreign, cash.waiting.count], ["e,u", "x", { count: 2, amount: 200 }, 1, 0]);
  eq("… et s'appelle par son nom", [reasonLabel(arrives({ reason: "moi" }), true), reasonLabel(arrives({ reason: "moi" })), reasonLabel(arrives({ provider: "whop", reason: "moi" }))], ["Versement de Whop", "Virement de toi à toi", "Paiement de toi à toi"]);
  eq("une somme par devise", sums([{ amount: 1000, currency: "USD" }, { amount: 200, currency: "EUR" }, { amount: 0.5, currency: "USD" }]).replace(/[\u00a0\u202f]/g, " "), "200,00 € + 1 000,50 $US");
  const none = payoutsAmong(null); eq("Whop non relié : rien ne change", [none.sure(arrives({ payer: "WHOP INC" })), none.same(arrives({}))], [false, null]);
}

/* ─── 4. Rattacher, sur la démo ────────────────────────────────────────── */

async function attaching() {
  resetDemoDb(); const me: FinanceStore = new DemoFinance(demoSession("agency")!), tables = demoFinanceTables();
  const at = async (n: number) => (await me.whop())!.movements.find((m) => m.external_id === `pay_exemple${n}`)!, money = async () => (await me.payments()).length;
  const invoice = tables.invoices.find((i) => i.client_id === DEMO_IDS.lashea && i.type === "facture" && i.status === "envoyee")!, wide = tables.invoices.find((i) => i.type === "facture" && i.status !== "payee" && i.client_id !== DEMO_IDS.lashea && !i.number.startsWith("Brouillon"))!;
  const match = (over: Record<string, unknown>) => op.matchTransfer(me, S.parse(S.matchTransferSchema, { id: randomUUID(), movement_id: whopId("pay_exemple1"), invoice_id: invoice.id, amount: 2000, confirm: true, ...over }), ctx);
  const ledger = buildLedger(await me.invoices(), await me.payments(), today), mails = new Map((await me.clients()).map((c) => [c.id, c.contact_email?.toLowerCase() ?? ""]));
  const s = suggest(await at(1), { bank: (await me.whop())!, ledger, today, owners: [], clientName: () => null, emails: (id) => [mails.get(id) ?? ""], clients: [...mails.keys()] }); ok("reconnu par son e-mail, même sans le nom du client", "invoice_id" in s && s.invoice_id === invoice.id, s);

  const before = await money(), id = randomUUID(), done = await match({ id }); eq("rattaché : un paiement de plus", ["done" in done && done.done, await money()], [true, before + 1]);
  const p = (await me.payment(id))!; eq("un paiement normal, par carte, avec son numéro", [p.method, p.reference, p.note, p.amount, p.paid_on], ["carte", "Whop pay_exemple1", "Payé sur Whop", 2000, D(-1)]);
  await match({ id }); eq("double clic : toujours un seul paiement", await money(), before + 1);
  const twice = await said(match({ id: randomUUID() })); ok("la même vente ne paie pas deux fois", twice !== null && (await money()) === before + 1, twice);
  eq("elle est rangée", [(await at(1)).left, transferGroups((await me.whop())!).filed.some((m) => m.external_id === "pay_exemple1")], [0, true]);
  ok("« pas un revenu » refusé tant qu'elle paie une facture", /défais/.test((await said(op.setNotIncome(me, { movement_id: whopId("pay_exemple1"), reason: "autre" }))) ?? ""));
  eq("défaire : le paiement part, la vente revient", [(await op.undoMatch(me, { payment_id: id }, ctx)).kept, await money(), (await at(1)).left], [false, before, 2000]);

  // Déjà saisi à la main : on relie, rien ne compte en plus.
  const hand = randomUUID(); await op.addPayment(me, S.parse(S.paymentSchema, { id: hand, invoice_id: wide.id, amount: 450, paid_on: D(-2), method: "carte", reference: "Acompte", confirm: true }), ctx);
  const n = await money(); await op.linkTransfer(me, { movement_id: whopId("pay_exemple2"), payment_id: hand }); await op.linkTransfer(me, { movement_id: whopId("pay_exemple2"), payment_id: hand });
  eq("relié à un paiement déjà saisi", [await money(), (await me.payment(hand))!.reference, (await at(2)).left], [n, "Acompte · Whop pay_exemple2", 0]);
  ok("un paiement ne se relie pas à deux ventes", /déjà relié/.test((await said(op.linkTransfer(me, { movement_id: whopId("pay_exemple3"), payment_id: hand }))) ?? ""));
  eq("défaire : le paiement reste, sans le numéro", [(await op.undoMatch(me, { payment_id: hand }, ctx)).kept, (await me.payment(hand))!.reference, (await at(2)).left], [true, "Acompte", 450]);
  const linked = (await me.bank())!.movements.flatMap((m) => m.matches)[0]; ok("ni à un paiement déjà venu d'un virement", (await said(op.linkTransfer(me, { movement_id: whopId("pay_exemple2"), payment_id: linked.payment_id }))) !== null);

  // Whop rembourse une partie d'une vente déjà rattachée.
  const demo = (globalThis as unknown as { __iconflowFinanceDemo: { whop: WhopRead } }).__iconflowFinanceDemo.whop.accounts[0].payments, sale1 = demo.find((p) => p.id === "pay_exemple1")!, lower = () => op.lowerSale(me, { movement_id: whopId("pay_exemple1") }, ctx), back = (n: number) => Object.assign(sale1, { refunded: n, amount: 2000 - n }), due = async () => buildLedger(await me.invoices(), await me.payments(), today).byId.get(invoice.id)!.due;
  const hand2 = randomUUID(), was = await due(); await op.addPayment(me, S.parse(S.paymentSchema, { id: hand2, invoice_id: invoice.id, amount: 2000, paid_on: D(-1), method: "carte", reference: "Solde", confirm: true }), ctx); await op.linkTransfer(me, { movement_id: whopId("pay_exemple1"), payment_id: hand2 });
  const refused = async (over: object) => said(op.updatePayment(me, S.parse(S.updatePaymentSchema, { id: hand2, seen: { amount: 2000, paid_on: D(-1) }, confirm: true, ...over }), ctx)); ok("un paiement qui porte son numéro Whop ne se retouche pas : ni montant, ni référence, ni note", (await Promise.all([refused({ amount: 2500 }), refused({ reference: "Acompte" }), refused({ note: "Autre" })])).every((x) => /vient de Whop/.test(x ?? "")));
  back(600); eq("remboursée en partie : signalée", [isShort(await at(1)), transferGroups((await me.whop())!).taken.length], [true, 1]); await lower(); await lower();
  eq("ramené à ce qui reste : saisi à la main, il garde son numéro ; la facture attend la différence", [(await me.payment(hand2))!.amount, (await me.payment(hand2))!.reference, isShort(await at(1)), (await at(1)).left, await due()], [1400, "Solde · Whop pay_exemple1", false, 0, was - 1400]);
  await op.undoMatch(me, { payment_id: hand2 }, ctx); await op.removePayment(me, { id: hand2 }, ctx); back(0);
  const pa = randomUUID(), pb = randomUUID(); await match({ id: pa, amount: 1500 }); await new Promise((r) => setTimeout(r, 5)); await match({ id: pb, amount: 500, invoice_id: wide.id }); back(700); await lower(); eq("deux factures : la dernière rattachée baisse d'abord, et s'en va si elle tombe à zéro", [(await me.payment(pa))!.amount, await me.payment(pb), (await at(1)).left], [1300, null, 0]); await op.undoMatch(me, { payment_id: pa }, ctx); back(0); eq("remise en état", [(await at(1)).left, await due()], [2000, was]);
  ok("trop : refusé", /dépasse/.test((await said(match({ amount: 2000.01 }))) ?? "")); ok("remboursée : refusée", (await said(match({ movement_id: whopId("pay_exemple4"), amount: 300 }))) !== null); ok("en dollars : à saisir en euros", /euros/.test((await said(match({ movement_id: whopId("pay_exemple5"), amount: 500 }))) ?? "")); ok("vente inconnue", /n'existe plus/.test((await said(match({ movement_id: whopId("pay_rien") }))) ?? ""));
  await op.setNotIncome(me, { movement_id: whopId("pay_exemple2"), reason: "autre" }); eq("« pas un revenu » se retient", [(await at(2)).reason, transferGroups((await me.whop())!).open.some((m) => m.external_id === "pay_exemple2")], ["autre", false]);
  ok("… et empêche de la rattacher", (await said(match({ movement_id: whopId("pay_exemple2"), amount: 450 }))) !== null); await op.setNotIncome(me, { movement_id: whopId("pay_exemple2"), reason: null }); eq("… puis s'annule", (await at(2)).reason, null);
  await op.setNotIncome(me, { movement_id: whopId("pay_exemple5"), reason: "saisi" }); eq("dollars saisis en euros : rangés", (await at(5)).reason, "saisi");
  const { whop } = await me.settings(); await me.saveSettings("whop", { ...whop, off: [{ id: "biz_exemple1", slot: 1 }] }); eq("compte éteint : plus rien", (await me.whop())!.movements.length, 0); await me.saveSettings("whop", { ...whop, off: [] });

  // Droits
  const closer = new DemoFinance(demoSession("marketing:closer")!); eq("sans Finance : rien, pas même le nombre", await closer.whop(), null);
  const base = demoSession("finance")!, bills = new DemoFinance({ ...base, profile: { ...base.profile, permissions: ["finance_factures", "finance_encaissements"] } } as Session); eq("le comptable voit les ventes", (await bills.whop())!.movements.length > 0, true);
  ok("… mais ne règle pas Whop", (await said(op.setNotIncome(bills, { movement_id: whopId("pay_exemple3"), reason: "autre" }))) !== null);
}

/* ─── 5. Dans le Cockpit ───────────────────────────────────────────────── */

function telling() {
  const base = { month: { count: 2, amount: 3000, fee: 90, unknown: 0, net: 2910, others: [] }, waiting: { count: 0, amount: 0 }, foreign: 0, taken: 0, changed: 0, dispute: 0, readAt: new Date().toISOString(), error: null }, says = (over: object) => whopView({ ...base, ...over }, today).says.replace(/\u00a0|\u202f/g, " ");
  eq("une phrase, la plus utile d'abord", [says({}), says({ waiting: { count: 1, amount: 450 } }), says({ waiting: { count: 3, amount: 2450 } }), says({ taken: 1, dispute: 1 }), says({ changed: 2 }), says({ dispute: 1, waiting: { count: 1, amount: 1 } }), says({ foreign: 1 }), says({ month: { count: 0, amount: 0, fee: 0, unknown: 0, net: 0, others: [] } }), says({ month: { count: 2, amount: 10, fee: 0, unknown: 1, net: 10, others: [] } }), says({ readAt: null }), says({ readAt: null, error: "Whop refuse la clé du compte 1" }), says({ readAt: `${D(-5)}T10:00:00Z` }).slice(0, 27)], [
    "Il te reste 2 910 €, frais Whop déduits.", "450 € attendent leur facture.", "2 450 € en trois paiements attendent leurs factures.", "Un paiement remboursé compte encore sur une facture. Il est à retirer.", "Deux paiements ont été remboursés en partie. Ils sont à refaire.", "Un client conteste son paiement. Réponds-lui dans Whop.", "Un paiement dans une autre devise est à saisir en euros.", "Aucun paiement ce mois-ci pour l'instant.", "Deux paiements ce mois-ci.", "La première lecture arrive dans un instant.", "Whop refuse la clé du compte 1.", "La dernière lecture date du",
  ]);
  const two = { accounts: [acc("biz_a", [paid("a", 100, today)]), acc("biz_b", [paid("b", 50, today)], { slot: 2 })] }, of = (off: WhopOff[]) => whopSummary(whopBank(two, [], { off, filed: {} }), today); eq("un compte éteint ne compte plus ; tous éteints : Whop se tait partout", [of([])?.month.amount, of([{ id: "biz_b", slot: 2 }])?.month.amount, of([{ id: "biz_a", slot: 1 }, { id: "biz_b", slot: 2 }])], [150, 100, null]);
  const usdOnly = whopSummary(whopBank({ accounts: [acc("x", [paid("a", 5000, today, { currency: "USD", fee: 150 })])] }, [], { off: [], filed: { pay_a: "saisi" } }), today)!; eq("payé en dollars : jamais « aucun paiement », jamais zéro", [whopPaid(usdOnly.month), whopView(usdOnly, today).says].map((x) => x.replace(/[\u00a0\u202f]/g, " ")), ["5 000 $US", "Un paiement ce mois-ci."]);
  eq("un geste attendu, ou non", [whopHand(base), whopHand({ ...base, dispute: 1 }), whopHand({ ...base, waiting: { count: 1, amount: 1 } })], [false, true, true]);
  const s = whopSummary(whopBank({ accounts: [acc("biz_a", [paid("a", 100, today, { dispute: true }), paid("b", 50, D(-60)), paid("c", 9, today, { currency: "USD" })])] }, [P("p", 100, "Whop pay_a")], DEFAULT_WHOP), today)!; eq("les totaux du Cockpit, sans client ni produit", [s.month.amount, s.waiting, s.foreign, s.dispute, Object.keys(s).sort().join()], [100, { count: 1, amount: 50 }, 1, 1, "changed,dispute,error,foreign,month,readAt,taken,waiting"]);
}

(async () => {
  const mods = await serverModules(), f = await fakeWhop();
  try { translating(mods); await reading(mods, f); counting(); await attaching(); telling(); } finally { f.close(); }
  console.log(fail ? `${fail} ÉCHEC(S), ${pass} vérifications passées` : `OK : ${pass} vérifications`); process.exit(fail ? 1 : 0);
})();
