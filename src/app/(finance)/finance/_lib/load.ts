import "server-only";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { StoreError } from "@/lib/data/store";
import { canRead } from "@/lib/finance/access";
import { bankSummary, looksOwn, suggest } from "@/lib/finance/bank";
import { bankConfigured, bankKeyless } from "@/lib/finance/bank-server";
import type { Bank, BankSummary, Movement, Suggestion } from "@/lib/finance/bank-types";
import { buildLedger, dayOf, type Ledger } from "@/lib/finance/calc";
import { FINANCE_ERRORS, financeError } from "@/lib/finance/errors";
import type { FinanceStore } from "@/lib/finance/store";
import type { ClientBilling, Expense, FinanceClient, FinanceSettings, Sale } from "@/lib/finance/types";
import { payoutsAmong, whopSummary, type WhopBank, type WhopSummary } from "@/lib/finance/whop-bank";
import { whopConfigured } from "@/lib/finance/whop-server";
import type { Part } from "./part";

/** Le compte bancaire relié. `shown` : il y a de quoi en parler (clé en place, ou virements déjà lus) ; sinon les pages n'en disent rien. */
export interface BankView {
  /** null : la base attend sa mise à jour (0032), ou le compte n'a pas le droit de lire la banque. */
  bank: Bank | null; summary: BankSummary | null;
  /** Les deux variables sont posées chez l'hébergeur. */
  configured: boolean; shown: boolean;
  /** Il manque la clé service du serveur : aucun relevé ne viendra. */
  keyless: boolean;
}

/** Whop. `configured` : une clé est posée. `bank` : ses ventes, null si le compte ne peut pas les lire. */
export interface WhopView { bank: WhopBank | null; summary: WhopSummary | null; configured: boolean }

/** Ce qu'une page peut demander. `pieces` : factures, devis, avoirs et paiements, déjà calculés (buildLedger). */
export interface FinanceParts {
  pieces: Ledger;
  sales: Sale[];
  expenses: Expense[];
  clients: FinanceClient[];
  settings: FinanceSettings;
  billing: ClientBilling[];
  members: { id: string; display_name: string }[];
  bank: BankView;
  whop: WhopView;
}

/** Aujourd'hui à Paris, le même pour toute la page : un calcul fait à minuit ne mélange pas deux jours. */
export const parisToday = cache((): string => dayOf(new Date()));

async function read<T>(allowed: boolean, run: () => Promise<T>): Promise<Part<T>> {
  if (!allowed) return { ok: false, forbidden: true, message: FINANCE_ERRORS.forbidden_module };
  try { return { ok: true, data: await run() }; }
  catch (e) {
    unstable_rethrow(e); // une redirection de Next.js n'est pas une panne
    const shown = financeError(e);
    if (shown !== e || e instanceof StoreError) return { ok: false, forbidden: false, message: (shown as Error).message };
    console.error("[finance] lecture impossible", e);
    return { ok: false, forbidden: false, message: "Ces données n'ont pas pu être lues. Réessaie dans un instant." };
  }
}

/** Une lecture par partie et par requête : le cadre, la page et ses blocs peuvent demander la même chose sans relire la base. */
const READ: { [K in keyof FinanceParts]: (store: FinanceStore) => Promise<Part<FinanceParts[K]>> } = {
  pieces: cache((s: FinanceStore) => read(canRead(s.session.profile, "factures") && canRead(s.session.profile, "paiements"), async () => {
    const [invoices, payments] = await Promise.all([s.invoices(), s.payments()]);
    return buildLedger(invoices, payments, parisToday());
  })),
  sales: cache((s: FinanceStore) => read(canRead(s.session.profile, "ventes"), () => s.sales())),
  expenses: cache((s: FinanceStore) => read(canRead(s.session.profile, "depenses"), () => s.expenses())),
  clients: cache((s: FinanceStore) => read(true, () => s.clients())),
  settings: cache((s: FinanceStore) => read(true, () => s.settings())),
  billing: cache((s: FinanceStore) => read(canRead(s.session.profile, "coordonnees"), () => s.billing())),
  members: cache((s: FinanceStore) => read(true, () => s.members())),
  bank: cache((s: FinanceStore) => read(true, async () => {
    const bank = await s.bank();
    const configured = s.session.demo || bankConfigured(); // la démo montre une banque reliée
    return { bank, configured, keyless: !s.session.demo && bankKeyless(), summary: bank && bankSummary(bank, parisToday()), shown: !!bank && (configured || bank.movements.length > 0 || bank.balances.length > 0) };
  })),
  whop: cache((s: FinanceStore) => read(true, async () => { const bank = await s.whop(); return { bank, summary: bank && whopSummary(bank, parisToday()), configured: s.session.demo || whopConfigured() }; })),
};

type Who = { settings: Part<FinanceSettings>; members: Part<{ id: string; display_name: string }[]> };
/** Les noms qui désignent l'agence : l'émetteur des factures et son équipe. */
const ownersOf = ({ settings, members }: Who): string[] => [settings.ok ? settings.data.issuer.legal_name : "", ...(members.ok ? members.data.map((m) => m.display_name) : [])].filter((n) => n.trim());
/** Les virements que l'agence s'est faits à elle-même, d'après ces noms. Sans les factures, seulement ceux qu'elle a tirés elle-même. */
export function ownTransfers(pieces: Part<Ledger>, who: Who, whop?: Part<WhopView>): (m: Movement) => boolean {
  if (!pieces.ok) return (m) => m.own === true;
  const input = { ledger: pieces.data, owners: ownersOf(who), isPayout: payoutsAmong(whop?.ok ? whop.data.bank : null).sure }; return (m) => looksOwn(m, input);
}
/** Ce virement rangé est-il un versement de Whop ? Pour l'appeler par son nom. */
export function payoutLabel(whop: Part<WhopView>, movements: readonly Movement[]): (m: Movement) => boolean { const { sure, same } = payoutsAmong(whop.ok ? whop.data.bank : null, movements); return (m) => sure(m) || same(m) !== null; }
/** Ce que l'application propose pour chaque virement, ou pour chaque vente Whop. Les deux sont lus ensemble : un paiement déjà rattaché d'un côté n'est plus à relier de l'autre. */
export function proposer(bank: Bank | null, ledger: Ledger, who: Who & { clients: Part<FinanceClient[]>; billing: Part<ClientBilling[]>; whop?: Part<WhopView> }): (m: Movement) => Suggestion {
  const names = new Map(who.clients.ok ? who.clients.data.map((c) => [c.id, c.name]) : []), legal = new Map(who.billing.ok ? who.billing.data.map((b) => [b.client_id, b.legal_name]) : []);
  const whop = who.whop?.ok ? who.whop.data.bank : null, emails = new Map<string, string[]>(), mail = (id: string, e: string | null | undefined) => { const v = e?.trim().toLowerCase(); if (v) emails.set(id, [...(emails.get(id) ?? []), v]); };
  if (who.clients.ok) for (const c of who.clients.data) mail(c.id, c.contact_email);
  if (who.billing.ok) for (const b of who.billing.data) mail(b.client_id, b.email);
  const payouts = payoutsAmong(whop, bank?.movements), input = { bank: { movements: [...(bank?.movements ?? []), ...(whop?.movements ?? [])] }, emails: (id: string) => emails.get(id) ?? [], isPayout: payouts.sure, sameAsPayout: payouts.same, ledger, today: ledger.today, owners: ownersOf(who), clients: [...names.keys()], clientName: (id: string) => names.get(id) ?? null, legalName: (id: string) => legal.get(id) ?? null };
  return (m) => suggest(m, input);
}

/**
 * Lit en parallèle ce dont une page a besoin, avec le magasin rendu par requireFinance() :
 *   const store = await requireFinance("finance_accueil");
 *   const { today, pieces, expenses } = await loadFinance(store, { pieces: true, expenses: true });
 * Chaque partie se juge seule : { ok: true, data }, ou { ok: false, message, forbidden }. Une panne n'empêche pas le reste de
 * s'afficher ; une partie interdite au compte n'est pas lue (`forbidden` : la page cache le bloc).
 */
export async function loadFinance<K extends keyof FinanceParts>(store: FinanceStore, want: Record<K, true>): Promise<{ today: string } & { [P in K]: Part<FinanceParts[P]> }> {
  const keys = Object.keys(want) as K[], parts = await Promise.all(keys.map((k) => READ[k](store)));
  return { today: parisToday(), ...Object.fromEntries(keys.map((k, i) => [k, parts[i]])) } as { today: string } & { [P in K]: Part<FinanceParts[P]> };
}
