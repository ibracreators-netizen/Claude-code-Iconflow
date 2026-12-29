/**
 * Encaissé et chiffre signé DÉCLARÉS chaque jour par les closers dans les KPI de Marketing, lus pour Finance.
 *
 * Même agrégation que Marketing › KPI › Closers : mêmes saisies (comptes et liens personnels), mêmes personnes retenues
 * (`closerPeople`), mêmes totaux (`closerReport`). Sur les mêmes jours, les deux applications affichent donc les mêmes
 * chiffres. Ils sont saisis à la main et l'app ne les vérifie pas : on les compare aux paiements reçus, on ne les additionne pas.
 *
 * Module sans dépendance serveur (il lit par l'interface `Db` de Marketing), vérifié par scripts/finance-selfcheck.ts.
 * Les pages passent par marketing-server.ts, qui vérifie le droit avant d'utiliser la clé service.
 */
import { closerPeople, closerReport } from "@/lib/marketing/closer-report";
import type { Db, Filter } from "@/lib/marketing/db";
import { ENTRIES_TABLE, isMissingTable, PEOPLE_TABLE } from "@/lib/marketing/kpi-links";
import type { Member } from "@/lib/marketing/types";
import { addDays, daysBetween, type Range } from "./calc";

export interface DeclaredTotals {
  closes: number;
  /** « Cash collecté » : encaissé ce jour-là, acomptes compris, en euros entiers. Marketing ne demande pas s'il est HT ou TTC. */
  cash: number;
  /** « CA signé » : montant HT des ventes conclues ce jour-là, en euros entiers. */
  signed: number;
  /** Jours différents ayant une saisie. */
  days: number;
}
export interface DeclaredCloser extends DeclaredTotals {
  /** « m:<compte> » ou « l:<personne par lien> » : clé unique pour l'affichage. */
  who: string;
  /** Compte de l'application, à rapprocher de `Sale.closer_id` ; null pour une saisie faite par lien personnel. */
  profile_id: string | null;
  name: string; via_link: boolean;
}
export interface DeclaredFigures extends Range {
  total: DeclaredTotals; closers: DeclaredCloser[];
  /** Ce que ces chiffres ne comptent pas (à afficher) ; null quand tout a été lu. */
  warning: string | null;
}

type Row = { who: string; day: string; metrics: Record<string, unknown> };
type Entry = { day: string; metrics: Record<string, unknown> | null };
/** Saisies lues au plus par source. Au-delà, `warning` le dit : jamais un total faux en silence. */
const READ_MAX = 20_000;

const totals = (rows: Row[]): DeclaredTotals => { const r = closerReport(rows); return { closes: r.totals.closes, cash: r.totals.cash, signed: r.totals.ca_signe, days: r.days }; };

/** `team` : l'équipe de l'espace Marketing (fonction `marketingTeam`). Lève l'erreur de la base si une lecture échoue. */
export async function readDeclared(db: Db, team: readonly Member[], range: Range): Promise<DeclaredFigures> {
  // Comme la page KPI, on lit depuis le début de la période d'avant : un closer qui n'a saisi qu'alors garde sa ligne.
  const prevFrom = addDays(range.from, -(daysBetween(range.from, range.to) + 1)), where: Filter[] = [["gte", "day", prevFrom], ["lte", "day", range.to]];
  const opts = { where, order: ["day", "desc"] as [string, "desc"], limit: READ_MAX }, missing = (e: unknown) => { if (isMissingTable(e)) return null; throw e; };
  const [entries, linkEntries, linkPeople] = await Promise.all([
    db.list<Entry & { profile_id: string }>("marketing_kpi_entries", { ...opts, columns: "id,profile_id,day,metrics" }),
    db.list<Entry & { person_id: string }>(ENTRIES_TABLE, { ...opts, columns: "id,person_id,day,metrics" }).catch(missing),
    // Jamais la colonne « token » : c'est la clé du lien personnel.
    db.list<{ id: string; name: string | null; role: string; active: boolean }>(PEOPLE_TABLE, { columns: "id,name,role,active", order: ["created_at", "asc"], limit: 1000 }).catch(missing),
  ]);
  const rows: Row[] = [
    ...entries.map((e) => ({ who: `m:${e.profile_id}`, day: e.day, metrics: e.metrics ?? {} })),
    ...(linkEntries ?? []).map((e) => ({ who: `l:${e.person_id}`, day: e.day, metrics: e.metrics ?? {} })),
  ];

  // Les personnes, comme `declaredData` (Marketing) : setters et closers, plus quiconque a saisi, même parti ou supprimé.
  const withRows = new Set(rows.map((r) => r.who)), people = new Map<string, { who: string; name: string; role: string }>();
  for (const m of team) if (m.marketing_role === "setter" || m.marketing_role === "closer" || withRows.has(`m:${m.id}`)) people.set(`m:${m.id}`, { who: `m:${m.id}`, name: m.name, role: m.marketing_role ?? (m.admin ? "admin" : "equipe") });
  for (const p of linkPeople ?? []) if (p.active || withRows.has(`l:${p.id}`)) people.set(`l:${p.id}`, { who: `l:${p.id}`, name: p.name ?? "", role: p.role });
  for (const who of withRows) if (!people.has(who)) people.set(who, { who, name: who.startsWith("m:") ? "Ancien membre" : "Personne supprimée", role: "equipe" });

  const { listed } = closerPeople([...people.values()], rows, { from: range.from, to: range.to, prevFrom }), shown = new Set(listed.map((p) => p.who));
  const current = rows.filter((r) => r.day >= range.from && shown.has(r.who));
  const closers = listed.map((p): DeclaredCloser => ({ who: p.who, profile_id: p.who.startsWith("m:") ? p.who.slice(2) : null, name: p.name, via_link: p.who.startsWith("l:"), ...totals(current.filter((r) => r.who === p.who)) }))
    .sort((a, b) => b.closes - a.closes || b.cash - a.cash || b.signed - a.signed || a.name.localeCompare(b.name, "fr"));
  const warning = linkEntries === null || linkPeople === null ? "Les saisies faites par lien personnel ne sont pas comptées : cette partie de Marketing n'est pas encore en place dans la base."
    : entries.length >= READ_MAX || linkEntries.length >= READ_MAX ? "Trop de saisies sur cette période : les plus anciennes ne sont pas comptées. Choisis une période plus courte." : null;
  return { from: range.from, to: range.to, total: totals(current), closers, warning };
}
