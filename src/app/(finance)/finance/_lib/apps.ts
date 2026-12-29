import { Search, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { financeNav } from "@/components/layout/nav";

/**
 * Pages de Finance rangées par famille : la page Applications, la recherche et les raccourcis de l'accueil s'en servent.
 * Le nom, l'icône, l'adresse, le droit et l'ordre viennent de la barre latérale (financeNav) : une seule liste à tenir.
 * Les icônes sont des fonctions : ce module se lit dans le navigateur, le serveur n'envoie que les droits du compte.
 */
export interface FinanceApp { key: string; label: string; href: string; icon: LucideIcon; words?: string }
export interface FinanceAppGroup { key: string; title: string; apps: FinanceApp[] }

/** Mots-clés de la recherche, en plus du nom de la page. */
const WORDS: Record<string, string> = {
  finance_accueil: "accueil chiffres mois résultat trésorerie",
  finance_ventes: "closing contrats clients signés marketing à facturer",
  finance_factures: "facture devis avoir brouillon relance impayé",
  finance_encaissements: "paiements reçus virement argent rentré banque",
  finance_depenses: "achats charges fournisseurs justificatifs reçus tickets",
  finance_clients: "coordonnées de facturation adresse siren",
  finance_exports: "tva déclaration export fichier comptable csv",
  finance_reglages: "entreprise iban siret adresse agence paiement lien numérotation tva conditions connexions banque airwallex whop",
};
/** Ouvertes à tout compte de Finance. */
const MINE: FinanceApp[] = [
  { key: "rechercher", label: "Rechercher", href: "/finance/rechercher", icon: Search, words: "trouver facture client" },
  { key: "compte", label: "Mon compte", href: "/finance/reglages/compte", icon: UserRound, words: "nom photo mot de passe apparence thème sombre clair installer déconnexion" },
];
const TEAM: FinanceApp = { key: "finance_equipe", label: "Équipe et accès", href: "/finance/reglages/equipe", icon: UsersRound, words: "comptable inviter accès pages membre" };

/** Familles visibles par un compte. Une page non permise n'apparaît jamais, une famille vide non plus. */
export function financeApps(allowed: readonly string[]): FinanceAppGroup[] {
  const items = financeNav.flatMap((g) => g.items).filter((i) => i.module && allowed.includes(i.module));
  const family = (pinned: boolean) => items.filter((i) => !!i.pinned === pinned).map((i) => ({ key: i.module!, label: i.label, href: i.href, icon: i.icon, words: WORDS[i.module!] }));
  return [
    { key: "comptabilite", title: "Comptabilité", apps: family(false) },
    { key: "gestion", title: "Gestion", apps: [...(allowed.includes("finance_equipe") ? [TEAM] : []), ...family(true)] },
    { key: "compte", title: "Mon compte", apps: MINE },
  ].filter((g) => g.apps.length);
}
