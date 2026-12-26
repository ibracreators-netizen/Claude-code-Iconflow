import {
  cockpitNav, cockpitTabs, FINANCE_APPS_HREF, financeNav, financeTabs, MARKETING_APPS_HREF, marketingNav, marketingTabs, type NavGroup, type NavItem,
} from "./nav";

/**
 * Réglages de la coque commune à IconFlow Marketing, IconFlow Finance et IconFlow Cockpit (`MarketingShell`) : même thème, même barre,
 * mêmes gestes ; seuls le logo, le nom, les pages et les titres changent. Studio a sa propre coque (`AppShell`).
 *
 * Ajouter une page à Finance :
 *  1. une entrée dans `financeNav` (nav.ts) si elle doit apparaître dans la barre et dans Applications ;
 *  2. sinon, une ligne dans `subPages` ci-dessous : son titre et le « ← » du téléphone.
 */
export type ShellApp = "marketing" | "finance" | "cockpit";

/**
 * Page sans onglet : titre et page de retour affichés en haut sur téléphone (« ← Paramètres », comme LeadConnector).
 * Un préfixe qui finit par « / » ne vise que les sous-pages ; sinon la page elle-même et ses sous-pages. Le premier qui correspond l'emporte.
 */
export interface SubPage { prefix: string; title: string; back: string }
/**
 * Onglet dont l'en-tête du téléphone montre un titre plutôt que l'espace (comme « Opportunités » dans LeadConnector).
 * `refresh` : un bouton Actualiser à la place de la cloche. `settings` : l'engrenage ouvre ces réglages-là, si le compte y a droit.
 */
export interface TitledTab { title: string; refresh?: boolean; settings?: { href: string; label: string; module: string } }
/** Bouton + du téléphone sur une liste : ouvre la page d'ajout. Une page peut aussi poser le sien (`MkFab`). */
export interface ShellFab { path: string; module: string; href: string; label: string }

export interface ShellConfig {
  /** Nom court de l'application (« IconFlow <name> »). */
  name: string;
  logo: string;
  /** Lien du logo dans la barre latérale, et page ouverte par l'en-tête du téléphone. */
  home: string; start: string;
  nav: NavGroup[]; tabs: NavItem[];
  /** Page « Applications » et page « Rechercher ». null : l'application tient dans ses onglets, elle n'en a pas. */
  appsHref: string | null; searchHref: string | null; settingsHref: string;
  /** Page ouverte par la cloche. null : l'application n'a pas de cloche. */
  notificationsHref: string | null;
  /** Téléphone : une loupe dans l'en-tête, quand « Rechercher » n'est pas un onglet. */
  phoneSearch: boolean;
  /** Téléphone : onglets de largeurs différentes, quand un libellé est trop long pour cinq cases égales. */
  fluidTabs: boolean;
  subPages: SubPage[];
  titledTabs: Record<string, TitledTab>;
  fabs: ShellFab[];
}

const marketing: ShellConfig = {
  name: "Marketing", logo: "/brand/marketing-logo-96.png", home: "/marketing", start: "/marketing/accueil",
  nav: marketingNav, tabs: marketingTabs,
  appsHref: MARKETING_APPS_HREF, searchHref: "/marketing/rechercher", settingsHref: "/marketing/reglages", notificationsHref: "/marketing/notifications",
  phoneSearch: false, fluidTabs: false,
  subPages: [
    { prefix: "/marketing/crm/nouveau", title: "Ajouter un prospect", back: "/marketing/crm" },
    { prefix: "/marketing/crm/", title: "Modifier le prospect", back: "/marketing/crm" },
    { prefix: "/marketing/contacts/nouveau", title: "Ajouter un contact", back: "/marketing/contacts" },
    { prefix: "/marketing/contacts/", title: "Contact", back: "/marketing/contacts" },
    { prefix: "/marketing/contacts", title: "Contacts", back: MARKETING_APPS_HREF },
    { prefix: "/marketing/paiements", title: "Paiements", back: MARKETING_APPS_HREF },
    { prefix: "/marketing/equipe/", title: "Membre", back: "/marketing/equipe" },
    { prefix: "/marketing/ressources/", title: "Ressource", back: "/marketing/ressources" },
    // Réglages : une page par rubrique ; sur téléphone, « ← » ramène à la liste des rubriques.
    { prefix: "/marketing/reglages/general", title: "Général", back: "/marketing/reglages" },
    { prefix: "/marketing/reglages/equipe", title: "Équipe et accès", back: "/marketing/reglages" },
    { prefix: "/marketing/reglages/pipeline", title: "Pipeline", back: "/marketing/reglages" },
    { prefix: "/marketing/reglages/integrations", title: "Connexions", back: "/marketing/reglages" },
    { prefix: "/marketing/reglages/import", title: "Import GoHighLevel", back: "/marketing/reglages" },
    { prefix: "/marketing/reglages/compte", title: "Mon compte", back: "/marketing/reglages" },
    { prefix: "/marketing/reglages", title: "Réglages", back: "/marketing/accueil" },
    { prefix: "/marketing/notifications", title: "Notifications", back: "/marketing/accueil" },
    { prefix: "/marketing/taches", title: "Tâches", back: MARKETING_APPS_HREF },
    { prefix: "/marketing/kpi", title: "KPI", back: MARKETING_APPS_HREF },
    { prefix: "/marketing/acquisition", title: "Tableau de bord", back: MARKETING_APPS_HREF },
    { prefix: "/marketing/equipe", title: "Équipe", back: MARKETING_APPS_HREF },
    { prefix: "/marketing/ressources", title: "Ressources", back: MARKETING_APPS_HREF },
  ],
  titledTabs: {
    "/marketing/crm": { title: "Prospects", refresh: true, settings: { href: "/marketing/reglages/pipeline", label: "Réglages du pipeline", module: "marketing_reglages" } },
  },
  fabs: [
    { path: "/marketing/crm", module: "marketing_prospects", href: "/marketing/crm/nouveau", label: "Ajouter un prospect" },
    { path: "/marketing/contacts", module: "marketing_contacts", href: "/marketing/contacts/nouveau", label: "Ajouter un contact" },
  ],
};

const finance: ShellConfig = {
  name: "Finance", logo: "/brand/finance-logo-96.png", home: "/finance", start: "/finance",
  nav: financeNav, tabs: financeTabs,
  appsHref: FINANCE_APPS_HREF, searchHref: "/finance/rechercher", settingsHref: "/finance/reglages",
  // Rien à compter pour l'instant : pas de cloche. Le jour où la page d'accueil compte ce qui reste à faire, mettre ici
  // « /finance » et donner ce nombre à la coque (`alerts`) : la cloche apparaît d'elle-même.
  notificationsHref: null,
  phoneSearch: true, fluidTabs: true,
  subPages: [
    // Fiches et formulaires (une page peut afficher en plus son propre titre : PageHeader className="mk-keep-title").
    { prefix: "/finance/ventes/", title: "Vente", back: "/finance/ventes" },
    { prefix: "/finance/factures/nouvelle", title: "Nouvelle facture", back: "/finance/factures" },
    { prefix: "/finance/factures/", title: "Facture", back: "/finance/factures" },
    { prefix: "/finance/depenses/nouvelle", title: "Ajouter une dépense", back: "/finance/depenses" },
    { prefix: "/finance/depenses/", title: "Dépense", back: "/finance/depenses" },
    { prefix: "/finance/clients/", title: "Client", back: "/finance/clients" },
    // Pages de la barre qui n'ont pas d'onglet sur téléphone (celles qui en ont un, selon les droits, passent avant).
    { prefix: "/finance/ventes", title: "Ventes signées", back: FINANCE_APPS_HREF },
    { prefix: "/finance/factures", title: "Factures et devis", back: FINANCE_APPS_HREF },
    { prefix: "/finance/encaissements", title: "Encaissements", back: FINANCE_APPS_HREF },
    { prefix: "/finance/depenses", title: "Dépenses", back: FINANCE_APPS_HREF },
    { prefix: "/finance/clients", title: "Clients", back: FINANCE_APPS_HREF },
    { prefix: "/finance/exports", title: "TVA et exports", back: FINANCE_APPS_HREF },
    { prefix: "/finance/reglages/compte", title: "Mon compte", back: "/finance/reglages" },
    { prefix: "/finance/reglages/entreprise", title: "Entreprise", back: "/finance/reglages" },
    { prefix: "/finance/reglages/paiement", title: "Paiement", back: "/finance/reglages" },
    { prefix: "/finance/reglages/tva", title: "TVA", back: "/finance/reglages" },
    { prefix: "/finance/reglages/numerotation", title: "Numérotation", back: "/finance/reglages" },
    { prefix: "/finance/reglages/connexions", title: "Connexions", back: "/finance/reglages" },
    { prefix: "/finance/reglages/equipe", title: "Équipe et accès", back: "/finance/reglages" },
    { prefix: "/finance/reglages", title: "Réglages", back: "/finance" },
    { prefix: "/finance/rechercher", title: "Rechercher", back: FINANCE_APPS_HREF },
  ],
  titledTabs: {
    "/finance/ventes": { title: "Ventes signées" },
    "/finance/factures": { title: "Factures et devis" },
    "/finance/encaissements": { title: "Encaissements" },
    "/finance/depenses": { title: "Dépenses" },
    "/finance/clients": { title: "Clients" },
    "/finance/exports": { title: "TVA et exports" },
  },
  // Les pages posent elles-mêmes leur bouton + (MkFab) : elles savent ce qu'il ouvre.
  fabs: [],
};

const cockpit: ShellConfig = {
  name: "Cockpit", logo: "/brand/cockpit-logo-96.png", home: "/cockpit", start: "/cockpit",
  nav: cockpitNav, tabs: cockpitTabs,
  // Quatre pages, quatre onglets : ni « Applications », ni recherche, ni cloche (la page dit elle-même quoi regarder).
  appsHref: null, searchHref: null, settingsHref: "/cockpit/compte", notificationsHref: null,
  phoneSearch: false, fluidTabs: false,
  subPages: [
    { prefix: "/cockpit/compte", title: "Mon compte", back: "/cockpit" },
  ],
  titledTabs: {
    "/cockpit/argent": { title: "Mon argent" },
    "/cockpit/objectifs": { title: "Objectifs" },
    "/cockpit/connexions": { title: "Connexions" },
  },
  fabs: [],
};

export const SHELLS: Record<ShellApp, ShellConfig> = { marketing, finance, cockpit };

/** Le chemin est-il visé par ce préfixe ? (« /x/ » : les sous-pages seulement ; « /x » : la page et ses sous-pages.) */
export const matchesPrefix = (pathname: string, prefix: string) => (prefix.endsWith("/") ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(prefix + "/"));
/** Onglets du bas pour un compte : les quatre premiers permis (une page non permise laisse sa place à la suivante). */
export const shellTabs = (c: ShellConfig, allowed: readonly string[]): NavItem[] => c.tabs.filter((t) => !t.module || allowed.includes(t.module)).slice(0, 4);
