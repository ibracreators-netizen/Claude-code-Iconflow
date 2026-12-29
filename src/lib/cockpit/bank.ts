/**
 * Le compte de l'agence relié à Finance (Airwallex), vu du Cockpit : ce qu'il y a en caisse un jour donné, et ce que la page en
 * dit. Sans banque reliée, rien d'ici ne change un chiffre ni une phrase.
 */
import { cents } from "@/lib/data/money";
import { BANK_PROVIDERS, type BankProvider } from "@/lib/finance/bank-types";
import { addDays, dayOf } from "@/lib/finance/calc";
import { clock, shortDay } from "./time";
import type { WhopSummary } from "@/lib/finance/whop-bank";
import type { BankFacts, CockpitView } from "./types";
import { cap, eur, inWords, s } from "./words";
import { cash, openOn, type Books } from "./wealth";

/** Là où un virement se rattache à sa facture, et là où la banque se relie. */
export const TRANSFERS_HREF = "/finance/encaissements?vue=virements";
export const BANK_GUIDE_HREF = "/finance/reglages/connexions";

/** « AIRWALLEX », « Air Wallex » et « Airwalex » : le même compte, écrit vite. */
const bare = (t: string) => t.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(.)\1+/g, "$1");
export const isLinked = (name: string, provider: BankProvider): boolean => bare(name).includes(bare(BANK_PROVIDERS[provider]));

/** Ce que l'agence a en caisse, tous comptes. */
export interface Till {
  /** null : pas connu ce jour-là. Un total partiel ne se montre pas : il ferait paraître la suite plus haute. */
  on(day: string): number | null;
  /** Premier jour où le total est complet. */
  since: string | null;
  /** Comptes saisis à la main que le compte relié remplace : le même argent, noté deux fois. */
  replaced: ReadonlySet<string>;
  /** Le compte relié a déjà donné un solde. */
  read: boolean;
}
/**
 * Le compte relié, plus les comptes « agence » saisis à la main. Un compte saisi qui est le même s'efface le jour du premier relevé ;
 * avant, c'est lui qui dit ce qu'il y avait. Sans lui, l'avant reste inconnu.
 */
export function till(b: Books, bank: BankFacts | null): Till {
  const lines = (bank?.balances ?? []).filter((x) => Number.isFinite(x.amount)).sort((x, y) => x.day.localeCompare(y.day)), first = lines[0]?.day;
  if (!bank || !first) return { on: (day) => cash(b, day), since: b.first.pro, replaced: new Set(), read: false };
  const twins = b.accounts.filter((a) => a.kind === "pro" && isLinked(a.name, bank.summary.provider)), replaced = new Set(twins.map((a) => a.id));
  return {
    on: (day) => {
      if (day < first) return twins.some((a) => openOn(a, day) && b.last(a, day)) ? cash(b, day) : null;
      return (cents(lines.findLast((x) => x.day <= day)!.amount) + cents(cash(b, day, replaced) ?? 0)) / 100;
    },
    since: [first, ...twins.flatMap((a) => b.start(a) ?? [])].sort()[0], replaced, read: true,
  };
}

/* ─── Ce que la page en dit ────────────────────────────────────────────── */

type Linked = NonNullable<CockpitView["bank"]>;
/** Plus de relevé depuis avant-hier : le solde affiché a vieilli. */
export const isStale = (bank: Pick<Linked, "readAt">, today: string): boolean => !!bank.readAt && dayOf(bank.readAt) < addDays(today, -1);
/** « aujourd'hui à 8 h 12 », « hier à 23 h 05 », « le 20 déc. à 8 h 12 ». */
export function readWhen(at: string, today: string): string {
  const day = dayOf(at);
  return `${day >= today ? "aujourd'hui" : day === addDays(today, -1) ? "hier" : `le ${shortDay(day)}`} à ${clock(at)}`;
}
const dot = (t: string) => (/[.!?…]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);

/** Un geste est attendu dans Finance : un paiement à corriger, une facture à trouver, un virement à saisir en euros ou à ranger. */
export const needsHand = (b: Pick<Linked, "taken" | "changed" | "waiting" | "foreign" | "own">): boolean => b.taken + b.changed + b.waiting.count + b.foreign + b.own.count > 0;
/** Une phrase, la plus utile : ce que la banque a repris ou corrigé, ce qui attend sa facture, ce qui reste à ranger, puis l'état du relevé. */
function says(bank: BankFacts, today: string): string {
  const { taken, changed, waiting, foreign, own, readAt, error, balance } = bank.summary, name = BANK_PROVIDERS[bank.summary.provider];
  if (taken) return taken === 1 ? "La banque a repris un virement qui payait une facture. Le paiement est à retirer." : `La banque a repris ${inWords(taken)} virements qui payaient des factures. Les paiements sont à retirer.`;
  if (changed) return changed === 1 ? "La banque a baissé le montant d'un virement. Son paiement est à refaire." : `La banque a baissé le montant de ${inWords(changed)} virements. Leurs paiements sont à refaire.`;
  if (waiting.count) return waiting.count === 1 ? `${eur(waiting.amount)} reçu${s(waiting.amount)} ${s(waiting.amount, "attendent leur", "attend sa")} facture.` : `${eur(waiting.amount)} reçu${s(waiting.amount)} en ${inWords(waiting.count)} virements attendent leurs factures.`;
  if (foreign) return foreign === 1 ? "Un virement dans une autre devise est à saisir en euros." : `${cap(inWords(foreign))} virements dans une autre devise sont à saisir en euros.`;
  // Jamais « attend sa facture » : l'argent que l'agence se verse, ou que Whop lui verse, n'est pas une nouvelle vente.
  if (own.count) return own.count === 1 ? "Un virement est à ranger dans Finance : ce n'est pas une vente." : `${cap(inWords(own.count))} virements sont à ranger dans Finance : ce ne sont pas des ventes.`;
  if (!readAt) return error ? `${name} est relié, mais ne se lit pas encore.` : `${name} est relié. Le premier relevé arrive dans quelques minutes.`;
  if (isStale({ readAt }, today)) return `Le dernier relevé date du ${shortDay(dayOf(readAt))}.`;
  if (balance && balance.amount < 0) return `Le compte est à découvert de ${eur(-balance.amount)}.`;
  return "Aucun virement n'attend sa facture.";
}
export const bankView = (bank: BankFacts, today: string): Linked => ({ ...bank.summary, href: TRANSFERS_HREF, says: says(bank, today) });

/** La fin de la ligne « Finance » dans les sources : l'heure du relevé, ou ce qui l'empêche. `ok` : rien à rafraîchir. */
export function bankSource(bank: BankFacts, today: string): { ok: boolean; detail: string } {
  const { readAt, error, unread } = bank.summary, name = BANK_PROVIDERS[bank.summary.provider], lost = unread ? ` ${unread === 1 ? "Un virement n'a pas pu être lu" : `${cap(inWords(unread))} virements n'ont pas pu être lus`} : regarde dans ${name}.` : "";
  if (error) return { ok: false, detail: `${readAt ? `Dernier relevé ${name} ${readWhen(readAt, today)}.` : `Pas encore de relevé ${name}.`} ${dot(error)}${lost}` };
  if (!readAt) return { ok: true, detail: `${name} est relié, son premier relevé arrive.` };
  return { ok: !isStale({ readAt }, today), detail: `${isStale({ readAt }, today) ? "Dernier relevé" : "Relevé"} ${name} ${readWhen(readAt, today)}.${lost}` };
}

/* ─── Whop ─────────────────────────────────────────────────────────────── */

type Sold = NonNullable<CockpitView["whop"]>;
/** Là où un paiement Whop se rattache à sa facture. */
export const WHOP_HREF = "/finance/encaissements?vue=whop";
/** Un geste est attendu : un paiement remboursé à retirer, un client à qui répondre, une facture à trouver. */
export const whopHand = (w: Pick<Sold, "taken" | "changed" | "dispute" | "waiting" | "foreign">): boolean => w.taken + w.changed + w.dispute + w.waiting.count + w.foreign > 0;
/** Une phrase, la plus utile d'abord. */
function whopSays(w: WhopSummary, today: string): string {
  const { taken, changed, dispute, waiting, foreign, month, readAt, error } = w, many = (n: number, one: string, more: string) => (n === 1 ? one : `${cap(inWords(n))} ${more}`);
  if (taken) return many(taken, "Un paiement remboursé compte encore sur une facture. Il est à retirer.", "paiements remboursés comptent encore sur des factures. Ils sont à retirer.");
  if (changed) return many(changed, "Un paiement a été remboursé en partie. Il est à refaire.", "paiements ont été remboursés en partie. Ils sont à refaire.");
  if (dispute) return many(dispute, "Un client conteste son paiement. Réponds-lui dans Whop.", "clients contestent leur paiement. Réponds-leur dans Whop.");
  if (!readAt) return error ? dot(error) : "La première lecture arrive dans un instant.";
  if (waiting.count) return waiting.count === 1 ? `${eur(waiting.amount)} ${s(waiting.amount, "attendent leur", "attend sa")} facture.` : `${eur(waiting.amount)} en ${inWords(waiting.count)} paiements attendent leurs factures.`;
  if (foreign) return many(foreign, "Un paiement dans une autre devise est à saisir en euros.", "paiements dans une autre devise sont à saisir en euros.");
  if (error) return dot(error);
  if (isStale({ readAt }, today)) return `La dernière lecture date du ${shortDay(dayOf(readAt))}.`;
  if (!month.count) return "Aucun paiement ce mois-ci pour l'instant.";
  return month.unknown || month.others.length ? `${cap(inWords(month.count))} paiement${s(month.count)} ce mois-ci.` : `Il te reste ${eur(month.net)}, frais Whop déduits.`;
}
/** « 3 950 € », « 5 000 $US », « 3 950 € + 5 000 $US » : chaque devise à part. */
export const whopPaid = ({ amount, others }: WhopSummary["month"]): string => [...(amount || !others.length ? [eur(amount)] : []), ...others.map((o) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: o.currency, maximumFractionDigits: 0 }).format(o.amount))].join(" + ");
export const whopView = (w: WhopSummary, today: string): Sold => ({ ...w, href: WHOP_HREF, says: whopSays(w, today) });
