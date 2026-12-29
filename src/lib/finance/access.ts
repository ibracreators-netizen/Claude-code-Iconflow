/**
 * Qui lit et qui écrit quoi dans Finance. Module pur, partagé par les deux magasins et par les actions.
 *
 * Les listes sont celles des politiques de la migration 0030, et la base reste l'autorité. Pourquoi les répéter ici :
 * PostgreSQL ne dit pas « refusé » sur une lecture, il rend zéro ligne. Une page qui lirait des dépenses sans y avoir
 * droit afficherait donc « 0 € » au lieu d'une erreur. Le magasin vérifie d'abord, et refuse clairement.
 */
import { StoreError, type Session } from "@/lib/data/store";
import { allowedModulesIn, canAccess, canAccessSpace, hasFullAccess, type ModuleKey } from "@/lib/permissions";
import type { Profile } from "@/lib/data/types";

type Rights = Pick<Profile, "role" | "permissions">;
/** `factures` : le module Facturation de Studio, qui lit aussi les paiements et les coordonnées de facturation. */
const PIECES: ModuleKey[] = ["finance_accueil", "finance_ventes", "finance_factures", "finance_encaissements", "finance_clients", "finance_exports"];
export const FINANCE_READ = {
  factures: PIECES,
  paiements: ["factures", ...PIECES],
  depenses: ["finance_accueil", "finance_depenses", "finance_exports"],
  coordonnees: ["factures", "finance_ventes", "finance_factures", "finance_clients", "finance_exports"],
  ventes: ["finance_accueil", "finance_ventes", "finance_factures", "finance_clients"],
  justificatifs: ["finance_depenses", "finance_exports"],
  /** Virements de la banque (0032). Le solde, lui, ne se lit pas avec la seule page « Factures et devis ». */
  banque: ["finance_accueil", "finance_encaissements", "finance_factures"],
  solde: ["finance_accueil", "finance_encaissements"],
} as const satisfies Record<string, readonly ModuleKey[]>;
export const FINANCE_WRITE = {
  factures: ["finance_factures"],
  paiements: ["finance_factures", "finance_encaissements"],
  depenses: ["finance_depenses"],
  coordonnees: ["finance_factures", "finance_clients"],
  reglages: ["finance_reglages"],
} as const satisfies Record<string, readonly ModuleKey[]>;

export const canRead = (p: Rights, what: keyof typeof FINANCE_READ): boolean => FINANCE_READ[what].some((m) => canAccess(p, m));
export const canWrite = (p: Rights, what: keyof typeof FINANCE_WRITE): boolean => FINANCE_WRITE[what].some((m) => canAccess(p, m));

/** Sans code Postgres : ce n'est pas une panne de la base, l'écran ne doit pas proposer d'appliquer une migration. */
const refused = () => new StoreError("forbidden_module");
export function assertRead(p: Rights, what: keyof typeof FINANCE_READ): void { if (!canRead(p, what)) throw refused(); }
export function assertWrite(p: Rights, what: keyof typeof FINANCE_WRITE): void { if (!canWrite(p, what)) throw refused(); }
/** Clients, membres et réglages : tout compte qui a au moins une page de Finance. */
export function assertFinance(p: Rights): void { if (!canAccessSpace(p, "finance")) throw refused(); }
/** Relier une vente à un client de Studio : réservé à l'administrateur, comme dans Marketing. */
export function assertAdmin(p: Rights): void { if (!hasFullAccess(p)) throw new StoreError("admin_only"); }

/**
 * Le serveur lui-même (lecture de la banque), avec la clé service : les droits d'un administrateur, mais aucune personne derrière.
 * Lui seul se sert de la règle automatique.
 */
export const SERVER: Session = { user: { id: "", email: "" }, profile: { id: "", role: "agency", client_id: null, display_name: null, email: null, avatar_url: null, title: null, permissions: null, disabled_at: null, invited_by: null, created_at: "" }, demo: false };
/** Page d'un module : « finance_accueil » → /finance, « finance_ventes » → /finance/ventes. */
export const financeHome = (module: ModuleKey): string => (module === "finance_accueil" ? "/finance" : module === "finance_equipe" ? "/finance/reglages/equipe" : `/finance/${module.replace(/^finance_/, "")}`);
/** Première page permise, jamais celle qui vient d'être refusée (pas de boucle) ; « Mon compte », toujours ouvert, à défaut. */
export function nextFinancePage(profile: Rights, refusedModule: ModuleKey): string {
  const here = financeHome(refusedModule);
  return allowedModulesIn(profile, "finance").map(financeHome).find((page) => page !== here) ?? "/finance/reglages/compte";
}
