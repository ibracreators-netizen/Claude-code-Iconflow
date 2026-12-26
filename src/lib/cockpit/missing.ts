/** Ce qui manque pour qu'un chiffre apparaisse, et le geste qui règle le problème ; d'où vient chaque chiffre. */
import type { Gap } from "./metrics";
import type { Metric, MetricKey } from "./types";

type Missing = NonNullable<Metric["missing"]>;
const m = (text: string, label: string, href: string): Missing => ({ text, label, href });
const CONNECT = "/cockpit/connexions", MONEY = "/cockpit/argent", GOALS = "/cockpit/objectifs";
/** Le point du matin : la page du cockpit, sa fenêtre ouverte. */
export const MORNING_HREF = "/cockpit#matin";

/** L'écran d'où vient le chiffre, ou celui où il se saisit. */
export const HREF: Record<MetricKey, string> = {
  ig_vues: CONNECT, ig_abonnes: CONNECT, pub_depense: CONNECT, leads: "/marketing/acquisition", cout_lead: "/marketing/acquisition",
  taux_rdv: "/marketing/crm", taux_presence: "/marketing/kpi?onglet=closing", taux_closing: "/marketing/kpi?onglet=closing", signe: "/finance/ventes",
  encaisse: "/finance/encaissements", retard: "/finance/factures?etat=en_retard", marge: "/finance", treso: MONEY,
  verse: MONEY, epargne: MONEY, liberte: MONEY, fortune: MONEY,
  sommeil: CONNECT, recuperation: CONNECT, vfc: CONNECT, fc_repos: CONNECT, activite: CONNECT, pas: CONNECT, energie: "/cockpit",
};

const RESULTS = m("Des résultats de rendez-vous à noter", "Noter les résultats", "/marketing/calendrier");
const WATCH: Partial<Record<Gap, Missing>> = { absent: m("Pas encore de mesure", "Relier ma santé", CONNECT), vide: m("Rien reçu cette semaine", "Vérifier la connexion", CONNECT), une: m("Un seul jour cette semaine", "Voir la connexion", CONNECT) };
const MORNING: Partial<Record<Gap, Missing>> = { absent: m("Pas encore noté", "Faire mon point du matin", MORNING_HREF), vide: m("Rien de noté cette semaine", "Faire mon point du matin", MORNING_HREF), une: m("Un seul jour noté", "Faire mon point du matin", MORNING_HREF) };
const LEADS: Partial<Record<Gap, Missing>> = { absent: m("Pas encore de prospect", "Ouvrir Marketing", "/marketing/crm"), vide: m("Aucun lead sur la période", "Voir l'acquisition", "/marketing/acquisition") };
const MISSING: Record<MetricKey, Partial<Record<Gap, Missing>>> = {
  ig_vues: { absent: m("Instagram pas encore relié", "Relier Instagram", CONNECT), vide: m("Pas de relevé sur la période", "Mettre à jour", CONNECT) },
  ig_abonnes: { absent: m("Instagram pas encore relié", "Relier Instagram", CONNECT) },
  pub_depense: { absent: m("Publicité pas encore reliée", "Relier la publicité", CONNECT), vide: m("Pas de dépense relevée sur la période", "Mettre à jour la publicité", CONNECT) },
  cout_lead: { absent: m("Publicité pas encore reliée", "Relier la publicité", CONNECT), vide: m("Pas de dépense relevée sur la période", "Mettre à jour la publicité", CONNECT), resultats: m("Aucun lead sur la période", "Voir l'acquisition", "/marketing/acquisition") },
  leads: LEADS, taux_rdv: LEADS,
  taux_presence: { absent: LEADS.absent, resultats: RESULTS, vide: m("Aucun rendez-vous passé sur la période", "Ouvrir le calendrier", "/marketing/calendrier") },
  taux_closing: { absent: LEADS.absent, resultats: RESULTS, vide: m("Aucun appel tenu sur la période", "Ouvrir le calendrier", "/marketing/calendrier") },
  signe: { absent: LEADS.absent, montant: m("Montant signé à saisir", "Saisir le montant", "/marketing/crm") },
  encaisse: { absent: m("Aucune facture", "Créer une facture", "/finance/factures"), vide: m("Rien d'encaissé", "Voir les encaissements", "/finance/encaissements") },
  retard: { absent: m("Aucune facture", "Créer une facture", "/finance/factures") },
  marge: { absent: m("Aucune facture", "Créer une facture", "/finance/factures"), depenses: m("Aucune dépense notée", "Noter une dépense", "/finance/depenses"), vide: m("Rien d'encaissé sur la période", "Voir les factures", "/finance/factures") },
  treso: { compte: m("Compte de l'agence pas encore ajouté", "Ajouter le compte", MONEY), solde: m("Solde de l'agence à saisir", "Saisir le solde", MONEY), depenses: m("Pas encore un mois complet de dépenses", "Noter une dépense", "/finance/depenses"), releve: m("Premier relevé d'Airwallex attendu", "Voir la connexion", `${CONNECT}#airwallex`) },
  verse: { absent: m("Pas encore de versement noté", "Noter un versement", MONEY) },
  epargne: { absent: m("Comptes pas encore ajoutés", "Ajouter mes comptes", MONEY), solde: m("Soldes à saisir", "Saisir mes soldes", MONEY), vide: m("Un deuxième relevé de solde", "Mettre à jour mes soldes", MONEY), maj: m("Soldes pas mis à jour sur la période", "Mettre à jour mes soldes", MONEY), dette: m("Une dette ajoutée pendant la période", "Voir mes comptes", MONEY) },
  liberte: { absent: m("Comptes pas encore ajoutés", "Ajouter mes comptes", MONEY), solde: m("Solde de ton argent disponible à saisir", "Saisir mes soldes", MONEY), budget: m("Tes dépenses du mois pour vivre", "Dire ce que je dépense", GOALS) },
  fortune: { absent: m("Comptes pas encore ajoutés", "Ajouter mes comptes", MONEY), solde: m("Soldes à saisir", "Saisir mes soldes", MONEY) },
  sommeil: MORNING, energie: MORNING, activite: MORNING, pas: WATCH, recuperation: WATCH, vfc: WATCH, fc_repos: WATCH,
};
/** L'iPhone envoie déjà, sans ces mesures-là : c'est une montre qui manque, pas un réglage. */
const NO_WATCH = m("Mesuré par une montre, pas par l'iPhone seul", "Voir la connexion", CONNECT);
export const DOWN = m("Lecture impossible pour le moment", "Réessayer", "/cockpit");
/** `waiting` : des rendez-vous passés attendent leur résultat. `linked` : Apple Santé envoie déjà. null : rien à faire (personne ne te doit d'argent). */
export function missingFor(key: MetricKey, gap: Gap | null, waiting: boolean, linked = false): Missing | null {
  if (!gap || gap === "rien_du") return null;
  if (gap === "panne") return DOWN;
  if (gap === "absent" && linked && (key === "vfc" || key === "fc_repos" || key === "recuperation")) return NO_WATCH;
  if (gap === "vide" && waiting && (key === "taux_presence" || key === "taux_closing")) return RESULTS;
  return MISSING[key][gap] ?? m("Pas encore de donnée", "Voir les connexions", CONNECT);
}
