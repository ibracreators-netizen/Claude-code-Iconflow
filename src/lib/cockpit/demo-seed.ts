/**
 * Données d'essai du Cockpit : six mois inventés, qui se tiennent d'un bout à l'autre. Elles ne servent que sans base reliée,
 * et chaque nom porte « (exemple) » ou « .exemple ». Tout est calculé à partir d'aujourd'hui, toujours de la même façon.
 *
 * La santé est celle d'un iPhone seul, sans montre : les pas arrivent tout seuls, le sommeil et l'énergie se notent le matin.
 * L'histoire : les semaines où il dort bien, il tient plus de rendez-vous et signe plus (le lien santé et ventes est dans les
 * données, pas dans l'écran). Depuis un mois, les leads tombent de moitié alors que la pub coûte autant,
 * et un client paie en retard. Depuis quatre mois, les clients paient sur le compte relié (Airwallex) : il se lit tout seul, l'ancien
 * compte de l'agence se vide doucement, et un virement attend encore sa facture.
 */
import { buildLedger, addDays, addMonths, dayOf, daysBetween } from "@/lib/finance/calc";
import { round2 } from "@/lib/data/money";
import { DEFAULT_PREFS, type Expense, type ExpenseCategory, type FinanceInvoice, type Payment, type Sale } from "@/lib/finance/types";
import type { WhopSummary } from "@/lib/finance/whop-bank";
import type { AdInsight, FactAppointment, FactProspect } from "@/lib/marketing/funnel";
import { DEFAULT_STAGES } from "@/lib/marketing/crm";
import type { Stage } from "@/lib/marketing/types";
import type { Account, Balance, BankFacts, CockpitSettings, Connection, FinanceFacts, MarketingFacts, Measure, MeasureKey } from "./types";

/** Suite de nombres « au hasard » toujours identique : la démo ne change pas d'un chargement à l'autre. */
function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const WEEKS = 28;
/** Sommeil moyen de chaque semaine, de la plus ancienne à celle en cours : de bonnes et de mauvaises semaines, sans ordre. */
const SLEEP = [7.2, 6.1, 7.6, 7.4, 5.9, 6.3, 7.7, 6.0, 7.3, 7.5, 6.2, 5.8, 7.1, 7.8, 6.4, 7.4, 6.0, 7.6, 5.9, 7.2, 6.3, 7.5, 7.7, 6.1, 6.2, 7.3, 6.4, 6.8];
/** Leads par semaine : une dizaine, puis une baisse nette sur les quatre dernières. */
const LEADS = [9, 10, 11, 9, 10, 12, 10, 9, 11, 10, 12, 11, 10, 9, 11, 12, 10, 11, 12, 10, 11, 10, 12, 11, 5, 6, 5, 5];
const good = (w: number) => SLEEP[w] >= 7;

export interface CockpitSeed {
  marketing: MarketingFacts; finance: FinanceFacts;
  measures: Measure[]; accounts: Account[]; balances: Balance[]; settings: CockpitSettings; connections: Connection[];
}

export function cockpitSeed(now = new Date()): CockpitSeed {
  const today = dayOf(now), roll = dice(20261225), pick = (min: number, max: number) => min + Math.floor(roll() * (max - min + 1)), about = (v: number, spread: number) => v + (roll() - 0.5) * 2 * spread;
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7)), start = addDays(monday, -7 * (WEEKS - 1)), D = (n: number) => addDays(today, n);
  const at = (day: string, hour: number, minute = 0) => `${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00.000Z`, past = (iso: string) => iso <= now.toISOString();

  /* ─── Marketing : leads, rendez-vous, ventes, publicité ─── */
  const stages: Stage[] = DEFAULT_STAGES.map((s, i) => ({ ...s, id: `ck-etape-${i}`, is_system: true, active: true })), byKind = (k: Stage["kind"]) => stages.find((s) => s.kind === k)!.id, booked = stages.find((s) => s.key === "audit_reserve")?.id ?? stages[1].id;
  const prospects: FactProspect[] = [], appointments: FactAppointment[] = [], insights: AdInsight[] = [], signed: { id: string; name: string; amount: number; at: string }[] = [];
  let n = 0;
  for (let w = 0; w < WEEKS; w++) {
    const from = addDays(start, 7 * w), ok = good(w);
    // Une bonne semaine : 5 ou 6 rendez-vous, presque tous tenus. Une mauvaise : 3 ou 4, avec des absents.
    const meetings = ok ? pick(5, 6) : pick(3, 4), held = ok ? meetings - pick(0, 1) : Math.max(1, meetings - pick(1, 2)), wins = ok ? pick(1, 2) + (held > 5 ? 1 : 0) : pick(0, 1);
    for (let j = 0; j < Math.max(LEADS[w], meetings); j++) {
      const has = j < meetings, day = addDays(from, has ? Math.min(4, j) : pick(0, 6)), meet = at(day, 9 + (j % 7), 30), created = at(addDays(day, has ? -pick(1, 3) : 0), 7 + (j % 9), pick(0, 59));
      if (!past(created)) continue;
      const done = has && past(meet), shown = done && j < held, sale = done && j < wins, closed = at(addDays(day, pick(0, 1)), 17), won = sale && past(closed), id = `ck-lead-${++n}`, amount = [1500, 1500, 2400, 1900][pick(0, 3)];
      prospects.push({
        id, created_at: created, opted_in_at: created, source: j % 5 === 0 ? "Recommandation" : "FORM OPT-IN FUNNEL", site: null, landing_page: null, utm: j % 5 === 0 ? null : { utm_campaign: "Creative Sprint (exemple)" },
        stage_id: won ? byKind("gagne") : shown && j % 3 === 2 ? byKind("perdu") : has ? booked : stages[0].id, stage_changed_at: won ? closed : created, call_result: null, outcome: won ? "signe" : shown && j % 3 === 2 ? "non_signe" : null,
        signed_amount: won ? amount : null, value: won ? amount : null, setter_id: null, closer_id: null,
      });
      if (has) appointments.push({ id: `ck-rdv-${n}`, prospect_id: id, starts_at: meet, created_at: created, status: "confirme", result: done ? (shown ? "present" : "absent") : "a_venir", source: "manuel", setter_id: null, closer_id: null });
      if (won) signed.push({ id, name: `Client ${String(signed.length + 1).padStart(2, "0")} (exemple)`, amount, at: closed });
    }
  }
  for (let d = start; d <= today; d = addDays(d, 1)) insights.push({ day: d, campaign_id: "ck-campagne", campaign_name: "Creative Sprint (exemple)", spend: round2(about(38, 7)), impressions: pick(3200, 5200), clicks: pick(45, 95) });
  // Trois rendez-vous aujourd'hui et demain : la phrase du jour peut relier la forme et l'agenda.
  const waiting = prospects.filter((p) => p.stage_id === stages[0].id).slice(-3);
  waiting.forEach((p, i) => { p.stage_id = booked; appointments.push({ id: `ck-rdv-a-venir-${i}`, prospect_id: p.id, starts_at: at(D(i === 2 ? 1 : 0), 20 + i % 2), created_at: p.created_at, status: "confirme", result: "a_venir", source: "manuel", setter_id: null, closer_id: null }); });

  /* ─── Finance : une facture par vente, des paiements, des dépenses ─── */
  const invoices: FinanceInvoice[] = [], payments: Payment[] = [], expenses: Expense[] = [], sales: Sale[] = [];
  signed.sort((a, b) => a.at.localeCompare(b.at)).forEach((s, i) => {
    const day = s.at.slice(0, 10), number = `F-EXEMPLE-${String(i + 1).padStart(3, "0")}`, ttc = round2(s.amount * 1.2), late = i === signed.length - 6, paidOn = addDays(day, late ? 999 : pick(4, 19));
    sales.push({ prospect_id: s.id, contact_name: s.name, company: s.name, email: null, amount_ht: s.amount, signed_at: s.at, closer_id: null, closer_name: null, setter_name: null, client_id: null, client_name: null, client_status: null });
    invoices.push({
      id: `ck-facture-${i}`, number, type: "facture", client_id: "ck-client", status: paidOn <= today ? "payee" : "envoyee", issue_date: day, due_date: addDays(day, 14), lines: [{ id: `ck-ligne-${i}`, label: "Creative Sprint (exemple)", qty: 1, unit_price: s.amount, vat_pct: 20 }],
      notes: null, paid_at: paidOn <= today ? at(paidOn, 9) : null, created_by: null, created_at: s.at, updated_at: s.at, prospect_id: s.id, origin_id: null, paid_from_payments: true,
    });
    if (paidOn <= today) payments.push({ id: `ck-paiement-${i}`, invoice_id: `ck-facture-${i}`, amount: ttc, paid_on: paidOn, method: "virement", reference: null, note: null, created_by: null, created_at: at(paidOn, 9) });
  });
  // Un forfait envoyé il y a quatre jours, pas encore dû : tout ce qu'on attend n'est pas en retard.
  invoices.push({
    id: "ck-facture-forfait", number: "F-EXEMPLE-FORFAIT", type: "facture", client_id: "ck-client", status: "envoyee", issue_date: D(-4), due_date: D(10), lines: [{ id: "ck-ligne-forfait", label: "Forfait mensuel (exemple)", qty: 1, unit_price: 1800, vat_pct: 20 }],
    notes: null, paid_at: null, created_by: null, created_at: at(D(-4), 9), updated_at: at(D(-4), 9), prospect_id: null, origin_id: null, paid_from_payments: false,
  });
  const firstMonth = `${addMonths(today, -7).slice(0, 7)}-01`;
  const cost = (day: string, supplier: string, category: ExpenseCategory, ht: number, tva: number) => {
    if (day > today) return;
    expenses.push({ id: `ck-depense-${expenses.length}`, supplier: `${supplier} (exemple)`, label: null, category, expense_date: day, due_date: null, amount_ht: ht, vat_amount: tva, amount_ttc: round2(ht + tva), reverse_charge: false, status: "payee", paid_on: day, method: "carte", recurrence: "mensuelle", receipt_path: null, receipt_name: null, client_id: null, note: null, created_by: null, created_at: at(day, 8), updated_at: at(day, 8) });
  };
  for (let m = 0; m < 8; m++) {
    const on = (d: number) => addDays(addMonths(firstMonth, m), d - 1), month = on(1).slice(0, 7);
    cost(on(3), "Bureau partagé", "loyer", 620, 124); cost(on(5), "Logiciels", "logiciels", round2(about(240, 20)), 0); cost(on(12), "Monteur indépendant", "sous_traitance", 100 * pick(12, 16), 0); cost(on(20), "Closer indépendant", "commissions", 100 * pick(5, 9), 0);
    const spend = round2(insights.filter((i) => i.day.startsWith(month)).reduce((a, i) => a + i.spend, 0)); if (spend) cost(on(28), "Régie publicitaire", "publicite", spend, 0);
  }

  /* ─── Santé, Instagram, versements ─── */
  const measures: Measure[] = [], put = (key: MeasureKey, day: string, value: number, source: Measure["source"], account = "") => { measures.push({ key, account, day, value, source, updated_at: at(day, 6, 30) }); };
  const ACCOUNTS_IG = [{ name: "@agence.exemple", views: 5200, base: 8400, grow: 24 }, { name: "@fondateur.exemple", views: 2900, base: 3100, grow: 11 }];
  for (let w = 0, i = 0; w < WEEKS; w++) for (let k = 0; k < 7; k++, i++) {
    const day = addDays(start, i); if (day > today) break;
    const s = SLEEP[w], sleep = Math.round(about(s, 0.55) * 100) / 100, form = (s - 5.8) / 2;
    put("pas", day, Math.round(about(6600, 2600)), "sante");
    // Le point du matin d'aujourd'hui reste à faire, et celui d'avant-hier a été oublié.
    if (day === D(-2) || day >= today) { roll(); roll(); } else if (roll() > 0.08) put("sommeil", day, Math.round(sleep * 6) / 6, "toi");
    if (day < D(-2) && roll() > 0.2 || day === D(-1)) put("energie", day, Math.min(5, Math.max(1, Math.round(about(2.4 + form * 2, 0.7)))), "toi");
    if (day < today) for (const a of ACCOUNTS_IG) { put("ig_vues", day, Math.round(about(a.views * (w > WEEKS - 5 ? 1.15 : 1), a.views * 0.35)), "claude", a.name); if (k === 0 || day === D(-1)) put("ig_abonnes", day, Math.round(a.base + a.grow * i * 0.5 + pick(0, 9)), "claude", a.name); }
  }
  for (let m = 0; m < 8; m++) { const day = addDays(addMonths(firstMonth, m), 6); if (day <= today) put("verse", day, [2500, 2500, 3000, 2500, 3000, 3000, 2500, 2800][m], "toi"); }

  /* ─── Comptes et soldes : un relevé par mois, le dernier il y a deux jours ─── */
  const LINKED = 3, till = (m: number) => 9800 + m * 620 + (m % 3) * 900;
  const kinds: [string, Account["kind"], (m: number) => number][] = [
    ["Compte de l'agence (exemple)", "pro", (m) => (m < LINKED ? till(m) : 2600 - (m - LINKED) * 200)], ["Compte courant (exemple)", "courant", (m) => 1650 + (m % 3) * 420],
    ["Livret (exemple)", "epargne", (m) => 5200 + m * 480], ["PEA (exemple)", "placement", (m) => 7400 + m * 310 + (m % 2) * 260], ["Crypto (exemple)", "crypto", (m) => 1900 + [0, 340, -120, 410, 280, -60, 520, 390][m]],
    ["Prêt étudiant (exemple)", "dette", (m) => 9600 - m * 210],
  ];
  const opened = at(addMonths(today, -7), 9), accounts: Account[] = kinds.map(([name, kind], i) => ({ id: `c0c0c0c0-0000-4000-8000-00000000000${i + 1}`, name, kind, position: i + 1, closed_on: null, created_at: opened, updated_at: opened }));
  const balances: Balance[] = accounts.flatMap((a, i) => Array.from({ length: 8 }, (_, m) => { const day = addMonths(D(-2), m - 7); return { account_id: a.id, day, amount: kinds[i][2](m), source: "toi" as const, updated_at: at(day, 18) }; }));

  // Le compte relié : un solde par jour depuis le premier relevé, d'un relevé de l'ancien compte au suivant.
  const linked: BankFacts["balances"] = [], step = (m: number) => addMonths(D(-2), m - 7);
  for (let m = LINKED; m < 8; m++) for (let d = step(m), i = 0, days = daysBetween(d, step(m + 1)); d < step(m + 1) && d <= today; d = addDays(d, 1), i++) linked.push({ day: d, amount: round2(till(m) + ((m < 7 ? till(m + 1) - till(m) : 900) * i) / days - kinds[0][2](m)) });
  const bank: BankFacts = { label: "Airwallex (exemple)", balances: linked, summary: { provider: "airwallex", label: "Airwallex (exemple)", balance: linked.at(-1)!, others: [{ currency: "USD", amount: 320 }], waiting: { count: 1, amount: 1440, oldest: D(-1) }, own: { count: 0, amount: 0 }, foreign: 0, taken: 0, changed: 0, unread: 0, readAt: new Date(now.getTime() - 4 * 60_000).toISOString(), error: null } };
  const whop: WhopSummary = { month: { count: 3, amount: 3950, fee: 115.45, unknown: 0, net: 3834.55, others: [] }, waiting: { count: 2, amount: 2450 }, foreign: 0, taken: 0, changed: 0, dispute: 0, readAt: new Date(now.getTime() - 4 * 60_000).toISOString(), error: null };

  return {
    marketing: { prospects, appointments, stages, insights }, finance: { ledger: buildLedger(invoices, payments, today), expenses, sales, prefs: DEFAULT_PREFS, bank, whop }, measures, accounts, balances,
    settings: { targets: { leads: 60, encaisse: 12000, verse: 3500 }, prefs: { off: [], accounts_off: [], monthly_spend: 2200, claude_private: false } },
    connections: [{ provider: "sante", account: "pas", expires_at: null, last_sync_at: past(at(today, 6, 30)) ? at(today, 6, 30) : now.toISOString(), last_error: null, created_at: opened }],
  };
}
