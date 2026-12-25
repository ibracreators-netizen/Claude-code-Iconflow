import { METRICS, METRIC_KEYS } from "@/lib/cockpit/catalogue";
import {
  DEFAULT_COCKPIT_PREFS, ZONE_FROM, ACCOUNT_KINDS,
  type Account, type AccountKind, type CockpitView, type Metric, type MetricKey, type Point, type Score, type WindowKey, type Zone,
} from "@/lib/cockpit/types";
import { addDays, dayOf } from "@/lib/finance/calc";
import type { CockpitSetup } from "./view";

/* Exemple écrit à la main, fictif, pour dessiner l'écran. Il disparaît avec view.ts quand la vraie lecture arrive. */

const zone = (pct: number | null): Zone | null => (pct === null ? null : pct >= ZONE_FROM.vert ? "vert" : pct >= ZONE_FROM.orange ? "orange" : "rouge");
const score = (value: number | null, known: number, total: number, says: string): Score => ({ value, zone: zone(value), known, total, says });
const short = (d: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

function history(today: string, days: number, values: (number | null)[]): Point[] {
  return values.map((value, i) => { const to = addDays(today, -days * (values.length - 1 - i)); return { label: `${short(addDays(to, 1 - days))} – ${short(to)}`, day: to, value }; });
}
type Seed = Partial<Metric> & { says: string; h?: (number | null)[] };
const GO = {
  leads: { label: "Marketing", href: "/marketing/crm" }, kpi: { label: "Marketing › KPI", href: "/marketing/kpi" }, agenda: { label: "Marketing › Calendrier", href: "/marketing/calendrier" },
  ventes: { label: "Finance › Ventes signées", href: "/finance/ventes" }, encaisse: { label: "Finance › Encaissements", href: "/finance/encaissements" }, factures: { label: "Finance › Factures", href: "/finance/factures" },
  finance: { label: "Finance", href: "/finance" }, argent: { label: "Mon argent", href: "/cockpit/argent" }, liens: { label: "Claude", href: "/cockpit/connexions" }, sante: { label: "Apple Santé", href: "/cockpit/connexions" }, toi: { label: "Saisi par toi", href: null },
};
function metrics(today: string, w: number, seeds: Partial<Record<MetricKey, Seed>>, at: string | null): Record<MetricKey, Metric> {
  return Object.fromEntries(METRIC_KEYS.map((key) => {
    const d = METRICS[key], s: Seed = seeds[key] ?? { says: "Pas encore de chiffre." }, { h, ...rest } = s, pct = rest.pct ?? null;
    return [key, {
      key, label: d.label, pillar: d.pillar, stage: d.stage, unit: d.unit, value: null, before: null, usual: null, target: null, basis: null, pct, zone: zone(pct), counts: null, detail: null,
      rule: d.rule, history: history(today, d.pillar === "sante" ? 7 : w, h ?? Array(12).fill(null)), source: { label: "", href: null, at }, missing: null, counted: true, ...rest,
    } satisfies Metric];
  })) as Record<MetricKey, Metric>;
}
const account = (id: string, name: string, kind: AccountKind, position: number): Account => ({ id, name, kind, position, closed_on: null, created_at: "2026-06-02T08:00:00Z", updated_at: "2026-12-20T08:00:00Z" });

export function exemple(window: WindowKey): CockpitView {
  const now = new Date(), today = dayOf(now), at = now.toISOString(), w = Number(window), week = addDays(today, -5);
  const list = [
    { account: account("c1", "Compte courant BNP", "courant", 0), amount: 3420, day: week }, { account: account("c2", "Livret A", "epargne", 1), amount: 1900, day: week },
    { account: account("c3", "PEA Bourse Direct", "placement", 2), amount: 24600, day: week }, { account: account("c4", "Bitcoin", "crypto", 3), amount: 6150, day: week },
    { account: account("c5", "Prêt voiture", "dette", 4), amount: 8200, day: week }, { account: account("c6", "Qonto agence", "pro", 5), amount: 14200, day: week },
  ];
  return {
    today, window,
    score: score(42, 18, 20, "Ton agence tourne bien, mais il t'en reste peu : c'est ton argent perso qui tire le score vers le bas."),
    pillars: {
      sante: score(52, 6, 6, "Tu dors 5 h 50 par nuit : c'est ce qui pèse le plus."),
      business: score(70, 9, 10, "Tu encaisses bien. C'est la prise de rendez-vous qui freine."),
      argent: score(33, 3, 3, "Tu tiendrais 1,9 mois sans rentrée d'argent."),
    },
    says: "Tu es en petite forme et tu as 3 rendez-vous aujourd'hui : protège ta soirée. L'agence encaisse bien, mais peu de leads prennent rendez-vous.",
    read: null,
    weak: {
      key: "taux_rdv", label: "Prise de rendez-vous", pct: 31, href: "/marketing/crm",
      says: "7 leads sur 24 ont pris rendez-vous. D'habitude, c'est 6 sur 10.",
      lever: { from: 29, to: 62, signed: 11000, cash: 9400, you: 2500, says: "Environ, par mois, si tu reviens à ta normale. Calculé sur tes propres chiffres des 90 derniers jours." },
    },
    chain: "Pour 10 leads : 4 rendez-vous, 3 présents, 1 vente, 3 100 € signés. 100 € de pub t'amènent 2 leads.",
    passages: [
      { from: "leads", to: "rdv", n: 7, of: 24, rate: 7 / 24 }, { from: "rdv", to: "presents", n: 6, of: 7, rate: 6 / 7 },
      { from: "presents", to: "ventes", n: 3, of: 6, rate: 0.5 }, { from: "ventes", to: "encaisse", n: 2, of: 3, rate: 2 / 3 },
    ],
    speed: { sign: 16, cash: 9, says: "Il te faut 16 jours pour signer un lead, puis 9 jours pour être payé." },
    metrics: metrics(today, w, {
      ig_vues: { value: 48200, before: 39100, usual: 41800, pct: 77, basis: "normale", says: "48 200 vues, plus que d'habitude : on te voit.", h: [21000, 26500, 24000, 31000, 29800, 35200, 33100, 40200, 38600, 46100, 39100, 48200], source: { ...GO.liens, at } },
      ig_abonnes: { value: 6140, before: 5930, usual: 5700, detail: "+ 210 sur la période", says: "210 personnes de plus te suivent.", h: [4300, 4410, 4560, 4700, 4820, 4990, 5130, 5290, 5460, 5710, 5930, 6140], source: { ...GO.liens, at } },
      pub_depense: { value: 1150, before: 1080, usual: 1100, says: "Un budget stable : c'est le coût par lead qui dit s'il est bien dépensé.", h: [400, 600, 600, 800, 900, 900, 1000, 1000, 1150, 1080, 1080, 1150], source: { ...GO.liens, at } },
      leads: { value: 24, before: 28, usual: 30, pct: 54, basis: "normale", says: "24 leads, 6 de moins que d'habitude. Moins de leads aujourd'hui, c'est moins de ventes dans 16 jours.", h: [12, 15, 18, 17, 22, 25, 27, 31, 29, 33, 28, 24], source: { ...GO.leads, at } },
      cout_lead: { value: 47.9, before: 38.6, usual: 38, pct: 53, basis: "normale", says: "Chaque lead te coûte 48 €, dix de plus que d'habitude : ta pub s'essouffle.", h: [33, 40, 33, 47, 41, 36, 37, 32, 40, 33, 38.6, 47.9], source: { ...GO.liens, at } },
      taux_rdv: { value: 29, before: 57, usual: 62, pct: 31, basis: "normale", counts: { n: 7, of: 24 }, detail: "7 leads sur 24", says: "Deux fois moins de rendez-vous que d'habitude : tes leads refroidissent sans être appelés.", h: [58, 60, 55, 64, 59, 66, 61, 63, 60, 65, 57, 29], source: { ...GO.leads, at } },
      taux_presence: { value: 86, before: 75, usual: 78, pct: 74, basis: "normale", counts: { n: 6, of: 7 }, detail: "6 présents sur 7", says: "Presque tout le monde vient : tes rappels marchent.", h: [70, 71, 74, 72, 78, 80, 76, 79, 82, 77, 75, 86], source: { ...GO.agenda, at } },
      taux_closing: { value: 50, before: 42, usual: 40, pct: 84, basis: "normale", counts: { n: 3, of: 6 }, detail: "3 ventes sur 6 présents", says: "Un présent sur deux signe : quand tu les as en face, tu vends.", h: [30, 33, 28, 36, 35, 41, 38, 40, 37, 41, 42, 50], source: { ...GO.kpi, at } },
      signe: { value: 8400, before: 11600, usual: 11200, target: 12000, pct: 59, basis: "objectif", detail: "3 ventes, 2 800 € en moyenne", says: "Il manque 3 600 € pour ton objectif. Moins de signé, c'est moins d'argent qui rentre dans 9 jours.", h: [4200, 5600, 5000, 8400, 7800, 9600, 9100, 12400, 10200, 13000, 11600, 8400], source: { ...GO.ventes, at } },
      encaisse: { value: 9300, before: 8700, usual: 8900, target: 10000, pct: 90, basis: "objectif", says: "Tu es presque à ton objectif de 10 000 €.", h: [3100, 4800, 5200, 6900, 7000, 8800, 7400, 9900, 9100, 9000, 8700, 9300], source: { ...GO.encaisse, at } },
      retard: { value: 82, before: 70, usual: 74, target: 100, pct: 74, basis: "repere", detail: "1 080 € en retard", says: "Il reste 1 080 € en retard chez un client : une relance suffit souvent.", h: [90, 88, 100, 80, 76, 70, 72, 80, 75, 74, 70, 82], source: { ...GO.factures, at } },
      marge: { value: 41, before: 44, usual: 45, pct: 61, basis: "normale", detail: "3 810 € de résultat", says: "Sur 100 € encaissés, il en reste 41. C'est un peu moins que d'habitude.", h: [38, 40, 42, 45, 44, 48, 46, 47, 43, 46, 44, 41], source: { ...GO.finance, at } },
      treso: { value: 3.4, before: 3.1, usual: 2.9, target: 3, pct: 100, basis: "repere", says: "L'agence tiendrait 3 mois et demi sans encaisser.", h: [null, null, null, null, 1.8, 2, 2.3, 2.4, 2.8, 2.9, 3.1, 3.4], source: { ...GO.argent, at: `${week}T08:00:00Z` } },
      verse: { value: 2500, before: 2500, usual: 2300, target: 3000, pct: 76, basis: "objectif", says: "Tu t'es versé 2 500 €, sur 3 000 € visés.", h: [null, null, 1500, 1500, 1800, 2000, 2000, 2200, 2200, 2500, 2500, 2500], source: { ...GO.toi, at } },
      epargne: { value: 640, before: 1100, usual: 1050, target: 1500, pct: 28, basis: "objectif", says: "Tu gardes 640 € sur 2 500 € versés : le reste part en dépenses.", h: [null, null, null, null, null, null, 700, 900, 1200, 950, 1100, 640], source: { ...GO.argent, at: `${week}T08:00:00Z` } },
      liberte: { value: 1.9, before: 1.8, usual: 1.7, target: 6, pct: 18, basis: "repere", says: "Tu tiendrais moins de 2 mois sans rentrée d'argent. Vise 6 mois de côté.", h: [null, null, null, null, null, 1.2, 1.3, 1.5, 1.6, 1.7, 1.8, 1.9], source: { ...GO.argent, at: `${week}T08:00:00Z` } },
      fortune: { value: 27870, before: 27230, usual: 25900, says: "640 € de plus qu'il y a 30 jours. La plus grosse part est placée.", h: [null, null, null, null, null, 22100, 22800, 23700, 24900, 26130, 27230, 27870], source: { ...GO.argent, at: `${week}T08:00:00Z` } },
      sommeil: { value: 5.83, before: 6.4, usual: 6.6, target: 7, pct: 53, basis: "repere", detail: "6 nuits notées sur 7", says: "5 h 50 par nuit : il te manque plus d'une heure.", h: [6.9, 7.1, 6.8, 7, 6.6, 6.7, 7.2, 6.5, 6.9, 6.6, 6.4, 5.83], source: { ...GO.sante, at } },
      recuperation: { value: 47, before: 58, usual: 61, pct: 47, basis: "mesure", detail: "6 jours notés sur 7", says: "Ton corps récupère à moitié. Une nuit de plus de 7 h aide souvent.", h: [66, 70, 62, 68, 60, 63, 71, 59, 64, 61, 58, 47], source: { ...GO.sante, at } },
      vfc: { value: 49, before: 53, usual: 55, pct: 56, basis: "normale", detail: "6 jours notés sur 7", says: "Un peu sous ta normale de 55 ms.", h: [56, 57, 54, 58, 55, 54, 58, 53, 56, 55, 53, 49], source: { ...GO.sante, at } },
      fc_repos: { value: 57, before: 55, usual: 55, pct: 58, basis: "normale", detail: "6 jours notés sur 7", says: "Ton cœur bat 2 fois de plus par minute que d'habitude.", h: [55, 54, 55, 54, 55, 56, 54, 55, 55, 55, 55, 57], source: { ...GO.sante, at } },
      activite: { value: 95, before: 140, usual: 150, target: 150, pct: 50, basis: "repere", says: "95 minutes sur 150 : une marche de 30 minutes deux fois cette semaine et tu y es.", h: [160, 150, 180, 140, 155, 170, 165, 120, 150, 160, 140, 95], source: { ...GO.sante, at } },
      energie: { value: 3.4, before: 3.6, usual: 3.8, pct: 68, basis: "mesure", detail: "5 matins notés sur 7", says: "Tu te sens plutôt bien, malgré tes nuits courtes.", h: [4, 4.1, 3.9, 4, 3.7, 3.8, 4.2, 3.6, 3.9, 3.8, 3.6, 3.4], source: { ...GO.toi, at } },
    }, at),
    links: {
      weeks: 17, needed: 8, says: "Calculé sur 17 semaines.",
      found: [
        { health: "sommeil", outcome: "rdv", weeks: 17, strength: 0.71, solid: true, high: { health: 7.2, outcome: 4.2 }, low: { health: 6.1, outcome: 2.1 }, says: "Tes semaines à plus de 6 h 45 de sommeil : 4,2 rendez-vous tenus en moyenne, contre 2,1 les autres. Un lien, pas une preuve." },
        { health: "activite", outcome: "signe", weeks: 17, strength: 0.54, solid: false, high: { health: 172, outcome: 3100 }, low: { health: 104, outcome: 2300 }, says: "Tes semaines les plus actives : 3 100 € signés en moyenne, contre 2 300 € les autres. Un lien, pas une preuve." },
      ],
    },
    wealth: {
      net: 27870, liquid: 5320, debts: 8200, asOf: week, accounts: list,
      byKind: ([["placement", 24600], ["crypto", 6150], ["courant", 3420], ["epargne", 1900]] as const).map(([kind, amount]) => ({ kind, label: ACCOUNT_KINDS[kind], amount })),
      history: history(today, w, [null, null, null, null, null, 22100, 22800, 23700, 24900, 26130, 27230, 27870]),
    },
    day: { appointments: 3, checkin: { sommeil: null, energie: null, activite: null } },
    sources: [
      { key: "marketing", label: "Marketing", state: "ok", detail: "Lu en direct", at, href: "/marketing/crm" }, { key: "finance", label: "Finance", state: "ok", detail: "Lu en direct", at, href: "/finance" },
      { key: "instagram", label: "Instagram", state: "ok", detail: "Hier, par Claude", at, href: "/cockpit/connexions" }, { key: "pub", label: "Publicité", state: "ancien", detail: "Il y a 6 jours, par Claude", at, href: "/cockpit/connexions" },
      { key: "sante", label: "Santé", state: "ok", detail: "Ce matin, par Apple Santé", at, href: "/cockpit/connexions" }, { key: "argent", label: "Argent perso", state: "ok", detail: "Soldes d'il y a 5 jours", at: `${week}T08:00:00Z`, href: "/cockpit/argent" },
    ],
  };
}

/** Premier jour : Marketing et Finance ont déjà quelques chiffres, tout le reste est à allumer. */
export function premierJour(window: WindowKey): CockpitView {
  const now = new Date(), today = dayOf(now), at = now.toISOString(), h = (...v: number[]) => [...Array(12 - v.length).fill(null), ...v] as (number | null)[];
  const relie = { text: "Relie Instagram et la pub pour voir ce chiffre.", label: "Relier", href: "/cockpit/connexions" }, soldes = { text: "Ajoute tes comptes pour voir ce chiffre.", label: "Ajouter mes comptes", href: "/cockpit/argent" }, nuit = { text: "Note ta nuit, ou relie Apple Santé.", label: "Relier Apple Santé", href: "/cockpit/connexions" };
  const none = (missing: Metric["missing"]): Seed => ({ missing, says: missing!.text });
  return {
    today, window,
    score: score(null, 4, 20, "Il manque ta santé ou ton argent perso pour calculer ton score."),
    pillars: { sante: score(null, 0, 6, "Note ta première nuit pour l'allumer."), business: score(63, 4, 10, "Ça démarre : il faudra quelques semaines pour connaître ta normale."), argent: score(null, 0, 3, "Ajoute tes comptes pour l'allumer.") },
    says: "Ton agence est déjà là. Ajoute ta santé ou ton argent perso, et ton score s'allume.",
    read: null, weak: null, chain: null,
    passages: [{ from: "leads", to: "rdv", n: 4, of: 9, rate: 4 / 9 }, { from: "rdv", to: "presents", n: 2, of: 3, rate: 2 / 3 }, { from: "presents", to: "ventes", n: 1, of: 2, rate: 0.5 }, { from: "ventes", to: "encaisse", n: 1, of: 1, rate: 1 }],
    speed: { sign: null, cash: null, says: null },
    metrics: metrics(today, Number(window), {
      ig_vues: none(relie), ig_abonnes: none(relie), pub_depense: none(relie), cout_lead: none(relie),
      leads: { value: 9, before: 6, usual: 6, pct: 100, basis: "normale", says: "9 leads, 3 de plus que la période d'avant.", h: h(6, 9), source: { ...GO.leads, at } },
      taux_rdv: { value: 44, counts: { n: 4, of: 9 }, detail: "4 leads sur 9", says: "4 leads sur 9 ont pris rendez-vous. Je pourrai comparer dès la prochaine période.", h: h(44), source: { ...GO.leads, at } },
      taux_presence: { value: 67, counts: { n: 2, of: 3 }, detail: "2 présents sur 3", says: "3 rendez-vous passés : c'est trop peu pour juger.", h: h(67), source: { ...GO.agenda, at } },
      taux_closing: { value: 50, counts: { n: 1, of: 2 }, detail: "1 vente sur 2 présents", says: "2 présents : c'est trop peu pour juger.", h: h(50), source: { ...GO.kpi, at } },
      signe: { value: 2900, before: 3800, usual: 3800, pct: 51, basis: "normale", detail: "1 vente", says: "900 € de moins que la période d'avant.", h: h(3800, 2900), source: { ...GO.ventes, at } },
      encaisse: { value: 2100, before: 3600, usual: 3600, pct: 39, basis: "normale", says: "Moins d'argent rentré que la période d'avant : regarde ce qui reste à encaisser.", h: h(3600, 2100), source: { ...GO.encaisse, at } },
      retard: { value: 100, target: 100, pct: 100, basis: "repere", says: "Personne ne te paie en retard.", h: h(100), source: { ...GO.factures, at } },
      marge: { value: 52, detail: "1 090 € de résultat", says: "Sur 100 € encaissés, il en reste 52. Je pourrai comparer dès la prochaine période.", h: h(52), source: { ...GO.finance, at } },
      treso: none({ text: "Ajoute le solde du compte de l'agence.", label: "Ajouter le compte", href: "/cockpit/argent" }),
      verse: none(soldes), epargne: none(soldes), liberte: none(soldes), fortune: none(soldes),
      sommeil: none(nuit), recuperation: none(nuit), vfc: none(nuit), fc_repos: none(nuit), activite: none(nuit), energie: none(nuit),
    }, at),
    links: { found: [], weeks: 0, needed: 8, says: "Encore 8 semaines de mesures et je pourrai te dire si ton sommeil joue sur tes ventes." },
    wealth: { net: null, liquid: null, debts: 0, asOf: null, byKind: [], accounts: [], history: history(today, Number(window), Array(12).fill(null)) },
    day: { appointments: 1, checkin: { sommeil: null, energie: null, activite: null } },
    sources: [
      { key: "marketing", label: "Marketing", state: "ok", detail: "Lu en direct", at, href: "/marketing/crm" }, { key: "finance", label: "Finance", state: "ok", detail: "Lu en direct", at, href: "/finance" },
      { key: "instagram", label: "Instagram", state: "absent", detail: "Pas encore relié", at: null, href: "/cockpit/connexions" }, { key: "pub", label: "Publicité", state: "absent", detail: "Pas encore reliée", at: null, href: "/cockpit/connexions" },
      { key: "sante", label: "Santé", state: "absent", detail: "Aucune nuit notée", at: null, href: "/cockpit/connexions" }, { key: "argent", label: "Argent perso", state: "absent", detail: "Aucun compte", at: null, href: "/cockpit/argent" },
    ],
  };
}

/** Les cas rares : Finance ne répond pas, rien ne freine, le point du matin est noté, Claude a écrit sa lecture. */
export function enPanne(window: WindowKey): CockpitView {
  const v = exemple(window);
  for (const k of ["encaisse", "retard", "marge"] as const) Object.assign(v.metrics[k], { value: null, before: null, usual: null, pct: null, zone: null, detail: null, history: v.metrics[k].history.map((p) => ({ ...p, value: null })), says: "Finance ne répond pas.", missing: { text: "Finance ne répond pas en ce moment.", label: "Ouvrir Finance", href: "/finance" } });
  return {
    ...v, weak: null, day: { appointments: 0, checkin: { sommeil: 6.25, energie: 3, activite: null } },
    read: { day: v.today, source: "claude", updated_at: new Date().toISOString(), body: "Tu as signé 3 clients ce mois-ci et ton closing monte. Le vrai sujet, c'est l'entrée : 24 leads, et seulement 7 rendez-vous. La semaine où tu as rappelé dans l'heure, tu avais deux fois plus de rendez-vous.\n\nCôté forme, tu dors moins de 6 h depuis dix jours. Ce soir, coupe à 23 h. Et avant midi, relance le client qui te doit 1 080 €." },
    sources: v.sources.map((s) => (s.key === "finance" ? { ...s, state: "panne", detail: "La lecture a échoué. Tes autres chiffres sont là." } : s)),
  };
}

export const exempleReglages = (): CockpitSetup => ({
  settings: { targets: { signe: 12000, encaisse: 10000, verse: 3000, epargne: 1500 }, prefs: { ...DEFAULT_COCKPIT_PREFS, monthly_spend: 2800 } },
  connections: [{ provider: "sante", account: null, expires_at: null, last_sync_at: new Date().toISOString(), last_error: null, created_at: "2026-11-02T08:00:00Z" }],
  channels: ["@iconflow.fr", "@ibra.iconflow", "Iconflow PUB"],
  sharing: { others: [{ id: "00000000-0000-4000-8000-000000000002", name: "Ibra (second compte)", email: "second@exemple.test" }], opened: [], from: null },
});
export const premierJourReglages = (): CockpitSetup => ({
  settings: { targets: {}, prefs: { ...DEFAULT_COCKPIT_PREFS } }, connections: [], channels: [], sharing: { others: [], opened: [], from: null },
});
