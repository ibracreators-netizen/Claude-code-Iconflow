/**
 * Rassembler les faits du Cockpit : Marketing, Finance et la partie personnelle, lus en même temps, chacun dans sa `Part` (une
 * panne à un endroit n'éteint pas les autres). Sans dépendance serveur : la page (load.ts), l'API par jeton et les
 * vérifications y passent toutes, chacune avec ses propres accès.
 */
import { bankSummary, looksOwn } from "@/lib/finance/bank";
import type { Bank } from "@/lib/finance/bank-types";
import { payoutsAmong, whopSummary, type WhopBank } from "@/lib/finance/whop-bank";
import { addDays, buildLedger, dayOf } from "@/lib/finance/calc";
import { financeError } from "@/lib/finance/errors";
import type { FinanceStore } from "@/lib/finance/store";
import { FINANCE_MIGRATION, type Sale } from "@/lib/finance/types";
import { isSigned, listStages } from "@/lib/marketing/crm";
import type { Db } from "@/lib/marketing/db";
import type { AdInsight, FactAppointment, FactProspect } from "@/lib/marketing/funnel";
import { cockpitMessage, isNextSignal, isOldBase } from "./errors";
import type { CockpitStore } from "./store";
import { DEFAULT_COCKPIT_PREFS, MEASURES, type CockpitFacts, type CockpitSettings, type FinanceFacts, type MarketingFacts, type Part, type PersonalFacts, type WindowKey } from "./types";

export interface FactSources { marketing: () => Promise<MarketingFacts>; finance: (today: string) => Promise<FinanceFacts>; store: CockpitStore }

const LIMIT_MS = 15_000;
/** Une source qui ne répond pas ne retient pas les autres. */
function inTime<T>(work: Promise<T>, ms = LIMIT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("timeout")), ms); })]).finally(() => clearTimeout(timer));
}
/** Lecture d'une source : ses données, ou la phrase qui dit pourquoi elle manque. Une redirection de Next.js repart telle quelle. */
export async function part<T>(read: () => Promise<T>, say: (e: unknown) => string): Promise<Part<T>> {
  try { return { ok: true, data: await inTime(read()) }; }
  catch (e) { if (isNextSignal(e)) throw e; return { ok: false, message: say(e) }; }
}
const codeOf = (e: unknown) => String((e as { code?: unknown })?.code ?? "");
export function marketingMessage(e: unknown): string {
  const code = codeOf(e), text = String((e as { message?: unknown })?.message ?? "");
  if (isOldBase(code) || /schema cache|does not exist/i.test(text)) return "La base de Marketing n'est pas à jour : ses migrations restent à passer dans Supabase.";
  console.error(`[cockpit] Marketing illisible (${code || (e instanceof Error ? e.name : "inconnue")})`);
  return "Marketing ne répond pas pour le moment. Recharge la page dans un instant.";
}
export function financeMessage(e: unknown): string {
  const code = codeOf(e);
  if (isOldBase(code)) return `La base de Finance n'est pas à jour : exécute ${FINANCE_MIGRATION} dans Supabase.`;
  // Un message de la base est en anglais : financeError le remplace, ou rend une phrase de Finance.
  const known = financeError(e) as { message?: string } | null;
  return known !== e && known?.message ? known.message : "Finance ne répond pas pour le moment. Recharge la page dans un instant.";
}

/* ─── Fenêtre ──────────────────────────────────────────────────────────── */

const minDay = (days: (string | null | undefined)[]) => days.reduce<string | null>((a, d) => (d && (!a || d < a) ? d : a), null);
/** Premier jour connu de chaque source de l'agence : premier lead, première facture émise ou premier paiement, première mesure. */
export function firstDays(f: Pick<CockpitFacts, "marketing" | "finance" | "personal">): string[] {
  const m = f.marketing.ok ? f.marketing.data : null, ledger = f.finance.ok ? f.finance.data.ledger : null, p = f.personal.ok ? f.personal.data : null;
  return [
    m && minDay(m.prospects.map((x) => dayOf(x.created_at))),
    ledger && minDay([...ledger.views.filter((v) => v.invoice.type === "facture" && v.invoice.status !== "brouillon" && v.invoice.status !== "annulee").map((v) => v.invoice.issue_date), ...ledger.receipts.map((r) => r.paid_on)]),
    p && minDay(p.measures.filter((x) => MEASURES[x.key].scope === "agence").map((x) => x.day)),
  ].filter((d): d is string => !!d);
}
/**
 * Fenêtre d'ouverture : 30 jours dès qu'un chiffre de l'agence a déjà une normale à 30 jours, sinon 7. Une période
 * précédente ne compte que si la source existait à son premier jour : il faut donc 60 jours de recul, aujourd'hui compris.
 */
export const openingWindow = (today: string, f: Pick<CockpitFacts, "marketing" | "finance" | "personal">): WindowKey => (firstDays(f).some((d) => d <= addDays(today, -59)) ? "30" : "7");

/** Jours de mesures à lire : les douze périodes des courbes, et au moins les 26 semaines des liens santé et business. */
export const daysToRead = (window?: WindowKey): number => Math.max(7 * 27, Number(window ?? "30") * 12) + 7;

export async function gatherFacts(src: FactSources, opts: { window?: WindowKey; now?: Date } = {}): Promise<CockpitFacts> {
  const now = opts.now ?? new Date(), today = dayOf(now);
  const [marketing, finance, mine] = await Promise.all([
    part(src.marketing, marketingMessage), part(() => src.finance(today), financeMessage),
    // Réglages et mesures ensemble : sans les réglages (comptes à ignorer, chiffres à ne pas compter), les scores seraient faux.
    part(async () => { const [settings, personal] = await Promise.all([src.store.settings(), src.store.personal({ since: addDays(today, -daysToRead(opts.window)), today })]); return { settings, personal }; }, cockpitMessage),
  ]);
  const personal: Part<PersonalFacts> = mine.ok ? { ok: true, data: mine.data.personal } : mine;
  const settings: CockpitSettings = mine.ok ? mine.data.settings : { targets: {}, prefs: structuredClone(DEFAULT_COCKPIT_PREFS) };
  return { today, now: now.toISOString(), window: opts.window ?? openingWindow(today, { marketing, finance, personal }), marketing, finance, personal, settings };
}

/* ─── Lire Finance et Marketing ────────────────────────────────────────── */

/** La banque reliée, telle que Finance la lit. Une panne ici ne retire pas le reste de Finance : elle se dit (`down`). Migration absente ou rien de relié : rien ne change. */
async function readBank(store: Pick<FinanceStore, "bank">): Promise<Bank | "down" | null> {
  try { return await inTime(store.bank(), LIMIT_MS / 2); } catch (e) { if (isNextSignal(e)) throw e; return isOldBase(codeOf(e)) ? null : "down"; }
}
/** Whop, tel que Finance le lit : des totaux, ni client ni produit. En panne, il se tait : factures et paiements, eux, sont là. */
async function readWhop(store: Pick<FinanceStore, "whop">): Promise<WhopBank | null> { try { return await inTime(store.whop(), LIMIT_MS / 2); } catch (e) { if (isNextSignal(e)) throw e; return null; } }
/** Le compte relié, sans payeur ni libellé : le Cockpit n'a besoin que des soldes et du compte de ce qui attend. */
function bankFacts(bank: Bank | "down" | null, today: string, isOwn: Parameters<typeof bankSummary>[2]): Pick<FinanceFacts, "bank" | "bank_down"> {
  if (bank === "down") return { bank_down: true };
  const summary = bank && bankSummary(bank, today, isOwn);
  return summary ? { bank: { label: summary.label, balances: bank.balances.filter((x) => x.currency === "EUR").map(({ day, amount }) => ({ day, amount })), summary } } : {};
}
/** `sales` : avec la clé service, finance_sales() ne rend rien (elle lit les droits de la session) ; l'API donne sa propre lecture. */
export async function financeFacts(store: FinanceStore, today: string, sales: () => Promise<Sale[]> = () => store.sales()): Promise<FinanceFacts> {
  const [invoices, payments, expenses, signed, settings, bank, whop, members] = await Promise.all([store.invoices(), store.payments(), store.expenses(), sales(), store.settings(), readBank(store), readWhop(store), names(store)]), ledger = buildLedger(invoices, payments, today);
  const sold = whop && whopSummary(whop, today);
  // Les mêmes noms que dans Finance : un virement de l'agence à elle-même n'attend pas de facture.
  const owners = [settings.issuer?.legal_name, store.session?.profile.display_name, ...members].flatMap((n) => n?.trim() || []);
  return { ledger, expenses, sales: signed, prefs: settings.prefs, ...bankFacts(bank, today, (m) => looksOwn(m, { ledger, owners, isPayout: payoutsAmong(whop).sure })), ...(sold ? { whop: sold } : whop ? { whop_off: true } : {}) };
}
/** L'équipe, pour reconnaître un virement de l'agence à elle-même. Illisible : on s'en passe. */
async function names(store: FinanceStore): Promise<string[]> { try { return (await store.members()).map((m) => m.display_name); } catch (e) { if (isNextSignal(e)) throw e; return []; } }

const PROSPECT = "id,created_at,opted_in_at,source,site,landing_page,utm,stage_id,stage_changed_at,call_result,outcome,signed_amount,value,setter_id,closer_id";
const APPOINTMENT = "id,prospect_id,starts_at,created_at,status,result,source,setter_id,closer_id";
const euros = (v: unknown): number | null => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
/**
 * Marketing par les tables, pour l'API par jeton : les fonctions réduites de la base (0022) demandent une session. Mêmes
 * colonnes qu'elles : ni nom, ni e-mail, ni téléphone.
 */
export async function marketingFromTables(db: Db): Promise<MarketingFacts> {
  const [prospects, appointments, stages, insights] = await Promise.all([
    db.list<FactProspect>("marketing_prospects", { columns: PROSPECT }), db.list<FactAppointment>("marketing_appointments", { columns: APPOINTMENT }), listStages(db, { includeInactive: true }),
    db.list<AdInsight>("marketing_ad_insights", { columns: "id,day,campaign_id,campaign_name,spend,impressions,clicks", order: ["day", "asc"] }).catch((e) => { if (isOldBase(codeOf(e))) return [] as AdInsight[]; throw e; }),
  ]);
  return {
    prospects: prospects.map((p) => ({ ...p, landing_page: (p.landing_page ?? "").split("?")[0] || null, signed_amount: euros(p.signed_amount), value: euros(p.value) })), appointments, stages,
    insights: insights.map((i) => ({ day: i.day, campaign_id: i.campaign_id, campaign_name: i.campaign_name ?? null, spend: Number(i.spend) || 0, impressions: Number(i.impressions) || 0, clicks: Number(i.clicks) || 0 })),
  };
}
/** Ventes signées par les tables : même règle et mêmes dates que finance_sales() (0030), sans nom ni e-mail. */
export async function salesFromTables(db: Db): Promise<Sale[]> {
  type P = Pick<FactProspect, "id" | "stage_id" | "stage_changed_at" | "outcome" | "signed_amount" | "closer_id" | "created_at"> & { updated_at: string };
  const optional = <T,>(work: Promise<T[]>) => work.catch((e) => { if (isOldBase(codeOf(e))) return [] as T[]; throw e; });
  const [stages, all, links] = await Promise.all([
    listStages(db, { includeInactive: true }), db.list<P>("marketing_prospects", { columns: "id,stage_id,stage_changed_at,outcome,signed_amount,closer_id,created_at,updated_at" }),
    optional(db.list<{ prospect_id: string; client_id: string | null; created_at: string }>("marketing_client_proposals", { columns: "id,prospect_id,client_id,created_at" })),
  ]);
  const signed = all.filter((p) => isSigned(p, stages)), won = new Set(stages.filter((s) => s.kind === "gagne").map((s) => s.id)), link = new Map(links.map((l) => [l.prospect_id, l]));
  const open = signed.filter((p) => !(p.stage_id && won.has(p.stage_id) && p.stage_changed_at)), run = new Map<string, string>();
  for (let i = 0; i < open.length; i += 100) for (const r of await optional(db.list<{ dedupe_key: string; created_at: string }>("marketing_automation_runs", { columns: "id,dedupe_key,created_at", where: [["in", "dedupe_key", open.slice(i, i + 100).map((p) => `signed:${p.id}`)]] }))) run.set(r.dedupe_key, r.created_at);
  return signed.map((p) => ({
    prospect_id: p.id, contact_name: null, company: null, email: null, amount_ht: euros(p.signed_amount), signed_at: (p.stage_id && won.has(p.stage_id) ? p.stage_changed_at : null) ?? run.get(`signed:${p.id}`) ?? link.get(p.id)?.created_at ?? p.updated_at,
    closer_id: p.closer_id ?? null, closer_name: null, setter_name: null, client_id: link.get(p.id)?.client_id ?? null, client_name: null, client_status: null,
  })).sort((a, b) => b.signed_at.localeCompare(a.signed_at) || a.prospect_id.localeCompare(b.prospect_id));
}
