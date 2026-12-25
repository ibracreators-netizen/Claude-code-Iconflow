import type { LucideIcon } from "lucide-react";
import { BookOpenText, Brain, Building2, Cable, CalendarDays, CheckSquare, Clapperboard, ContactRound, CreditCard, FileSpreadsheet, FileText, FolderOpen, Gauge, HandCoins, Handshake, Home, LayoutDashboard, LineChart, ListChecks, MessageSquare, Receipt, ReceiptText, Search, Settings, Sparkles, Target, UserRound, Users, UsersRound, Wallet } from "lucide-react";

/** `pinned` : entrée utilitaire (réglages) épinglée en bas de barre, hors de la liste qui défile. */
/** `also` : pages regroupées sous la même entrée (onglets en haut de page). L'entrée s'affiche si l'une d'elles est permise. */
export interface NavItem { href: string; label: string; icon: LucideIcon; badgeKey?: string; exact?: boolean; module?: string; pinned?: boolean; also?: Array<{ href: string; module?: string }> }
export interface NavGroup { label?: string; items: NavItem[] }

/** Entrées permises au compte. Une entrée qui regroupe plusieurs pages s'affiche dès qu'une d'elles est permise, et pointe sur la première permise. */
export function filterNav(base: NavGroup[], allowed?: string[] | null): NavGroup[] {
  if (!allowed) return base;
  const can = (m?: string) => !m || allowed.includes(m);
  return base.map((g) => ({ ...g, items: g.items.flatMap((i) => {
    if (can(i.module)) return [{ ...i, also: i.also?.filter((x) => can(x.module)) }];
    const [first, ...rest] = (i.also ?? []).filter((x) => can(x.module));
    return first ? [{ ...i, href: first.href, module: first.module, exact: false, also: rest }] : [];
  }) })).filter((g) => g.items.length);
}
const under = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");
/** L'entrée est-elle la page courante (ou l'une des pages qu'elle regroupe) ? */
export function isNavActive(pathname: string, item: Pick<NavItem, "href" | "exact" | "also">): boolean {
  return (item.exact ? pathname === item.href : under(pathname, item.href)) || !!item.also?.some((x) => under(pathname, x.href));
}

export const studioNav: NavGroup[] = [
  { items: [
    { href: "/studio", label: "Tableau de bord", icon: LayoutDashboard, exact: true, module: "dashboard", badgeKey: "inbox", also: [{ href: "/studio/inbox", module: "inbox" }] },
  ] },
  { label: "Clients", items: [
    { href: "/studio/clients", label: "Clients", icon: Building2, module: "clients", also: [{ href: "/studio/pipeline", module: "pipeline" }] },
    { href: "/studio/messages", label: "Messagerie", icon: MessageSquare, badgeKey: "messages", module: "messages" },
  ] },
  { label: "Production", items: [
    { href: "/studio/briefs", label: "Briefs & scripts", icon: FileText, badgeKey: "briefs", module: "briefs" },
    { href: "/studio/livrables", label: "Livrables", icon: Clapperboard, badgeKey: "livrables", module: "livrables" },
    { href: "/studio/taches", label: "Tâches & planning", icon: CheckSquare, badgeKey: "taches", module: "taches", also: [{ href: "/studio/planning", module: "planning" }] },
    { href: "/studio/performance", label: "Performance", icon: LineChart, module: "performance" },
    { href: "/studio/avatars", label: "Outils IA", icon: Sparkles, module: "clients", also: [{ href: "/studio/ia", module: "briefs" }] },
  ] },
  { label: "Connaissance", items: [
    { href: "/studio/brain", label: "Brain", icon: Brain, module: "brain" },
    { href: "/studio/documents", label: "Documents & fichiers", icon: BookOpenText, module: "documents", also: [{ href: "/studio/fichiers", module: "fichiers" }] },
  ] },
  { label: "Gestion", items: [
    { href: "/studio/factures", label: "Facturation", icon: Receipt, badgeKey: "factures", module: "factures" },
    { href: "/studio/equipe", label: "Équipe", icon: UsersRound, module: "equipe" },
    { href: "/studio/parametres", label: "Paramètres", icon: Settings, module: "parametres", pinned: true },
  ] },
];

/** Onglets en haut des pages regroupées sous une même entrée de menu. */
export const SECTION_TABS = {
  accueil: [{ href: "/studio", label: "Vue d'ensemble", module: "dashboard" }, { href: "/studio/inbox", label: "À traiter", module: "inbox" }],
  clients: [{ href: "/studio/clients", label: "Liste", module: "clients" }, { href: "/studio/pipeline", label: "Pipeline", module: "pipeline" }],
  taches: [{ href: "/studio/taches", label: "Tâches", module: "taches" }, { href: "/studio/planning", label: "Planning", module: "planning" }],
  bibliotheque: [{ href: "/studio/documents", label: "Documents", module: "documents" }, { href: "/studio/fichiers", label: "Fichiers", module: "fichiers" }],
  ia: [{ href: "/studio/avatars", label: "Avatars", module: "clients" }, { href: "/studio/ia", label: "IA Process", module: "briefs" }],
  facturation: [{ href: "/studio/factures", label: "Factures", module: "factures" }, { href: "/studio/factures/revenus", label: "Revenus récurrents", module: "factures" }],
  // Studio et Marketing sont séparés : l'équipe de Marketing (setters, closers) se gère dans Marketing › Équipe.
  equipe: [{ href: "/studio/equipe", label: "Agence et clients", module: "equipe" }],
} as const;
export type SectionKey = keyof typeof SECTION_TABS;

/**
 * Barre latérale Marketing, dans l'ordre de LeadConnector : l'Accueil, puis le travail de tous les jours, un trait,
 * puis le pilotage et l'équipe. « Paiements » (liens de paiement, documents et contrats) s'ouvre avec le droit aux
 * prospects ; la saisie des KPI est dans « KPI ».
 * « Applications » n'est pas ici : sur ordinateur, son lien est dans la barre du haut.
 */
export const marketingNav: NavGroup[] = [
  { items: [
    { href: "/marketing/accueil", label: "Accueil", icon: Home, module: "marketing_espace" },
    { href: "/marketing/acquisition", label: "Tableau de bord", icon: LayoutDashboard, module: "marketing_dashboard", also: [{ href: "/marketing/acquisition", module: "marketing_classement" }] },
    { href: "/marketing/taches", label: "Tâches", icon: ListChecks, badgeKey: "marketing_taches", module: "marketing_taches" },
    { href: "/marketing/calendrier", label: "Calendrier", icon: CalendarDays, module: "marketing_calendrier" },
    { href: "/marketing/contacts", label: "Contacts", icon: ContactRound, module: "marketing_contacts" },
    { href: "/marketing/crm", label: "Prospects", icon: UserRound, module: "marketing_prospects" },
    { href: "/marketing/paiements", label: "Paiements", icon: CreditCard, module: "marketing_prospects" },
  ] },
  { items: [
    { href: "/marketing/kpi", label: "KPI", icon: Gauge, module: "marketing_classement" },
    { href: "/marketing/equipe", label: "Équipe", icon: Users, module: "marketing_equipe" },
    { href: "/marketing/ressources", label: "Ressources", icon: BookOpenText, module: "marketing_ressources" },
  ] },
  { items: [
    { href: "/marketing/reglages", label: "Réglages", icon: Settings, module: "marketing_reglages", pinned: true },
  ] },
];

/**
 * Téléphone, espace Marketing : barre d'onglets en bas, dans l'ordre de LeadConnector (Accueil, Prospects, Rechercher,
 * Calendrier), puis « Applications » qui ouvre tout le reste. Une page non permise laisse sa place à la suivante.
 */
export const marketingTabs: NavItem[] = [
  { href: "/marketing/accueil", label: "Accueil", icon: Home, module: "marketing_espace" },
  { href: "/marketing/crm", label: "Prospects", icon: UserRound, module: "marketing_prospects" },
  { href: "/marketing/rechercher", label: "Rechercher", icon: Search },
  { href: "/marketing/calendrier", label: "Calendrier", icon: CalendarDays, module: "marketing_calendrier" },
  { href: "/marketing/taches", label: "Tâches", icon: ListChecks, badgeKey: "marketing_taches", module: "marketing_taches" },
  { href: "/marketing/kpi", label: "KPI", icon: Gauge, module: "marketing_classement" },
  { href: "/marketing/acquisition", label: "Tableau de bord", icon: LayoutDashboard, module: "marketing_dashboard" },
];
export const MARKETING_APPS_HREF = "/marketing/applications";

/**
 * Barre latérale Finance (comptabilité de l'agence) : le travail du comptable, dans l'ordre où l'argent circule, puis,
 * en bas, ce qui se règle une fois. « Applications » n'est pas ici : son lien est dans la barre du haut.
 */
export const financeNav: NavGroup[] = [
  { items: [
    { href: "/finance", label: "Tableau de bord", icon: LayoutDashboard, exact: true, module: "finance_accueil" },
    { href: "/finance/ventes", label: "Ventes signées", icon: Handshake, module: "finance_ventes" },
    { href: "/finance/factures", label: "Factures et devis", icon: ReceiptText, module: "finance_factures" },
    { href: "/finance/encaissements", label: "Encaissements", icon: HandCoins, module: "finance_encaissements" },
    { href: "/finance/depenses", label: "Dépenses", icon: Wallet, module: "finance_depenses" },
    { href: "/finance/clients", label: "Clients", icon: Building2, module: "finance_clients" },
    { href: "/finance/exports", label: "TVA et exports", icon: FileSpreadsheet, module: "finance_exports" },
  ] },
  { items: [
    { href: "/finance/equipe", label: "Équipe et accès", icon: UsersRound, module: "finance_equipe", pinned: true },
    { href: "/finance/reglages", label: "Réglages", icon: Settings, module: "finance_reglages", pinned: true },
  ] },
];
/** Téléphone, Finance : Accueil, Factures, Encaissements, Dépenses, puis « Applications ». Les suivantes remplacent une page non permise. */
export const financeTabs: NavItem[] = [
  { href: "/finance", label: "Accueil", icon: Home, exact: true, module: "finance_accueil" },
  { href: "/finance/factures", label: "Factures", icon: ReceiptText, module: "finance_factures" },
  { href: "/finance/encaissements", label: "Encaissements", icon: HandCoins, module: "finance_encaissements" },
  { href: "/finance/depenses", label: "Dépenses", icon: Wallet, module: "finance_depenses" },
  { href: "/finance/ventes", label: "Ventes", icon: Handshake, module: "finance_ventes" },
  { href: "/finance/clients", label: "Clients", icon: Building2, module: "finance_clients" },
  { href: "/finance/exports", label: "Exports", icon: FileSpreadsheet, module: "finance_exports" },
];
export const FINANCE_APPS_HREF = "/finance/applications";
/**
 * IconFlow Cockpit : une page à regarder, trois pages pour la nourrir. Les mêmes quatre entrées dans la barre latérale et
 * dans les onglets du téléphone ; aucune n'a de droit à elle (l'application entière est réservée à l'administrateur).
 */
export const cockpitTabs: NavItem[] = [
  { href: "/cockpit", label: "Cockpit", icon: Gauge, exact: true },
  { href: "/cockpit/argent", label: "Mon argent", icon: Wallet },
  { href: "/cockpit/objectifs", label: "Objectifs", icon: Target },
  { href: "/cockpit/connexions", label: "Connexions", icon: Cable },
];
export const cockpitNav: NavGroup[] = [{ items: cockpitTabs }];
/** Téléphone, Studio : même principe. */
export const studioTabs: NavItem[] = [
  { href: "/studio", label: "Accueil", icon: Home, exact: true, module: "dashboard", badgeKey: "inbox" },
  { href: "/studio/clients", label: "Clients", icon: Building2, module: "clients" },
  { href: "/studio/taches", label: "Tâches", icon: CheckSquare, badgeKey: "taches", module: "taches" },
  { href: "/studio/messages", label: "Messages", icon: MessageSquare, badgeKey: "messages", module: "messages" },
  { href: "/studio/briefs", label: "Briefs", icon: FileText, badgeKey: "briefs", module: "briefs" },
  { href: "/studio/livrables", label: "Livrables", icon: Clapperboard, badgeKey: "livrables", module: "livrables" },
];
export const STUDIO_APPS_HREF = "/studio/applications";

export const portalNav: NavGroup[] = [
  { items: [
    { href: "/app", label: "Vue d'ensemble", icon: Home, exact: true },
    { href: "/app/validations", label: "À valider", icon: CheckSquare, badgeKey: "validations" },
  ] },
  { label: "Création", items: [
    { href: "/app/brain", label: "Brain", icon: Brain },
    { href: "/app/briefs", label: "Briefs & scripts", icon: FileText },
    { href: "/app/livrables", label: "Livrables", icon: Clapperboard },
    { href: "/app/avatars", label: "Avatars", icon: Users },
  ] },
  { label: "Espace", items: [
    { href: "/app/performance", label: "Performance", icon: LineChart },
    { href: "/app/documents", label: "Documents", icon: BookOpenText },
    { href: "/app/fichiers", label: "Fichiers", icon: FolderOpen },
    { href: "/app/factures", label: "Factures", icon: Wallet },
    { href: "/app/messages", label: "Messagerie", icon: MessageSquare, badgeKey: "messages" },
    { href: "/app/compte", label: "Mon compte", icon: Settings },
  ] },
];
