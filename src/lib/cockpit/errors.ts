/** Erreurs du Cockpit en français clair. Module pur : les actions, le lien santé, l'API et les vérifications s'en servent. */
import { StoreError } from "@/lib/data/store";
import { COCKPIT_MIGRATION } from "./types";

/** Refus décidé par le Cockpit : le message est déjà celui qu'on montre. */
export const refuse = (message: string): StoreError => new StoreError(message);

export const OLD_BASE = `La base n'est pas à jour : exécute ${COCKPIT_MIGRATION} dans Supabase, puis recharge la page. Tes chiffres d'agence restent là.`;
/** Table, colonne ou fonction absente : la migration du Cockpit n'est pas passée. */
export const isOldBase = (code: string): boolean => ["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(code);

const KNOWN: Record<string, string> = {
  not_authenticated: "Ta session a expiré. Reconnecte-toi.",
  admin_only: "Le Cockpit est réservé à un administrateur à accès complet.",
  account_not_found: "Ce compte n'existe plus. Recharge la page.",
  service_key_missing: "Cette connexion a besoin de la clé service de Supabase (SUPABASE_SERVICE_ROLE_KEY) chez l'hébergeur.",
};
const codeOf = (e: unknown) => String((e as { code?: unknown })?.code ?? "");
const messageOf = (e: unknown) => String((e as { message?: unknown })?.message ?? e ?? "").trim();

/** Signal interne de Next.js (redirection, page introuvable, rendu dynamique) : il repart tel quel, ce n'est pas une panne. */
export function isNextSignal(e: unknown): boolean {
  const digest = typeof e === "object" && e && "digest" in e ? String((e as { digest?: unknown }).digest) : "";
  return digest.startsWith("NEXT_") || digest === "DYNAMIC_SERVER_USAGE" || digest === "BAILOUT_TO_CLIENT_SIDE_RENDERING";
}

/**
 * La phrase à montrer pour une erreur de la partie personnelle. Le texte de la base (anglais, noms de tables, parfois une
 * valeur) ne sort jamais, ni à l'écran ni dans le journal : seul son code est écrit.
 */
export function cockpitMessage(e: unknown): string {
  const message = messageOf(e), code = codeOf(e);
  if (KNOWN[message]) return KNOWN[message];
  if (code === "STORE") return message;
  if (isOldBase(code)) return OLD_BASE;
  if (code === "42501" || /row-level security|permission denied/i.test(message)) return "La base a refusé cette lecture ou cette écriture pour ton compte.";
  if (code === "23505") return "Cet élément existe déjà. Recharge la page.";
  if (code === "23503") return "Cet élément n'existe plus. Recharge la page.";
  if (["23514", "22003", "22007", "22008", "22P02"].includes(code)) return "Une des valeurs n'est pas acceptée : vérifie la date et le montant.";
  if (["PGRST301", "PGRST303", "401"].includes(code)) return KNOWN.not_authenticated;
  if (code === "57014" || message === "timeout") return "La base met trop de temps à répondre. Réessaie dans un instant.";
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|network|socket hang up|timed out/i.test(message)) return "La base ne répond pas. Réessaie dans un instant.";
  console.error(`[cockpit] erreur ${code || (e instanceof Error ? e.name : "inconnue")}`);
  return "L'opération n'a pas abouti. Réessaie dans un instant.";
}
/** Pour une action : la même phrase, en erreur ; un signal de Next.js repart tel quel. */
export const cockpitError = (e: unknown): unknown => (isNextSignal(e) ? e : new Error(cockpitMessage(e)));
