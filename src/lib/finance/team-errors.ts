import { checkInviteInput, explainInviteError, isMarketingOnly, type InviteOutcome, type InviteProblem } from "@/lib/marketing/invite-errors";
import { FINANCE_ASSIGNABLE_MODULES, FINANCE_DEFAULT_MODULES, moduleLabel, sanitizeFinancePermissions, type ModuleKey } from "@/lib/permissions";
import { FINANCE_MIGRATION } from "./types";

/*
 * Accès à IconFlow Finance : les pages à cocher pour un comptable, et des messages simples quand une invitation ne passe
 * pas. Même modèle que Marketing (invite-errors.ts), dont on reprend la traduction des erreurs. Module pur : utilisable
 * côté serveur, dans le navigateur et dans scripts/finance-team-selfcheck.ts.
 */

const HINT: Partial<Record<ModuleKey, string>> = {
  finance_accueil: "Les chiffres du mois : encaissé, à encaisser, dépenses.",
  finance_ventes: "Les ventes signées dans Marketing, à facturer.",
  finance_factures: "Créer, envoyer et suivre les factures.",
  finance_encaissements: "Noter les paiements reçus.",
  finance_depenses: "Noter les achats et garder leurs justificatifs.",
  finance_clients: "Les coordonnées de facturation de chaque client.",
  finance_exports: "La TVA à déclarer et les fichiers à télécharger.",
  finance_reglages: "Réglages montre l'IBAN de l'agence.",
};
/** Cases de l'invitation et de « Modifier », dans l'ordre affiché. « Équipe et accès » n'en fait pas partie : elle reste à l'administrateur. */
export const FINANCE_PAGE_CHOICES = FINANCE_ASSIGNABLE_MODULES.map((key) => ({ key: key as string, label: moduleLabel(key), hint: HINT[key] ?? "" }));
export const NO_FINANCE_PAGE = { title: "Coche au moins une page.", help: "Sans page, cette personne ne pourrait rien ouvrir. Pour la bloquer, coupe plutôt son accès." };
export const MAX_NAME = 80, MAX_MESSAGE = 500;

/** Pages accordées : seulement celles qu'un comptable peut recevoir. Liste absente : les pages habituelles. */
export const financePages = (wanted?: unknown): string[] => (wanted == null ? [...FINANCE_DEFAULT_MODULES] : sanitizeFinancePermissions(wanted));

/** Résumé des pages d'un compte : « Toutes les pages », « Toutes sauf Réglages », ou leurs noms. */
export function pagesSummary(pages: readonly string[]): string {
  const has = FINANCE_ASSIGNABLE_MODULES.filter((k) => pages.includes(k)), missing = FINANCE_ASSIGNABLE_MODULES.filter((k) => !pages.includes(k));
  if (!has.length) return "Aucune page";
  if (!missing.length) return "Toutes les pages";
  return missing.length === 1 ? `Toutes sauf ${moduleLabel(missing[0])}` : has.map(moduleLabel).join(", ");
}

/** Saisie de l'invitation : problème lisible, ou null. Le nom et l'e-mail suivent les mêmes règles que dans Marketing. */
export function checkFinanceInvite(i: { name: string; email: string; pages?: unknown; message?: string | null }): InviteProblem | null {
  const bad = checkInviteInput({ name: i.name, email: i.email, role: "setter" }); // un rôle valable : seuls le nom et l'e-mail comptent ici
  if (bad) return bad.code === "nom" ? { ...bad, title: i.name.trim() ? bad.title : "Indique le nom du comptable.", help: i.name.trim() ? bad.help : "Son prénom et son nom, tels qu'ils apparaîtront ici." } : bad;
  if (i.name.trim().length > MAX_NAME) return { code: "nom", title: "Ce nom est trop long.", help: `${MAX_NAME} caractères au maximum.` };
  if (financePages(i.pages).length === 0) return { code: "pages", ...NO_FINANCE_PAGE };
  if ((i.message ?? "").trim().length > MAX_MESSAGE) return { code: "inconnu", title: "Ton message est trop long.", help: `${MAX_MESSAGE} caractères au maximum.` };
  return null;
}

/**
 * Un compte porte déjà cette adresse : où, et quoi faire. Jamais de fusion : une adresse n'a qu'un compte, et un compte de
 * Studio, de Marketing ou d'un client ne devient pas un compte Finance. `signedIn` : null si on n'a pas pu le lire.
 */
export function financeAccountProblem(a: { id: string; role: string; client_id: string | null; permissions: unknown; disabled: boolean; signedIn: boolean | null }): InviteProblem {
  if (a.role === "finance") {
    if (a.disabled) return { code: "deja_retire", memberId: a.id, fix: "retablir", title: "Cette personne a déjà un compte Finance, mais son accès est coupé.", help: "Rétablis son accès : elle retrouvera ses pages." };
    if (a.signedIn === false) return { code: "deja_invite", memberId: a.id, fix: "renvoyer", title: "Cette personne est déjà invitée.", help: "Elle ne s'est pas encore connectée. Renvoie-lui une invitation : un nouveau lien est créé, l'ancien ne sert plus." };
    return { code: "deja_membre", memberId: a.id, title: "Cette personne ouvre déjà Finance.", help: "Son compte est actif. Pour changer ses pages, utilise « Modifier » à côté de son nom." };
  }
  if (a.role === "agency" && a.permissions == null && !a.disabled) return { code: "email_autre_compte", title: "C'est l'adresse d'un administrateur de l'agence.", help: "Il ouvre déjà Finance avec son compte : il n'y a personne à inviter." };
  // Compte sans aucun espace, jamais utilisé : une invitation précédente restée à moitié. On peut le reprendre.
  if (a.role === "client" && !a.client_id && !a.disabled && a.signedIn === false) return { code: "compte_inactif", memberId: a.id, fix: "reprendre", title: "Un compte inactif existe déjà avec cette adresse.", help: "C'est souvent une invitation précédente qui n'a pas abouti. Reprends-le : il devient un compte Finance, et un nouveau lien est créé." };
  const title = a.role === "client" ? (a.client_id ? "Cette adresse est déjà celle d'un client." : "Cette adresse a déjà un compte dans l'application.")
    : a.role === "marketing" || isMarketingOnly(a.permissions) ? "Cette adresse a déjà un compte dans Marketing." : "Cette adresse a déjà un compte dans Studio.";
  return { code: "email_autre_compte", title, help: "Les applications sont séparées : une adresse n'ouvre qu'un compte. Utilise une autre adresse e-mail pour Finance." };
}

/** Erreur levée pendant une invitation → message simple. Une base sans la migration de Finance est nommée exactement. */
export function explainFinanceError(err: unknown, ctx: { redirect: string }): InviteProblem {
  const p = explainInviteError(err, ctx);
  if (p.code !== "base_pas_a_jour") return p;
  // Le nom du fichier suffit : le détail technique n'aiderait plus.
  return { ...p, technical: null, title: /profiles_role_check/i.test(p.technical ?? "") ? "La base n'accepte pas encore les comptes Comptable." : "La base n'est pas à jour pour Finance.",
    help: `Il manque la migration ${FINANCE_MIGRATION} (dossier supabase/migrations). Une fois appliquée, réessaie. Aucun compte n'a été créé.` };
}

/** Ce qui a été fait : une invitation (mot de passe à créer) ou un simple lien de connexion. */
export type FinanceInviteOutcome = InviteOutcome & { kind?: "invitation" | "connexion" };
