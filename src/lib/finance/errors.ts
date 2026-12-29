/** Erreurs de Finance en français clair. Module pur : les actions, l'API et les vérifications s'en servent. */
import { StoreError } from "@/lib/data/store";
import { BANK_MIGRATION } from "./bank-types";
import { INVOICE_ERRORS } from "./rules";
import { FINANCE_MIGRATION } from "./types";

/** Refus décidé par Finance : le message est déjà celui qu'on montre. */
export const refuse = (message: string): StoreError => new StoreError(message, "FINANCE");

/** Codes levés par les magasins et les règles (le message de l'erreur EST le code). */
export const FINANCE_ERRORS: Record<string, string> = {
  ...INVOICE_ERRORS,
  forbidden_module: "Ton compte n'a pas accès à cette partie de Finance. Demande à l'administrateur.",
  admin_only: "Réservé à l'administrateur.",
  changed: "Cette fiche a changé entre-temps, dans un autre onglet ou par quelqu'un d'autre. Recharge la page avant de continuer.",
  already_exists: "Cet élément existe déjà. Recharge la page.",
  invoice_not_found: "Cette pièce n'existe plus. Recharge la page.",
  payment_not_found: "Ce paiement n'existe plus. Recharge la page.",
  expense_not_found: "Cette dépense n'existe plus. Recharge la page.",
  receipt_not_found: "Ce justificatif n'est plus dans le stockage. Dépose-le de nouveau.",
  client_not_found: "Ce client n'existe plus dans Studio. Recharge la page.",
  sale_not_found: "Cette vente n'est plus signée dans Marketing, ou n'existe plus. Recharge la page.",
  bank_not_ready: `La banque n'est pas encore en place dans Finance : l'administrateur doit appliquer la migration ${BANK_MIGRATION}.`,
  whop_not_ready: "Whop n'a pas encore répondu. Réessaie dans un instant.",
  movement_not_found: "Ce virement n'existe plus. Recharge la page.",
  movement_not_received: "Ce virement n'est pas crédité sur le compte : la banque le contrôle encore, l'a refusé ou l'a repris.",
  movement_not_income: "Ce virement est noté « pas un revenu » : annule d'abord ce choix pour le rattacher.",
  movement_currency: "Ce virement n'est pas en euros : saisis le paiement en euros à la main, sur sa facture.",
  movement_amount: "Ce montant dépasse ce qui reste à rattacher sur ce virement. Il a peut-être déjà été rattaché : recharge la page.",
  movement_matched: "Ce virement paie déjà une facture : défais d'abord ce rattachement.",
  movement_hands_off: "Ce virement a déjà été traité à la main.",
  payment_already_matched: "Ce paiement est déjà relié à un autre virement.",
  payment_mismatch: "Ce paiement a changé entre-temps, ou n'est pas sur cette facture. Recharge la page.",
  payment_from_whop: "Ce paiement vient de Whop : défais d'abord son rattachement pour le changer.",
  payment_from_bank: "Ce paiement vient d'un virement : son montant ne change pas. Défais le rattachement, puis rattache le virement autrement.",
};

/** Codes PostgreSQL, PostgREST et stockage qui peuvent atteindre une action malgré les contrôles de saisie. */
function byCode(code: string, message: string): string | null {
  if (["42P01", "PGRST205", "PGRST202", "42883", "42703", "PGRST204"].includes(code) || /bucket not found/i.test(message)) return `La base de Finance n'est pas encore à jour : l'administrateur doit appliquer la migration ${FINANCE_MIGRATION}.`;
  if (code === "42501" || /row-level security|permission denied/i.test(message)) return "Ton compte n'a pas le droit de faire cette modification.";
  if (code === "23505") return FINANCE_ERRORS.already_exists;
  if (code === "23503") return "Le client, la vente ou la facture reliés n'existent plus. Recharge la page.";
  if (code === "23514" || code === "22008" || code === "22007") return "Une des valeurs saisies n'est pas acceptée : vérifie les dates et les montants.";
  if (code === "22003") return "Ce montant est trop grand.";
  if (code === "22P02") return "Cette adresse n'est pas valide : reviens à la liste et ouvre la fiche de nouveau.";
  if (code === "PGRST301" || code === "PGRST303" || code === "401") return "Ta session a expiré. Reconnecte-toi.";
  if (code === "40P01" || code === "40001") return "Quelqu'un modifiait la même chose au même moment. Recommence.";
  if (code === "57014") return "La base met trop de temps à répondre. Réessaie dans un instant.";
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|network|socket hang up|timed out/i.test(message)) return "La base ne répond pas. Réessaie dans un instant.";
  return null;
}

/**
 * L'erreur à montrer. Une redirection de Next.js repart telle quelle. Un message technique (en anglais, avec un nom de
 * table) n'arrive jamais à l'écran : il est écrit dans les journaux du serveur, et l'écran reçoit un code à transmettre.
 */
export function financeError(err: unknown): unknown {
  if (typeof err === "object" && err && "digest" in err && String((err as { digest?: string }).digest).startsWith("NEXT_")) return err;
  const message = String((err as { message?: string })?.message ?? err ?? "").trim(), code = String((err as { code?: string })?.code ?? "");
  if (FINANCE_ERRORS[message]) return new Error(FINANCE_ERRORS[message]);
  if (code === "FINANCE") return err;
  const known = byCode(code, message);
  if (known) return new Error(known);
  if (code === "STORE" || code === "") return err;
  console.error(`[finance] erreur ${code} : ${message}`);
  return new Error(`L'opération n'a pas abouti (code ${code}). Réessaie, et préviens l'administrateur si cela continue.`);
}
