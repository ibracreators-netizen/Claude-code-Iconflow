/**
 * Vérification hors ligne des données d'IconFlow Cockpit : nombres et jours saisis, gestes (point du matin, comptes, soldes,
 * objectifs, second compte), sources automatiques qui ne remplacent jamais une saisie, lecture isolée des sources, lien santé
 * (format de Health Auto Export, format simple, clé, débit, taille, silence des réponses et du journal), API par jeton (ce qui
 * est privé ne sort pas), et la démo de six mois. La même chose sur une vraie base : scripts/cockpit-db-check.ts.
 * Lancer : pnpm dlx tsx scripts/cockpit-data-selfcheck.ts
 */
import { balancesBody, cockpitBalances, cockpitRead, cockpitRecord, cockpitView, measuresBody, publicFacts, readBody, type CockpitPort } from "../src/lib/api/cockpit";
import { ApiError } from "../src/lib/api/errors";
import { StoreError } from "../src/lib/data/store";
import { METRICS } from "../src/lib/cockpit/catalogue";
import { DemoCockpit, demoAgency, demoHealthMark, demoHealthOwner, resetCockpitDemo } from "../src/lib/cockpit/demo-store";
import { cockpitSeed } from "../src/lib/cockpit/demo-seed";
import { cockpitMessage, OLD_BASE } from "../src/lib/cockpit/errors";
import { hashKey, looksLikeKey, newHealthKey, phase, quantity, readHealth, stamp } from "../src/lib/cockpit/health";
import { CALLS_MAX, KEY_MAX, UNKNOWN_MAX, handleHealth, newHealthLimits, type HealthDeps } from "../src/lib/cockpit/health-http";
import type { Bank } from "../src/lib/finance/bank-types";
import type { FinanceStore } from "../src/lib/finance/store";
import { financeFacts, financeMessage, gatherFacts, marketingMessage, openingWindow } from "../src/lib/cockpit/load-core";
import * as op from "../src/lib/cockpit/operations";
import * as S from "../src/lib/cockpit/schemas";
import { autoWrite, type CockpitStore } from "../src/lib/cockpit/store";
import { MEASURES, type CockpitFacts, type MeasureKey } from "../src/lib/cockpit/types";
import { addDays, cashResult, collected, dayOf, outstanding } from "../src/lib/finance/calc";
import { isSigned } from "../src/lib/marketing/crm";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) pass++; else { fail++; console.log(`ÉCHEC ${name} ${typeof extra === "string" ? extra : JSON.stringify(extra)}`); } };
const eq = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), `obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)}`);
const refused = async (name: string, work: () => unknown, words: RegExp) => { try { const r = await work(); ok(name, false, `accepté : ${JSON.stringify(r)}`); } catch (e) { const m = e instanceof ApiError ? e.message : cockpitMessage(e); ok(name, words.test(m), m); } };

const ME = "00000000-0000-4000-8000-000000000001", OTHER = "00000000-0000-4000-8000-0000000000b2", today = dayOf(new Date()), ctx = { today };
const people = () => [{ id: ME, name: "Ibra", email: null }, { id: OTHER, name: "Second compte", email: null }];
const day = (n: number) => addDays(today, n);

async function main() {
  /* ─── Saisie ─── */
  eq("nombres à la française", ["1 234,5", "1234.5", "1.234,50", "−12", "1 500 €", "abc", "1,2,3", "1e5", ""].map((x) => S.parseNumber(x)), [1234.5, 1234.5, 1234.5, -12, 1500, null, null, null, null]);
  eq("« 1.234 » : ambigu pour un montant, clair pour une durée", [S.parseNumber("1.234", true), S.parseNumber("1.234")], [null, 1.234]);
  eq("durées", ["7h30", "7 h 05", "7:30", "7h", "450 min", "7,5", "7h75"].map((x) => { const h = S.parseHours(x); return h === null ? null : Math.round(h * 100) / 100; }), [7.5, 7.08, 7.5, 7, 7.5, 7.5, null]);
  eq("bornes des mesures", [S.readMeasure("sommeil", 25).value, S.readMeasure("energie", 0).value, S.readMeasure("fc_repos", 0).value, S.readMeasure("recuperation", 101).value, S.readMeasure("ig_vues", "12 400").value, S.readMeasure("verse", "2500,506").value, S.readMeasure("sommeil", Number.NaN).value, S.readMeasure("pas", -1).value], [null, null, null, null, 12400, 2500.51, null, null]);
  await refused("jour à venir", () => S.pastDay(day(1), today), /à venir/);
  await refused("jour impossible", () => S.pastDay("2026-02-30", today), /pas valide/);
  await refused("jour trop ancien", () => S.pastDay("2014-12-31", today), /2015/);
  eq("un compte Instagram s'écrit toujours pareil", ["iconflow", " @IconFlow ", "https://www.instagram.com/IconFlow/?hl=fr"].map((x) => S.accountName("ig_vues", x)), ["@iconflow", "@iconflow", "@iconflow"]);
  await refused("pas de compte sur une mesure de santé", () => S.accountName("sommeil", "montre"), /Instagram et la publicité/);
  eq("réglages illisibles : valeurs par défaut", S.readSettings({ targets: { leads: "40", marge: Number.NaN, inconnu: 3, encaisse: 9000 }, prefs: { claude_private: "true", off: ["leads", "pirate"], monthly_spend: -4, accounts_off: "x" } }), { targets: { encaisse: 9000 }, prefs: { off: ["leads"], accounts_off: [], monthly_spend: null, claude_private: false } });
  eq("migration absente : message clair", ["42P01", "PGRST205", "PGRST202", "42883"].map((c) => cockpitMessage(new StoreError("x", c)) === OLD_BASE), [true, true, true, true]);
  { const real = console.error, lines: string[] = []; console.error = (l: unknown) => { lines.push(String(l)); }; const m = cockpitMessage(new StoreError("Failing row contains (secret, 52)", "XX000")); console.error = real; ok("le texte de la base ne sort ni à l'écran ni au journal", !/secret|52/.test(m + lines.join("")) && /XX000/.test(lines.join("")), lines); }

  /* ─── Gestes ─── */
  resetCockpitDemo();
  const store = new DemoCockpit(ME, people), at = async (key: MeasureKey, d: string, account = "") => (await store.personal({ since: "2015-01-01", today })).measures.find((m) => m.key === key && m.day === d && m.account === account);
  const c = (v: unknown) => S.parse(S.checkinSchema, v);
  await op.saveCheckin(store, c({ day: today, sommeil: "7h30", energie: 4, activite: "45" }), ctx);
  eq("point du matin", [(await at("sommeil", today))?.value, (await at("energie", today))?.value, (await at("activite", today))?.value, (await at("sommeil", today))?.source], [7.5, 4, 45, "toi"]);
  await op.saveCheckin(store, c({ day: today, energie: null }), ctx);
  ok("null efface, absent ne change rien", !(await at("energie", today)) && (await at("sommeil", today))?.value === 7.5);
  await refused("sommeil impossible", () => op.saveCheckin(store, c({ day: today, sommeil: 30 }), ctx), /entre 0 et 24 heures/);
  await refused("rien à noter", () => op.saveCheckin(store, c({ day: today }), ctx), /au moins une chose/);
  await refused("saisie d'une autre forme", () => S.parse(S.checkinSchema, { day: 12 }), /date/);

  eq("source automatique face à ce qui est noté", [autoWrite({ value: 5, source: "sante" }, undefined), autoWrite({ value: 5, source: "sante" }, { value: 7, source: "toi" }), autoWrite({ value: 5, source: "sante", max: true }, { value: 7, source: "sante" }), autoWrite({ value: 5, source: "sante" }, { value: 7, source: "sante" }), autoWrite({ value: 8, source: "sante", max: true }, { value: 7, source: "sante" })], ["ajouter", "garder", "rien", "remplacer", "remplacer"]);
  let w = await op.recordMeasures(store, [{ key: "sommeil", value: 5 }, { key: "recuperation", value: 61 }], "claude", ctx);
  ok("Claude ne remplace jamais une saisie", w.saved === 1 && w.kept.length === 1 && w.kept[0].key === "sommeil" && (await at("sommeil", today))?.value === 7.5, w);
  await refused("une liste avec une erreur : rien n'est écrit", () => op.recordMeasures(store, [{ key: "recuperation", value: 12 }, { key: "sommeil", value: 99 }], "claude", ctx), /Mesure 2 : Sommeil/);
  ok("… et la première n'a pas bougé", (await at("recuperation", today))?.value === 61);
  await op.saveMeasure(store, S.parse(S.measureSchema, { key: "ig_vues", day: today, value: "12 400", account: "Agence.Exemple" }), ctx);
  ok("mesure par compte, même nom que celui déjà connu", (await at("ig_vues", today, "@agence.exemple"))?.value === 12400);
  await refused("deux comptes suivis : il faut dire lequel", () => op.saveMeasure(store, S.parse(S.measureSchema, { key: "ig_vues", day: today, value: 5 }), ctx), /précise le compte/);
  w = await op.recordMeasures(store, [{ key: "pub_depense", value: 40, account: "IconFlow PUB" }], "claude", ctx); await op.recordMeasures(store, [{ key: "pub_depense", value: 42, account: "iconflow pub" }, { key: "pub_depense", value: 30, day: day(-1) }], "claude", ctx);
  ok("un seul compte connu : repris, quelle que soit l'écriture", (await at("pub_depense", today, "IconFlow PUB"))?.value === 42 && (await at("pub_depense", day(-1), "IconFlow PUB"))?.value === 30);
  await op.saveMeasure(store, S.parse(S.measureSchema, { key: "ig_vues", day: today, value: "", account: "@agence.exemple" }), ctx);
  ok("vide efface la mesure", !(await at("ig_vues", today, "@agence.exemple")));

  const id = "11111111-1111-4111-8111-111111111111", acc = (v: unknown) => S.parse(S.accountSchema, v), balances = async () => (await store.personal({ since: today, today })).balances;
  await op.saveAccount(store, acc({ id, name: " Crédit auto ", kind: "dette", amount: "−8 200,50" }), ctx); await op.saveAccount(store, acc({ id, name: "Crédit auto", kind: "dette", amount: "8 000" }), ctx);
  ok("compte créé une seule fois, dette en positif", (await store.accounts()).filter((a) => a.name === "Crédit auto").length === 1 && (await balances()).filter((b) => b.account_id === id).map((b) => b.amount).join() === "8000");
  await refused("deux comptes du même nom", () => op.saveAccount(store, acc({ id: "11111111-1111-4111-8111-111111111112", name: "crédit AUTO", kind: "autre" }), ctx), /déjà un compte/);
  await refused("type de compte inconnu", () => acc({ id, name: "X", kind: "pirate" }), /type de compte/);
  await refused("montant illisible, compte non créé", () => op.saveAccount(store, acc({ id: "11111111-1111-4111-8111-111111111113", name: "Bourse", kind: "placement", amount: "1.234" }), ctx), /pas lisible/);
  ok("… et rien n'a été créé", !(await store.accounts()).some((a) => a.name === "Bourse"));
  let b = await op.recordBalances(store, [{ account: "credit auto", amount: 1 }], { canList: true }, ctx);
  ok("Claude ne remplace pas un solde saisi", b.saved === 0 && b.kept[0] === "Crédit auto" && (await balances()).find((x) => x.account_id === id && x.day === today)?.amount === 8000, b);
  b = await op.recordBalances(store, [{ account: "LIVRET (exemple)", amount: "9 100" }], { canList: true }, ctx);
  ok("solde par nom, sans majuscules ni accents", b.saved === 1 && (await balances()).some((x) => x.day === today && x.amount === 9100 && x.source === "claude"));
  await refused("compte inconnu, sans le droit de lire : aucun nom cité", () => op.recordBalances(store, [{ account: "Suisse", amount: 1 }], { canList: false }, ctx), /^(?!.*Livret)(?!.*Crédit).*Suisse/);
  await op.closeAccount(store, { id, closed_on: day(-3) }, ctx);
  await refused("solde après la fermeture", () => op.saveBalances(store, S.parse(S.balancesSchema, { day: today, items: [{ account_id: id, amount: 5 }] }), ctx), /fermé/);
  await op.deleteAccount(store, { id }); ok("compte effacé avec ses soldes", !(await balances()).some((x) => x.account_id === id));
  await refused("effacer deux fois", () => op.deleteAccount(store, { id }), /n'existe plus/);

  await op.saveTargets(store, S.parse(S.targetsSchema, { targets: { leads: "45", sommeil: "7h30", encaisse: null } }));
  eq("objectifs : ajout, effacement, les autres restent", (await store.settings()).targets, { leads: 45, verse: 3500, sommeil: 7.5 });
  await refused("objectif sur un chiffre sans objectif", () => op.saveTargets(store, { targets: { fortune: 5 } }), /pas d'objectif/);
  await refused("objectif de zéro", () => op.saveTargets(store, { targets: { leads: 0 } }), /plus grand que zéro/);
  await op.savePrefs(store, S.parse(S.prefsSchema, { monthly_spend: "2 400", off: ["energie"] }));
  eq("préférences : seulement ce qui est envoyé", (await store.settings()).prefs, { off: ["energie"], accounts_off: [], monthly_spend: 2400, claude_private: false });

  /* ─── Second compte, isolement ─── */
  const second = new DemoCockpit(OTHER, people);
  ok("un autre administrateur a son propre cockpit, vide", (await second.personal({ since: "2015-01-01", today })).measures.length === 0 && (await second.accounts()).length === 0);
  await refused("soldes d'un compte qui n'est pas à lui", async () => second.putBalances([{ account_id: (await store.accounts())[0].id, day: today, amount: 1, source: "toi" }]), /n'existe plus/);
  await op.openTo(store, { profile_id: OTHER });
  ok("proposé, pas encore accepté : rien ne change", (await second.owner()) === OTHER && (await second.sharing()).from?.id === ME && (await store.sharing()).opened[0].accepted === false);
  let wrong = ""; await op.accept(second, { profile_id: "00000000-0000-4000-8000-00000000dead" }).catch((e) => { wrong = String((e as Error).message); });
  ok("accepter l'invitation d'un autre que celui affiché : refusé, rien ne change", /plus là/.test(wrong) && (await second.owner()) !== ME, wrong);
  await op.accept(second, { profile_id: ME }); ok("accepté : il voit le cockpit du premier", (await second.owner()) === ME && (await second.accounts()).length > 0 && (await second.sharing()).from?.name === "Ibra");
  await refused("pas de chaîne de cockpits", () => op.openTo(second, { profile_id: ME }), /coupe d'abord/);
  await refused("la clé santé ne se crée pas chez un autre : elle survivrait à la coupure", () => op.createHealthKey(second, "x"), /celui d'un autre compte/);
  await op.cut(second, { profile_id: ME }); ok("coupé par le second compte", (await second.owner()) === OTHER && !(await store.sharing()).opened.length);
  await refused("pas à moi-même", () => op.openTo(store, { profile_id: ME }), /déjà ton compte/);

  /* ─── Sources isolées, fenêtre ─── */
  const agency = demoAgency(), src = { store: store as CockpitStore, marketing: async () => agency.marketing, finance: async () => agency.finance };
  const full = await gatherFacts(src); ok("fenêtre d'ouverture : 30 jours avec du recul", full.window === "30" && full.personal.ok && full.marketing.ok && full.finance.ok);
  ok("fenêtre demandée respectée, assez de recul lu", (await gatherFacts(src, { window: "90" })).window === "90");
  const quiet = console.error; console.error = () => undefined;
  const broken = await gatherFacts({ store: { ...{}, settings: async () => { throw new StoreError("no table", "PGRST205"); }, personal: store.personal.bind(store) } as unknown as CockpitStore, marketing: async () => { throw new Error("boom"); }, finance: async () => agency.finance });
  ok("une panne reste chez elle ; sans la migration, message clair et réglages par défaut", !broken.marketing.ok && broken.finance.ok && !broken.personal.ok && broken.personal.message === OLD_BASE && broken.settings.prefs.claude_private === false, broken.personal);
  ok("Marketing et Finance : jamais le texte de la base", !/relation|exist/.test(marketingMessage(new Error('relation "x" does not exist')) + financeMessage(new StoreError('relation "x" does not exist', "42P01"))) && /0030/.test(financeMessage(new StoreError("x", "42P01"))));
  console.error = quiet;
  await gatherFacts({ ...src, marketing: async () => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login" }); } }).then(() => ok("une redirection de Next.js repart", false), (e) => ok("une redirection de Next.js repart", /NEXT_REDIRECT/.test(String(e.digest))));
  /* La banque reliée : une panne ne retire pas Finance, et ni payeur ni libellé n'entrent dans les faits. */
  const books = (bank: () => Promise<Bank | null>) => financeFacts({ invoices: async () => [], payments: async () => [], expenses: async () => [], sales: async () => [], settings: async () => ({ prefs: agency.finance.prefs }), bank } as unknown as FinanceStore, today);
  ok("rien de relié, ou migration 0032 absente : aucun champ de plus", (await Promise.all([books(async () => null), books(async () => { throw new StoreError("no table", "PGRST205"); })])).every((x) => Object.keys(x).join() === "ledger,expenses,sales,prefs"));
  ok("banque illisible : Finance reste, et ça se sait", (await books(async () => { throw new StoreError("boom", "57014"); })).bank_down === true);
  await books(async () => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login" }); }).then(() => ok("banque : une redirection repart", false), () => ok("banque : une redirection repart", true));
  const line = (currency: string, amount: number) => ({ provider: "airwallex" as const, currency, day: today, amount, read_at: new Date().toISOString() });
  const known = await books(async () => ({ state: { provider: "airwallex", last_sync_at: new Date().toISOString(), last_try_at: null, last_error: null, read_from: day(-30), unread: 0 }, balances: [line("EUR", 1200), line("USD", 80)], movements: [{ id: "m", provider: "airwallex", external_id: "e", status: "recu", amount: 1200, currency: "EUR", received_on: today, payer: "Payeur Secret", reference: "Libelle Secret", reason: null, decided_at: null, hands_off: false, matches: [], left: 1200 }] }));
  const self = await financeFacts({ invoices: async () => [], payments: async () => [], expenses: async () => [], sales: async () => [], settings: async () => ({ prefs: agency.finance.prefs, issuer: { legal_name: "Agence Exemple" } }), members: async () => [{ id: "u", display_name: "Jeanne Exemple" }],
    bank: async () => ({ state: null, balances: [], movements: ["AGENCE EXEMPLE SAS", "EXEMPLE JEANNE", "Client Inconnu"].map((payer, n) => ({ id: `m${n}`, provider: "airwallex", external_id: `e${n}`, status: "recu", amount: 100 + n, currency: "EUR", received_on: today, payer, reference: null, reason: null, decided_at: null, hands_off: false, matches: [], left: 100 + n })) }) } as unknown as FinanceStore, today);
  eq("l'argent que l'agence se verse n'attend pas de facture", [self.bank?.summary.waiting.amount, self.bank?.summary.own], [102, { count: 2, amount: 201 }]);
  ok("les soldes en euros seulement, jamais un payeur", !/Secret/.test(JSON.stringify(known)) && (!known.bank || JSON.stringify(known.bank.balances) === JSON.stringify([{ day: today, amount: 1200 }])), known.bank);
  const none: Pick<CockpitFacts, "marketing" | "finance" | "personal"> = { marketing: { ok: false, message: "" }, finance: { ok: false, message: "" }, personal: { ok: false, message: "" } }, one = (d: string) => ({ ...none, marketing: { ok: true as const, data: { ...agency.marketing, prospects: [{ ...agency.marketing.prospects[0], created_at: `${d}T12:00:00Z` }] } } });
  eq("7 jours sans recul, 30 dès 60 jours de recul", [openingWindow(today, none), openingWindow(today, one(day(-58))), openingWindow(today, one(day(-59)))], ["7", "7", "30"]);

  /* ─── Lien santé : lecture ─── */
  const D = { today: "2026-12-25", last: "2026-12-26" }, read = (body: unknown) => readHealth(body, D), get = (p: ReturnType<typeof read>, key: MeasureKey, d = "2026-12-25") => p?.rows.find((r) => r.key === key && r.day === d)?.value, metric = (name: string, units: string, data: unknown[]) => ({ data: { metrics: [{ name, units, data }] } });
  eq("dates du téléphone : le jour du lieu, jamais converti", ["2026-12-25 00:00:00 +0400", "2026-12-24 23:30:00 -0800", "2026-12-25T06:10:00+01:00", "2026-12-25 2:30:00 PM +0100", "2026-12-25", "25/12/2026", "2026-13-01 00:00:00 +0000"].map((x) => stamp(x)?.day ?? null), ["2026-12-25", "2026-12-24", "2026-12-25", "2026-12-25", "2026-12-25", "2026-12-25", null]);
  const night = { date: "2026-12-25 00:00:00 +0100", totalSleep: 7.5, asleep: 0.5, core: 3.5, deep: 1.5, rem: 2, sleepStart: "2026-12-24 23:00:00 +0100", sleepEnd: "2026-12-25 06:30:00 +0100", inBed: 8, awake: 0, source: "Apple Watch" };
  eq("sommeil résumé (exemple de la documentation)", get(read(metric("sleep_analysis", "hr", [night])), "sommeil"), 7.5);
  eq("sommeil : en minutes, sans total, deux appareils", [get(read(metric("sleep_analysis", "min", [{ ...night, totalSleep: 450 }])), "sommeil"), get(read(metric("sleep_analysis", "hr", [{ ...night, totalSleep: undefined }])), "sommeil"), get(read(metric("sleep_analysis", "hr", [night, { ...night, source: "iPhone", totalSleep: 6 }])), "sommeil")], [7.5, 7.5, 7.5]);
  const seg = (from: string, to: string, value: string, source = "Apple Watch") => ({ date: from, start: from, end: to, qty: 1, value, source });
  const pieces = read(metric("sleep_analysis", "hr", [seg("2026-12-24 23:00:00 +0100", "2026-12-25 01:00:00 +0100", "Core"), seg("2026-12-25 01:00:00 +0100", "2026-12-25 02:00:00 +0100", "Deep"), seg("2026-12-25 02:00:00 +0100", "2026-12-25 02:20:00 +0100", "Awake"), seg("2026-12-25 02:20:00 +0100", "2026-12-25 06:20:00 +0100", "REM"), seg("2026-12-25 05:20:00 +0100", "2026-12-25 06:20:00 +0100", "Core"), seg("2026-12-24 22:30:00 +0100", "2026-12-25 07:00:00 +0100", "In Bed"), seg("2026-12-24 23:00:00 +0100", "2026-12-25 04:00:00 +0100", "Asleep", "iPhone"), seg("2026-12-25 22:40:00 +0100", "2026-12-25 23:10:00 +0100", "Core")]));
  eq("sommeil en morceaux : réveil exclu, recouvrement compté une fois, nuit au jour du réveil, nuit pas finie ignorée", [get(pieces, "sommeil"), get(pieces, "sommeil", "2026-12-24"), pieces?.rows.length], [7, undefined, 1]);
  const q = (date: string, qty: number, source = "Apple Watch") => ({ date, qty, source });
  eq("activité : minutes, et heures converties", [get(read(metric("apple_exercise_time", "min", [q("2026-12-25 09:00:00 +0100", 20), q("2026-12-25 18:00:00 +0100", 25)])), "activite"), get(read(metric("apple_exercise_time", "hr", [q("2026-12-25 00:00:00 +0100", 0.75)])), "activite")], [45, 45]);
  eq("pas : montre et téléphone à la même heure ne s'additionnent pas", get(read(metric("step_count", "count", [q("2026-12-25 09:00:00 +0100", 1200), q("2026-12-25 09:20:00 +0100", 300), q("2026-12-25 09:10:00 +0100", 1100, "iPhone"), q("2026-12-25 12:00:00 +0100", 800, "iPhone")])), "pas"), 2300);
  eq("VFC et cœur au repos : moyenne du jour", [get(read(metric("heart_rate_variability", "ms", [q("2026-12-25 03:00:00 +0100", 50), q("2026-12-25 05:00:00 +0100", 60)])), "vfc"), get(read(metric("resting_heart_rate", "count/min", [q("2026-12-25 00:00:00 +0100", 54)])), "fc_repos")], [55, 54]);
  eq("calories ignorées, valeurs folles et jours à venir écartés", [read(metric("active_energy", "kcal", [q("2026-12-25 00:00:00 +0100", 640)]))?.rows, read(metric("sleep_analysis", "hr", [{ ...night, totalSleep: 48 }]))?.rows, read(metric("step_count", "count", [q("2027-01-04 00:00:00 +0100", 10)]))?.rows], [[], [], []]);
  eq("format simple : nombres et textes, jour absent = aujourd'hui", [read({ jour: "2026-12-24", sommeil: 7.4, vfc: 52 })?.rows.length, get(read({ sommeil: "7,4", fc_repos: "54" }), "sommeil"), read([{ jour: "2026-12-23", sommeil: 6 }, { jour: "2026-12-24T07:00:00+01:00", sommeil: 7 }])?.rows.map((r) => r.day)], [2, 7.4, ["2026-12-23", "2026-12-24"]]);
  eq("seulement la santé : jamais l'argent ni la pub", read({ sommeil: 7, verse: 9000, pub_depense: 10, compte: "x" })?.rows.map((r) => r.key), ["sommeil"]);
  eq("format non reconnu", [read("x"), read(null), read({ a: 1 }), read([]), read({ verse: 9000 }), read([1])], [null, null, null, null, null, null]);
  eq("envoi vide", [read({ data: { metrics: [] } })?.empty, read({ data: {} })?.empty], [true, true]);

  /* ─── Lien santé : le Raccourci iPhone, ligne par ligne ─── */
  const lines = (body: unknown) => read(body), got = (body: unknown) => Object.fromEntries((lines(body)?.rows ?? []).map((x) => [`${x.key} ${x.day.slice(5)}`, x.value]));
  const NIGHT = "2026-12-24T23:40:00+01:00 | 2026-12-25T01:10:00+01:00 | Sommeil lent\n2026-12-25T01:10:00+01:00 | 2026-12-25T01:18:00+01:00 | Éveil\n2026-12-25T01:18:00+01:00 | 2026-12-25T06:48:00+01:00 | Sommeil paradoxal";
  const SHORTCUT = { sommeil: NIGHT, vfc: "2026-12-25T03:12:00+01:00 | 52 ms\n2026-12-25T05:12:00+01:00 | 57,0 ms", fc_repos: "2026-12-25T06:00:00+01:00 | 54", activite: "2026-12-24T00:00:00+01:00 | 1 h 12 min\n2026-12-25T00:00:00+01:00 | 32 min", pas: "2026-12-24T00:00:00+01:00 | 11\u202F304 pas\n2026-12-25T00:00:00+01:00 | 6\u00a0240" };
  eq("Raccourci : les cinq mesures, la nuit à cheval sur minuit", got(SHORTCUT), { "sommeil 12-25": 7, "vfc 12-25": 54.5, "fc_repos 12-25": 54, "activite 12-24": 72, "activite 12-25": 32, "pas 12-24": 11304, "pas 12-25": 6240 });
  eq("… rien d'illisible, rien à signaler", [lines(SHORTCUT)?.skipped, lines(SHORTCUT)?.notes, lines(SHORTCUT)?.blank], [0, [], false]);
  const PHASES = { fr: ["Sommeil lent", "Éveillé", "Au lit", "Sommeil profond", "Endormi"], en: ["Core", "Awake", "In Bed", "Deep", "Asleep (Unspecified)"], code: ["3", "2", "0", "4", "1"] };
  for (const [lang, p] of Object.entries(PHASES)) eq(`phases ${lang} : l'éveil et le lit ne sont pas du sommeil`, got({ sommeil: p.map((w, i) => `2026-12-25T0${i}:00:00+01:00 | 2026-12-25T0${i + 1}:00:00+01:00 | ${w}`).join("\n") }), { "sommeil 12-25": 3 });
  eq("code 5 et REM : paradoxal", [phase("5"), phase("REM"), phase("asleepREM"), phase("Paradoxal"), phase("6"), phase("bonjour")], ["dort", "dort", "dort", "dort", null, null]);
  for (const [form, a, b] of [["écrites", "24 déc. 2026 à 23:40", "25 déc. 2026 à 07:10"], ["avec le jour", "jeudi 24 décembre 2026 à 23:40", "vendredi 25 décembre 2026 à 07:10:00"], ["en chiffres", "24/12/2026 23:40", "25/12/2026 07:10"]]) eq(`dates françaises ${form}`, got({ sommeil: `${a} | ${b} | Endormi`, pas: `${b} | 6 240` }), { "sommeil 12-25": 7.5, "pas 12-25": 6240 });
  eq("« 1er août » et « 3 févr. »", [stamp("1er août 2026 à 7:05")?.day, stamp("3 févr. 2026")?.day, stamp("31/02/2026"), stamp("25 brumaire 2026")], ["2026-08-01", "2026-02-03", null, null]);
  eq("montre et iPhone sur la même nuit : comptée une fois", got({ sommeil: `${NIGHT}\n2026-12-24T23:45:00+01:00 | 2026-12-25T01:00:00+01:00 | Endormi\n${NIGHT}` }), { "sommeil 12-25": 7 });
  eq("même jour compté deux fois : le plus grand, jamais la somme", got({ pas: "2026-12-24T00:00:00+01:00 | 8 000\n2026-12-24T00:00:00+01:00 | 9 100" }), { "pas 12-24": 9100 });
  const raw = lines({ pas: Array.from({ length: 40 }, (_, i) => `2026-12-24T10:${String(i).padStart(2, "0")}:00+01:00 | 100`).join("\n") });
  ok("pas jamais regroupés : refusés avec la raison, pas de faux total", raw?.rows.length === 0 && raw.notes[0]?.fix === true && /Regrouper par/.test(raw.notes[0].text), raw);
  const bed = lines({ sommeil: "2026-12-24T23:00:00+01:00 | 2026-12-25T07:00:00+01:00 | Au lit" }), bare = lines({ sommeil: "2026-12-24 | 2026-12-25 | Endormi" });
  ok("seulement « au lit » : rien n'est noté, et c'est dit", bed?.rows.length === 0 && /au lit/.test(bed.notes[0].text) && !bed.notes[0].fix, bed); ok("dates sans heure : dit quoi régler", bare?.rows.length === 0 && /Inclure l'heure/.test(bare.notes[0].text), bare);
  eq("lignes illisibles : laissées de côté et comptées", [got({ vfc: "hier | 52\n2026-12-25T03:00:00+01:00 | 52 ms\n2026-12-25T04:00:00+01:00 | beaucoup\n\n" }), lines({ vfc: "hier | 52\n2026-12-25T03:00:00+01:00 | 52 ms\n2026-12-25T04:00:00+01:00 | beaucoup" })?.skipped], [{ "vfc 12-25": 52 }, 2]);
  eq("champs vides : iPhone verrouillé", [lines({ sommeil: "", vfc: "", pas: "\n" })?.blank, lines({ sommeil: "", pas: "2026-12-24T00:00:00+01:00 | 10" })?.blank], [true, false]);
  eq("nombres : unités, virgules, milliers", [quantity("52,3 ms", "vfc"), quantity("0,052 s", "vfc"), quantity("6,240", "pas"), quantity("1.234.567", "pas"), quantity("0,5 h", "activite"), quantity("54 battements/min", "fc_repos"), quantity("ms", "vfc")], [52.3, 52, 6240, 1234567, 30, 54, null]);
  eq("liste au lieu d'un texte : lue pareil", got({ fc_repos: ["2026-12-24T06:00:00+01:00 | 55", "2026-12-25T06:00:00+01:00 | 54"] }), { "fc_repos 12-24": 55, "fc_repos 12-25": 54 });
  const t0 = Date.now(); lines({ sommeil: Array.from({ length: 6000 }, (_, i) => `2026-12-24T23:${String(i % 60).padStart(2, "0")}:00+01:00 | 2026-12-25T06:00:00+01:00 | 3`).join("\n") }); ok("un envoi énorme se lit vite", Date.now() - t0 < 1500, Date.now() - t0);

  /* ─── Lien santé : la porte ─── */
  const { key, url } = await op.createHealthKey(store, "https://exemple.fr/api/cockpit/sante"), clock = { t: Date.now() }, logs: string[] = [];
  ok("clé au bon format, jamais gardée en clair", looksLikeKey(key) && url.endsWith("/sante") && !JSON.stringify(await store.personal({ since: today, today })).includes(hashKey(key)) && demoHealthOwner(hashKey(key)) === ME);
  let lookups = 0, lists = 0;
  const deps = (): HealthDeps => ({ hashes: async () => { lists++; return [hashKey(key)]; }, find: async (h) => { lookups++; const o = demoHealthOwner(h); return o ? { owner: o, hash: h } : null; }, write: async (o, rows) => { await new DemoCockpit(o).putMeasures(rows.map((r) => ({ key: r.key, account: "", day: r.day, value: r.value, max: r.max, fill: r.fill, source: "sante" as const }))); }, mark: async (o, h, e, got) => demoHealthMark(o, h, e, got), limits: newHealthLimits(() => clock.t), now: () => new Date(), logError: (l) => { logs.push(l); } });
  const post = async (d: HealthDeps, body: unknown, headers: Record<string, string> = { authorization: `Bearer ${key}` }, address = "http://x/api/cockpit/sante", method = "POST") => { const r = await handleHealth(new Request(address, { method, headers: { "x-forwarded-for": "9.9.9.9", ...headers }, ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}) }), d); return { status: r.status, text: await r.text() }; };
  let d = deps(); const yesterday = { jour: day(-1), sommeil: 6.9, vfc: 51 };
  let r = await post(d, yesterday); ok("envoi accepté, par Authorization", r.status === 200 && /2 mesures/.test(r.text) && (await at("vfc", day(-1)))?.source === "sante", r);
  r = await post(d, yesterday, { "x-cle": key }); ok("rejouable, par x-cle, sans doublon", r.status === 200 && (await store.personal({ since: day(-1), today })).measures.filter((m) => m.key === "vfc" && m.day === day(-1)).length === 1);
  r = await post(d, { jour: today, sommeil: 4 }); ok("ne remplace pas une saisie, et ne le dit pas", r.status === 200 && (await at("sommeil", today))?.value === 7.5 && r.text === JSON.stringify({ ok: true, message: "Reçu : 1 mesure." }), r);
  const steps = (v: number) => metric("step_count", "count", [q(`${day(-1)} 00:00:00 +0100`, v)]); await post(d, steps(9000)); await post(d, steps(3100));
  ok("un envoi partiel ne fait pas baisser le total du jour", (await at("pas", day(-1)))?.value === 9000);
  const conn = async () => (await store.personal({ since: today, today })).connections.find((x) => x.provider === "sante");
  ok("connexion à jour", !!(await conn())?.last_sync_at && (await conn())?.last_error === null);
  ok("… et ce que contenait le dernier envoi, sans les valeurs", (await conn())?.account === "pas" && !!(await conn())?.updated_at, await conn());
  // Le Raccourci, deux matins de suite : hier matin partiel, ce matin complet ; avant-hier, coupé au milieu, ne change plus.
  const L = (n: number, h: number) => `${day(n)}T${String(h).padStart(2, "0")}:00:00+01:00`; d = deps(); await store.putMeasures([{ key: "fc_repos", account: "", day: day(-2), value: 55, source: "sante" }, { key: "vfc", account: "", day: day(-2), value: 48, source: "sante" }]); const old = [(await at("fc_repos", day(-2)))?.value, (await at("vfc", day(-2)))?.value];
  await post(d, { fc_repos: `${L(-2, 6)} | 50`, vfc: `${L(-2, 3)} | 40\n${L(-2, 5)} | 60`, activite: `${L(-1, 0)} | 5 min` });
  r = await post(d, { fc_repos: `${L(-2, 9)} | 70\n${L(-1, 6)} | 53`, vfc: `${L(-2, 5)} | 60`, activite: `${L(-1, 0)} | 41 min` });
  eq("envoi partiel puis complet", [(await at("activite", day(-1)))?.value, (await at("fc_repos", day(-1)))?.value, (await at("fc_repos", day(-2)))?.value, (await at("vfc", day(-2)))?.value], [41, 53, ...old]);
  await store.removeMeasures([{ key: "fc_repos", account: "", day: day(-2) }]); await post(d, { fc_repos: `${L(-2, 9)} | 70` }); await post(d, { fc_repos: `${L(-2, 20)} | 90` }); eq("avant-hier : comble un vide, puis ne bouge plus", (await at("fc_repos", day(-2)))?.value, 70);
  const before = JSON.stringify((await store.personal({ since: day(-3), today })).measures); r = await post(d, { fc_repos: `${L(-2, 9)} | 70\n${L(-1, 6)} | 53`, activite: `${L(-1, 0)} | 41 min` }); ok("le même envoi répété ne change rien", r.status === 200 && JSON.stringify((await store.personal({ since: day(-3), today })).measures) === before, r);
  r = await post(d, { sommeil: `${L(-1, 1)} | ${L(-1, 7)} | Au lit` }); ok("seulement « au lit » : reçu, et la réponse dit pourquoi rien n'est noté", r.status === 200 && /au lit/.test(r.text) && (await conn())?.last_error === null && /au lit/.test((await conn())?.account ?? ""), r);
  r = await post(d, { sommeil: "", pas: "" }); ok("envoi vide : la cause probable", r.status === 400 && /verrouillé/.test(r.text) && /verrouillé/.test((await conn())?.last_error ?? ""), r);
  r = await post(d, { pas: `n'importe quoi\n${L(-1, 0)} | 100` }); ok("ligne illisible : comptée dans la réponse", /1 ligne illisible, laissée de côté/.test(r.text) && (await conn())?.last_error === null, r);
  r = await post(d, { data: { metrics: [{ name: "active_energy", units: "kcal", data: [q(`${today} 00:00:00 +0100`, 300)] }] } }); ok("aucune mesure utile : dit, et noté sur la connexion", r.status === 400 && /aucune mesure lisible/.test((await conn())?.last_error ?? ""), r);
  r = await post(d, "{pas du json"); ok("JSON illisible : 400", r.status === 400 && /Format/.test(r.text));
  r = await post(d, { data: { metrics: [], x: "y".repeat(300 * 1024) } }); ok("trop lourd : 413", r.status === 413, r);
  r = await post(d, null, {}, undefined, "GET"); ok("GET : 405", r.status === 405);
  lookups = 0; r = await post(d, yesterday, { authorization: `Bearer ${key}` }, `http://x/api/cockpit/sante?cle=${key}`); ok("clé dans l'adresse : refusée sans lecture", r.status === 400 && lookups === 0 && !r.text.includes(key), r);
  for (const h of [{}, { authorization: "Bearer ifc_autre" }, { "x-cle": "ifs_court" }] as Record<string, string>[]) { r = await post(d, yesterday, h); ok("clé absente ou mal formée : 401 sans lecture en base", r.status === 401 && lookups === 0, r); }
  r = await post(d, yesterday, { "x-cle": newHealthKey() }); ok("clé inconnue : 401", r.status === 401);
  for (const h of [{ authorization: key }, { "x-cle": `Bearer ${key}` }, { authorization: `bearer  ${key} ` }] as Record<string, string>[]) ok("clé collée à peu près : acceptée", (await post(d, yesterday, h)).status === 200);
  d = deps(); for (let i = 0; i < KEY_MAX; i++) await post(d, yesterday); ok("débit par clé", (await post(d, yesterday)).status === 429); clock.t += 61_000; ok("… puis ça repart", (await post(d, yesterday)).status === 200);
  d = deps(); for (let i = 0; i < CALLS_MAX; i++) await post(d, yesterday, {}); ok("débit par adresse", (await post(d, yesterday)).status === 429);
  d = deps(); await post(d, yesterday); for (let i = 0; i < UNKNOWN_MAX; i++) await post(d, yesterday, { "x-cle": newHealthKey(), "x-forwarded-for": `1.1.${i % 250}.${i}` }); lookups = 0;
  r = await post(d, yesterday, { "x-cle": newHealthKey(), "x-forwarded-for": "2.2.2.2" }); ok("flot de fausses clés : la base n'est plus interrogée", r.status === 429 && lookups === 0, r); ok("… et le vrai envoi passe toujours", (await post(d, yesterday, { authorization: `Bearer ${key}`, "x-forwarded-for": "3.3.3.3" })).status === 200);
  d = deps(); lists = 0; for (let i = 0; i < UNKNOWN_MAX + 40; i++) await post(d, yesterday, { "x-cle": newHealthKey(), "x-forwarded-for": `7.1.${i % 250}.${i}` }); ok("… sans relire la liste à chaque fausse clé", lists <= 2, lists);
  ok("la vraie clé, jamais vue depuis le démarrage, passe au milieu du flot", (await post(d, yesterday, { authorization: `Bearer ${key}`, "x-forwarded-for": "8.8.8.8" })).status === 200);
  d = deps(); d.write = async () => { throw new StoreError(`Failing row contains (${ME}, sommeil, 6.9)`, "23514"); }; r = await post(d, yesterday);
  ok("base en panne : 503, sans détail", r.status === 503 && !/Failing|sommeil/.test(r.text)); ok("journal : un code, jamais la clé ni une mesure", logs.length > 0 && !logs.join("\n").includes(key) && !/6\.9|Failing/.test(logs.join("\n")) && /23514/.test(logs.join("\n")), logs);
  const again = await op.createHealthKey(store, url); d = deps(); ok("nouvelle clé : l'ancienne ne marche plus", (await post(d, yesterday)).status === 401 && (await post(d, yesterday, { authorization: `Bearer ${again.key}` })).status === 200);
  await op.cutConnection(store, { provider: "sante" }); ok("connexion coupée", (await post(d, yesterday, { authorization: `Bearer ${again.key}` })).status === 401);

  /* ─── API par jeton ─── */
  const port: CockpitPort = { store, facts: (window) => gatherFacts(src, { window }) }, now = new Date(), open = publicFacts(await port.facts());
  const privateKeys = (Object.keys(MEASURES) as MeasureKey[]).filter((k) => MEASURES[k].scope !== "agence");
  ok("sans autorisation : ni santé ni argent dans les faits", open.personal.ok && !open.personal.data.measures.some((m) => privateKeys.includes(m.key)) && open.personal.data.accounts.every((a) => a.kind === "pro") && open.personal.data.balances.every((x) => (open.personal as { data: { accounts: { id: string }[] } }).data.accounts.some((a) => a.id === x.account_id)) && !open.personal.data.read && !open.personal.data.connections.length && open.settings.prefs.monthly_spend === null && !open.settings.targets.verse);
  let rec = await cockpitRecord(port, measuresBody.parse({ mesures: [{ cle: "sommeil", valeur: 3 }, { cle: "recuperation", valeur: 58, jour: today }] }), now);
  ok("écrire reste possible, sans dire ce qui est déjà noté", rec.recues === 2 && !("deja_saisies_par_toi" in rec) && (await at("sommeil", today))?.value === 7.5 && (await at("recuperation", today))?.value === 58, rec);
  await refused("solde d'un compte inconnu : aucun nom cité", () => cockpitBalances(port, balancesBody.parse({ soldes: [{ compte: "Caché", montant: 1 }] }), now), /^(?!.*Livret).*Caché/);
  await refused("compte cité deux fois", () => cockpitBalances(port, balancesBody.parse({ soldes: [{ compte: "Livret (exemple)", montant: 1 }, { compte: "livret (exemple)", montant: 2 }] }), now), /deux fois/);
  await refused("mesure à venir", () => cockpitRecord(port, measuresBody.parse({ mesures: [{ cle: "pas", valeur: 3, jour: day(2) }] }), now), /à venir/);
  ok("champ en trop refusé", !measuresBody.safeParse({ mesures: [{ cle: "pas", valeur: 3, owner_id: OTHER }] }).success && !balancesBody.safeParse({ soldes: [{ compte: "x", montant: 1 }], source: "toi" }).success);
  await cockpitRead(port, readBody.parse({ texte: "Bonne nuit,\nhuit leads (essai)." }), now); ok("lecture du jour", (await store.personal({ since: today, today })).read?.body === "Bonne nuit,\nhuit leads (essai).");
  ok("lecture du jour : 1 200 signes", !readBody.safeParse({ texte: "a".repeat(1201) }).success && readBody.safeParse({ texte: "a".repeat(1200) }).success && !readBody.safeParse({ texte: " \n " }).success);
  await refused("sans Cockpit sur le serveur", () => cockpitView(undefined), /pas disponible/);
  let engine = true; try { (await import("../src/lib/cockpit/engine")).buildCockpit(await port.facts()); } catch (e) { engine = !/pas encore écrit/.test(String(e)); }
  if (engine) {
    const shut = JSON.stringify(await cockpitView(port)); ok("vue sans autorisation : l'agence, et où l'autoriser", /Cockpit › Connexions/.test(shut) && /"leads"/.test(shut) && !/"sommeil"|"fortune"|"verse"|"liberte"|Livret|Sommeil|"score"|phrase_du_jour|huit leads/.test(shut), shut.match(/.{40}("sommeil"|"fortune"|"verse"|"liberte"|Livret|Sommeil|"score"|phrase_du_jour|huit leads).{40}/)?.[0]);
    await store.savePrefs({ claude_private: true }); const wide = JSON.stringify(await cockpitView(port, "90")); ok("vue avec autorisation : tout", ["\"sommeil\"", "\"fortune\"", "Livret", "\"score\"", "huit leads"].every((x) => wide.includes(x)) && /"jours":90/.test(wide));
    ok("compte relié : la même règle que la trésorerie, avec ou sans autorisation", [shut, wide].every((x) => /"compte_relie":\{"nom":"Airwallex \(exemple\)","solde":\d/.test(x) && /"sans_facture":\{"virements":1,"montant":1440\}/.test(x)));
    ok("sans banque : pas de compte relié dans la réponse", !("compte_relie" in (await cockpitView({ store, facts: async () => { const x = await port.facts(); if (x.finance.ok) delete x.finance.data.bank; return x; } }))));
    ok("chaque chiffre dit quelque chose", ((await cockpitView(port)).chiffres).every((m) => m.dit.length > 3));
  } else { console.log("(la vue de l'API sera vérifiée quand engine.ts sera écrit)"); await store.savePrefs({ claude_private: true }); }
  rec = await cockpitRecord(port, measuresBody.parse({ mesures: [{ cle: "sommeil", valeur: 3 }] }), now); ok("autorisé : il sait ce que tu as saisi", rec.deja_saisies_par_toi?.[0].cle === "sommeil", rec);

  /* ─── La démo ─── */
  resetCockpitDemo(); const demo = new DemoCockpit(ME), { marketing: m, finance: f } = demoAgency(), p = await demo.personal({ since: "2015-01-01", today });
  const first = m.prospects.map((x) => dayOf(x.created_at)).sort()[0], signed = m.prospects.filter((x) => isSigned(x, m.stages));
  ok("six mois et plus, rien à venir sauf les rendez-vous", first <= day(-180) && !m.prospects.some((x) => dayOf(x.created_at) > today) && !p.measures.some((x) => x.day > today) && !p.balances.some((x) => x.day > today), first);
  ok("étiquetée fictive", p.accounts.every((a) => /exemple/.test(a.name)) && p.measures.every((x) => !x.account || /exemple/.test(x.account)) && f.sales.every((x) => /exemple/.test(x.contact_name ?? "")) && f.expenses.every((x) => /exemple/.test(x.supplier)));
  ok("compte relié : étiqueté, un solde par jour jusqu'à aujourd'hui, cohérent avec son résumé", /exemple/.test(f.bank!.label) && f.bank!.balances.at(-1)!.day === today && f.bank!.balances.every((x, i, l) => x.amount > 5000 && (!i || addDays(l[i - 1].day, 1) === x.day)) && f.bank!.summary.balance!.amount === f.bank!.balances.at(-1)!.amount, f.bank!.balances.slice(-3));
  ok("deux comptes Instagram, une dette, le compte de l'agence", new Set(p.measures.filter((x) => x.key === "ig_vues").map((x) => x.account)).size === 2 && p.accounts.some((a) => a.kind === "dette") && p.accounts.some((a) => a.kind === "pro"));
  ok("chaque vente a sa facture, une vente vient d'un rendez-vous tenu", signed.length === f.sales.length && f.ledger.views.filter((v) => v.invoice.prospect_id).length === signed.length && signed.every((x) => m.appointments.some((a) => a.prospect_id === x.id && a.result === "present")), [signed.length, f.sales.length]);
  const R = { from: day(-29), to: today }, cash = collected(f.ledger, R).ht, res = cashResult(f.ledger, f.expenses, R, f.prefs), due = outstanding(f.ledger), leads = (a: number, z: number) => m.prospects.filter((x) => dayOf(x.created_at) >= day(a) && dayOf(x.created_at) <= day(z)).length;
  ok("l'agence gagne de l'argent, un client est en retard", cash > 4000 && res.result > 0 && due.late > 0, [cash, res.result, due]);
  ok("les leads baissent depuis un mois", leads(-29, 0) < 0.7 * leads(-59, -30), [leads(-29, 0), leads(-59, -30), leads(-89, -60)]);
  // Un vrai lien : semaines à plus de 7 h de sommeil, contre les autres.
  const week = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7)), weeks = [...new Set(p.measures.filter((x) => x.key === "sommeil").map((x) => week(x.day)))].filter((x) => x < week(today));
  const rows = weeks.map((x) => { const nights = p.measures.filter((y) => y.key === "sommeil" && week(y.day) === x), held = m.appointments.filter((a) => a.result === "present" && week(dayOf(a.starts_at)) === x).length; return { sleep: nights.reduce((a, y) => a + y.value, 0) / nights.length, held }; }), mean = (l: number[]) => l.reduce((a, x) => a + x, 0) / l.length;
  const high = mean(rows.filter((x) => x.sleep >= 7).map((x) => x.held)), low = mean(rows.filter((x) => x.sleep < 7).map((x) => x.held));
  ok("le sommeil va avec les rendez-vous tenus", rows.length >= 20 && high > 1.2 * low, [rows.length, high, low]);
  ok("le point du matin reste à faire aujourd'hui", !p.measures.some((x) => x.key === "energie" && x.day === today));
  for (let i = 0; i < 7; i++) { // Quel que soit le jour de la semaine où l'on ouvre la démo.
    const s = cockpitSeed(new Date(Date.UTC(2026, 11, 25 + i, 9))), x = addDays("2026-12-25", i), o = outstanding(s.finance.ledger), count = (a: number, z: number) => s.marketing.prospects.filter((l) => dayOf(l.created_at) >= addDays(x, a) && dayOf(l.created_at) <= addDays(x, z)).length;
    ok(`démo du ${x} : un retard, une facture à venir, moins de leads`, o.late > 0 && o.due > o.late && count(-29, 0) < 0.7 * count(-59, -30) && s.finance.bank!.balances.at(-1)!.day === x, [o, count(-29, 0), count(-59, -30)]);
  }
  ok("même démo à chaque chargement", JSON.stringify(demoAgency().marketing.insights.slice(0, 5)) === JSON.stringify((resetCockpitDemo(), demoAgency()).marketing.insights.slice(0, 5)));
  ok("tous les chiffres du catalogue ont une donnée possible", Object.keys(METRICS).length === 24);

  console.log(`${pass} vérifications passées, ${fail} en échec`);
  if (fail) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
