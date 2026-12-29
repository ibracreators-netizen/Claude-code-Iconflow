/**
 * IconFlow Cockpit : le modèle. Une seule page relie l'agence (Marketing, Finance), la santé et l'argent personnel, du
 * premier contact jusqu'à la fortune. Ce fichier est le contrat entre la lecture des données (load.ts), le calcul
 * (engine.ts, sans dépendance serveur) et l'écran.
 */
import type { Expense, FinancePrefs, Sale } from "@/lib/finance/types";
import type { BankSummary } from "@/lib/finance/bank-types";
import type { WhopSummary } from "@/lib/finance/whop-bank";
import type { Ledger } from "@/lib/finance/calc";
import type { AdInsight, FactAppointment, FactProspect } from "@/lib/marketing/funnel";
import type { Stage as PipelineStage } from "@/lib/marketing/types";

export const COCKPIT_MIGRATION = "0031_cockpit.sql";

/** Les trois piliers du score. L'ordre raconte l'histoire : la santé porte l'agence, l'agence remplit la poche. */
export const PILLARS = { sante: "Santé", business: "Business", argent: "Argent perso" } as const;
export type Pillar = keyof typeof PILLARS;
/** Les étapes de la chaîne, du premier contact à la fortune. */
export const STAGES = { attirer: "Attirer", vendre: "Vendre", encaisser: "Encaisser", toi: "Pour toi" } as const;
export type StageKey = keyof typeof STAGES;

/** Mêmes seuils que la récupération de WHOOP : vert à partir de 67 %, orange de 34 à 66 %, rouge jusqu'à 33 %. */
export type Zone = "vert" | "orange" | "rouge";
export const ZONE_FROM = { vert: 67, orange: 34 } as const;

/** Fenêtre de la chaîne, en jours glissants. La santé, elle, se lit toujours sur 7 jours. */
export const WINDOWS = { "7": "7 jours", "30": "30 jours", "90": "90 jours" } as const;
export type WindowKey = keyof typeof WINDOWS;

export type Unit = "eur" | "nombre" | "pct" | "heures" | "minutes" | "mois" | "note" | "bpm" | "ms" | "pas" | "jours";

/** Lecture d'une source : réussie, ou impossible avec sa raison. Jamais une liste vide à la place d'une panne. */
export type Part<T> = { ok: true; data: T } | { ok: false; message: string };

/* ─── Ce qui est saisi ou reçu ─────────────────────────────────────────── */

/** Mesures gardées par le cockpit : une valeur par jour, et par compte relié quand il y en a plusieurs. */
export const MEASURES = {
  // Instagram et publicité (par compte). `flux` : s'additionne sur la période. `etat` : la dernière valeur compte.
  ig_vues: { label: "Vues Instagram", unit: "nombre", kind: "flux", max: 1e9, scope: "agence" },
  ig_abonnes: { label: "Abonnés Instagram", unit: "nombre", kind: "etat", max: 1e9, scope: "agence" },
  ig_visites: { label: "Visites du profil Instagram", unit: "nombre", kind: "flux", max: 1e9, scope: "agence" },
  pub_depense: { label: "Dépense publicitaire", unit: "eur", kind: "flux", max: 1e7, scope: "agence" },
  pub_clics: { label: "Clics sur la publicité", unit: "nombre", kind: "flux", max: 1e9, scope: "agence" },
  pub_leads: { label: "Leads déclarés par la publicité", unit: "nombre", kind: "flux", max: 1e6, scope: "agence" },
  // Santé (une valeur par jour ; une nuit compte pour le jour du réveil).
  sommeil: { label: "Sommeil", unit: "heures", kind: "moyenne", max: 24, scope: "sante" },
  recuperation: { label: "Récupération", unit: "pct", kind: "moyenne", max: 100, scope: "sante" },
  vfc: { label: "Variabilité cardiaque (VFC)", unit: "ms", kind: "moyenne", max: 400, scope: "sante" },
  fc_repos: { label: "Fréquence cardiaque au repos", unit: "bpm", kind: "moyenne", max: 220, scope: "sante" },
  activite: { label: "Activité physique", unit: "minutes", kind: "flux", max: 1440, scope: "sante" },
  pas: { label: "Pas", unit: "pas", kind: "moyenne", max: 200000, scope: "sante" },
  energie: { label: "Énergie ressentie", unit: "note", kind: "moyenne", max: 5, scope: "sante" },
  // Argent personnel.
  verse: { label: "Versé sur ton compte perso", unit: "eur", kind: "flux", max: 1e8, scope: "argent" },
} as const satisfies Record<string, { label: string; unit: Unit; kind: "flux" | "etat" | "moyenne"; max: number; scope: "agence" | "sante" | "argent" }>;
export type MeasureKey = keyof typeof MEASURES;
export const MEASURE_SOURCES = { toi: "Saisi par toi", claude: "Claude", sante: "Apple Santé", whoop: "WHOOP", meta: "Meta" } as const;
export type MeasureSource = keyof typeof MEASURE_SOURCES;
export interface Measure { key: MeasureKey; account: string; day: string; value: number; source: MeasureSource; updated_at: string }

export const ACCOUNT_KINDS = {
  pro: "Compte de l'agence", courant: "Compte courant", epargne: "Épargne disponible", placement: "Placements (PEA, assurance-vie…)",
  crypto: "Crypto", immobilier: "Immobilier", autre: "Autre bien", dette: "Dette (crédit, prêt)",
} as const;
export type AccountKind = keyof typeof ACCOUNT_KINDS;
/** Argent personnel disponible tout de suite. Le compte de l'agence n'est jamais compté dans l'argent personnel. */
export const LIQUID: readonly AccountKind[] = ["courant", "epargne"];
export interface Account { id: string; name: string; kind: AccountKind; position: number; closed_on: string | null; created_at: string; updated_at: string }
/** Solde d'un compte un jour donné, en euros. Une dette s'écrit en positif. */
export interface Balance { account_id: string; day: string; amount: number; source: "toi" | "claude"; updated_at: string }

export interface CockpitPrefs {
  /** Chiffres que tu ne veux pas compter dans tes scores (ils restent affichés). */
  off: MetricKey[];
  /** Comptes Instagram ou publicitaires à ne pas compter. */
  accounts_off: string[];
  /** Ce que tu dépenses par mois pour vivre : sert au nombre de mois de liberté. */
  monthly_spend: number | null;
  /** Claude peut-il lire ta santé et ton argent personnel par le jeton du cockpit ? Non par défaut. */
  claude_private: boolean;
}
export const DEFAULT_COCKPIT_PREFS: CockpitPrefs = { off: [], accounts_off: [], monthly_spend: null, claude_private: false };
/** Objectifs choisis par toi, par chiffre. Absent : le repère du catalogue, sinon ta normale. */
export type Targets = Partial<Record<MetricKey, number>>;
export interface CockpitSettings { targets: Targets; prefs: CockpitPrefs }

export type Provider = "sante" | "whoop" | "meta";
/**
 * État d'une connexion, sans son secret. `account` : le compte relié ; pour la santé, ce que contenait le dernier envoi reçu
 * (« sommeil, pas »). `updated_at` : dernier envoi, reçu ou refusé.
 */
export interface Connection { provider: Provider; account: string | null; expires_at: string | null; last_sync_at: string | null; last_error: string | null; created_at: string; updated_at?: string | null }
/** Lecture du jour écrite par Claude (outil cockpit_mot_du_jour). */
export interface DailyRead { day: string; body: string; source: "claude" | "toi"; updated_at: string }

/* ─── Ce que le calcul reçoit ──────────────────────────────────────────── */

export interface MarketingFacts { prospects: FactProspect[]; appointments: FactAppointment[]; stages: PipelineStage[]; insights: AdInsight[] }
/** Le compte de l'agence relié à Finance, en euros. */
export interface BankFacts { label: string; balances: { day: string; amount: number }[]; summary: BankSummary }
export interface FinanceFacts { ledger: Ledger; expenses: Expense[]; sales: Sale[]; prefs: FinancePrefs; /** Absent ou null : aucune banque reliée. */ bank?: BankFacts | null; /** Elle est peut-être reliée, mais sa lecture en base a échoué : ne rien additionner sans elle. */ bank_down?: boolean; /** Absent ou null : Whop n'est pas relié. */ whop?: WhopSummary | null; /** Relié, mais éteint dans les réglages. */ whop_off?: boolean }
export interface PersonalFacts { measures: Measure[]; accounts: Account[]; balances: Balance[]; read: DailyRead | null; connections: Connection[] }
export interface CockpitFacts {
  /** Aujourd'hui (AAAA-MM-JJ, heure de Paris) et maintenant (ISO). */
  today: string; now: string; window: WindowKey;
  marketing: Part<MarketingFacts>; finance: Part<FinanceFacts>; personal: Part<PersonalFacts>;
  settings: CockpitSettings;
}

/* ─── Ce que l'écran affiche ───────────────────────────────────────────── */

export type MetricKey =
  | "ig_vues" | "ig_abonnes" | "pub_depense" | "leads" | "cout_lead"
  | "taux_rdv" | "taux_presence" | "taux_closing" | "signe"
  | "encaisse" | "retard" | "marge" | "treso"
  | "verse" | "epargne" | "liberte" | "fortune"
  | "sommeil" | "recuperation" | "vfc" | "fc_repos" | "activite" | "pas" | "energie";

/** À quoi le chiffre est comparé pour donner son pourcentage. `mesure` : c'est déjà un pourcentage (récupération, énergie). */
export type Basis = "objectif" | "repere" | "normale" | "mesure";
export interface Point { label: string; day: string; value: number | null }
export interface Metric {
  key: MetricKey; label: string; pillar: Pillar; stage: StageKey | null; unit: Unit;
  value: number | null;
  /** Période précédente de même durée, et ta normale (moyenne des trois périodes précédentes qui ont des données). */
  before: number | null; usual: number | null;
  target: number | null; basis: Basis | null;
  /** 0 à 100. null : jamais jugé (information), pas assez de données, ou pas encore de repère. */
  pct: number | null; zone: Zone | null;
  /** Pour un taux : combien sur combien. */
  counts: { n: number; of: number } | null;
  /** Précision à côté du chiffre : « 3 ventes », « dont 2 en retard ». */
  detail: string | null;
  /** Ce que dit ce chiffre, en une phrase simple, reliée au maillon suivant quand c'est utile. Jamais vide. */
  says: string;
  /** Comment il est calculé (info-bulle). */
  rule: string;
  /** Douze périodes de même durée, la plus ancienne d'abord (santé : douze semaines). */
  history: Point[];
  source: { label: string; href: string | null; at: string | null };
  /** Rien à afficher : ce qui manque, et le geste qui règle le problème. */
  missing: { text: string; label: string; href: string } | null;
  /** Mesuré par une montre et jamais reçu : on n'en montre pas la case, il ne pourrait pas la remplir. */
  hidden?: boolean;
  /** Santé : plus rien de noté cette semaine, la valeur est celle de la dernière semaine connue (dernier jour noté). */
  asOf?: string | null;
  /** Compte-t-il dans le score de son pilier ? (réglage « ne pas compter ») */
  counted: boolean;
}

export interface Score {
  value: number | null; zone: Zone | null;
  /** Chiffres jugés, sur ceux qui pourraient l'être : « calculé sur 6 chiffres sur 11 ». */
  known: number; total: number;
  says: string;
}
/** Le maillon qui freine le plus la chaîne, et ce que son retour à la normale rapporterait, sur tes propres chiffres. */
export interface WeakLink { key: MetricKey; label: string; pct: number; says: string; lever: { from: number; to: number; signed: number | null; cash: number | null; you: number | null; says: string } | null; href: string | null }
/** Passage d'une étape à la suivante, pour le dessin de la chaîne. */
export interface Passage { from: "leads" | "rdv" | "presents" | "ventes"; to: "rdv" | "presents" | "ventes" | "encaisse"; n: number; of: number; rate: number | null }
/** Lien observé entre une semaine de santé et une semaine d'agence. */
export interface HealthLink { health: MeasureKey; outcome: "rdv" | "ventes" | "signe"; weeks: number; strength: number; /** Peu de chances que ce soit le hasard. Sinon : une piste à confirmer. */ solid: boolean; high: { health: number; outcome: number }; low: { health: number; outcome: number }; says: string }
export interface Wealth {
  net: number | null; liquid: number | null; debts: number; asOf: string | null;
  byKind: { kind: AccountKind; label: string; amount: number }[];
  /** `replaced` : saisi à la main, mais c'est le compte relié à Finance. Affiché, plus compté. */
  accounts: { account: Account; amount: number | null; day: string | null; replaced?: boolean }[];
  history: Point[];
}
export interface SourceState { key: "marketing" | "finance" | "instagram" | "pub" | "sante" | "argent"; label: string; state: "ok" | "ancien" | "absent" | "panne"; detail: string; at: string | null; href: string }

export interface Checkin { sommeil: number | null; energie: number | null; activite: number | null }
export interface CockpitView {
  today: string; window: WindowKey;
  score: Score; pillars: Record<Pillar, Score>;
  /** Chaque étape de la chaîne en un pourcentage : moyenne pondérée de ses chiffres jugés. null : rien à juger encore. */
  stages?: Record<StageKey, { pct: number | null; zone: Zone | null; known: number }>;
  /** La phrase du jour, calculée. `read` : celle de Claude, si elle date d'aujourd'hui ou d'hier. */
  says: string; read: DailyRead | null;
  weak: WeakLink | null;
  /** « Pour 10 leads : 4 rendez-vous, 3 présents, 1 vente… » : toute la chaîne en une phrase. null si trop peu de données. */
  chain: string | null; passages: Passage[];
  /** Jours médians du lead à la signature, puis de la signature à l'encaissement. */
  speed: { sign: number | null; cash: number | null; says: string | null };
  metrics: Record<MetricKey, Metric>;
  links: { found: HealthLink[]; weeks: number; needed: number; says: string };
  wealth: Wealth;
  /** Le compte de l'agence relié (Airwallex) : son solde, et l'argent reçu qui attend encore sa facture. */
  bank?: (BankSummary & { href: string; says: string }) | null;
  /** Whop : ce que les clients y ont payé ce mois-ci, et ce qui attend encore sa facture. */
  whop?: (WhopSummary & { href: string; says: string }) | null;
  whop_off?: boolean;
  /** Aujourd'hui dans l'agenda, et ce qui a déjà été noté ce matin. */
  day: {
    appointments: number; checkin: Checkin;
    /** Ce matin, hier et avant-hier : une matinée oubliée se rattrape. */
    mornings?: (Checkin & { day: string })[];
    /** Les pas arrivent tout seuls : plus la peine de demander l'activité. */
    steps?: boolean;
  };
  sources: SourceState[];
}
