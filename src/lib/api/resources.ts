/**
 * API du cockpit fondateur : la couche « ressources », partagée par l'API REST (/api/v1) et par les outils MCP
 * (studio_*). Une seule logique : la même validation, les mêmes lectures, les mêmes écritures, les mêmes réponses.
 *
 * Tout agit comme le compte administrateur du jeton :
 *   • Studio passe par le DataStore de l'app (SupabaseStore avec la clé service en production, DemoStore sans base),
 *     qui tient lui-même le journal d'activité, marqué « via le cockpit (API) » ;
 *   • Marketing passe par l'interface Db et les fonctions du CRM (crm.ts) : la chronologie de chaque prospect garde
 *     l'auteur et la mention du cockpit.
 *
 * Règles :
 *   • chaque écriture est validée strictement (zod) : liste blanche de champs, types, tailles ; jamais d'id, de date de
 *     création ni de champ interne fourni par l'appelant ; les textes sont nettoyés comme ailleurs dans l'app ;
 *   • aucune suppression définitive, aucun envoi de message au client ni d'e-mail ;
 *   • aucune donnée inventée : un chiffre vient des données, sinon il vaut 0 (compte) ou null (taux sans base) ;
 *   • jamais un jeton d'intégration, un mot de passe, un jeton de lien public ni la clé service dans une réponse :
 *     chaque ressource est projetée champ par champ.
 *
 * Sans dépendance serveur (pas de « server-only ») : le script de vérification hors ligne l'utilise tel quel
 * (scripts/cockpit-api-selfcheck.ts).
 */
import { z } from "zod";
import { humanError, type DataStore } from "@/lib/data/store";
import {
  BRIEF_STATUS, CLIENT_STATUS, DOC_KIND, EVENT_KIND, HEALTH, INVOICE_STATUS, INVOICE_TYPE, KNOWLEDGE_CATEGORY, LIVRABLE_KIND, LIVRABLE_STATUS, SEGMENTS, TASK_PRIORITY,
  TASK_STATUS, allowedLivrableTransition, briefTransition, invoiceTotals, type Brief, type BriefConcept, type CalendarEvent, type Client, type Document, type Invoice, type Knowledge, type Livrable, type LivrableItem,
  type PipelineStage, type Task,
} from "@/lib/data/types";
import { recurringRevenue } from "@/lib/data/recurring";
import type { Db, Filter } from "@/lib/marketing/db";
import * as crm from "@/lib/marketing/crm";
import { afterProspectChange, automationSettings } from "@/lib/marketing/automations";
import { closerPeople, closerReport, hasSetterFigures, type CloserReport } from "@/lib/marketing/closer-report";
import { ENTRIES_TABLE, PEOPLE_TABLE, isMissingTable, shiftDay, todayIn } from "@/lib/marketing/kpi-links";
import { cleanText, safeHttpsUrl } from "@/lib/marketing/payments";
import {
  CALL_RESULT, KPI_FIELDS, OUTCOME, PROSPECT_EVENT, STAGE_KIND, TASK_KIND as MK_TASK_KIND, TASK_STATUS as MK_TASK_STATUS,
  type Contact as MkContact, type MarketingTask, type Member, type Prospect, type ProspectEvent, type Stage,
} from "@/lib/marketing/types";
import { conceptContent, createBriefWithConcepts, mergeConceptContent } from "./brief-create";

/* ═══════════════════════════ Contexte ═══════════════════════════ */

/** Un appel à venir (rendez-vous de l'app ou agenda Google), tel que l'API le rend. */
export interface CallView { debut: string; fin: string; titre: string; detail: string | null; membre: string | null; source: "app" | "google"; origine: string | null; lien_visio: string | null }

/** Ce dont la couche a besoin pour agir comme l'administrateur du jeton. Construit côté serveur (ou par la vérification hors ligne). */
export interface ApiContext {
  account: { id: string; name: string };
  /** Vrai sans base reliée : les réponses le disent (données de démonstration). */
  demo: boolean;
  appUrl: string;
  now: () => Date;
  /** Studio, au nom du compte ; le journal d'activité porte « via le cockpit (API) ». */
  store: DataStore;
  /** Marketing, au nom du compte (auteur dans la chronologie, mention du cockpit). */
  db: Db;
  /** Marketing, au nom du système : les automatisations tournent comme dans l'app. */
  systemDb: Db;
  members: () => Promise<Member[]>;
  upcomingCalls: (from: Date, until: Date) => Promise<CallView[]>;
  timezone: () => Promise<string>;
  /** Journal serveur des erreurs inattendues (le détail ne sort jamais dans la réponse). */
  logError?: (line: string) => void;
}

export const VIA = "via le cockpit (API)";
/** Chronologie Marketing : chaque événement écrit par l'API porte la mention du cockpit (donnée en plus, sans migration). */
export function withVia(db: Db, via = "cockpit (API)"): Db {
  return {
    actor: db.actor,
    list: (t, o) => db.list(t, o), count: (t, w) => db.count(t, w), get: (t, id) => db.get(t, id),
    insert: (t, row) => db.insert(t, t === "marketing_prospect_events" ? { ...row, data: { ...((row.data as Record<string, unknown> | undefined) ?? {}), via } } : row),
    update: (t, id, p) => db.update(t, id, p), remove: (t, id) => db.remove(t, id), removeWhere: (t, w) => db.removeWhere(t, w),
    setting: (k) => db.setting(k), saveSetting: (k, v) => db.saveSetting(k, v),
  };
}

/* ═══════════════════════════ Erreurs ═══════════════════════════ */

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); this.name = "ApiError"; }
}
export const badRequest = (m: string) => new ApiError(400, "entree_invalide", m);
export const notFound = (m = "Élément introuvable.") => new ApiError(404, "introuvable", m);
export const INTERNAL = "Une erreur est survenue. Réessaie dans un instant.";

const NOT_FOUND_CODES = new Set(["brief_not_found", "livrable_not_found", "target_not_found", "prospect_not_found", "not_found", "PGRST116"]);
const CONFLICT_CODES = new Set(["stale_revision", "already_decided", "client_not_available", "last_stage", "last_concept", "email_taken", "slot_taken", "23505", "23P01"]);
const FORBIDDEN_CODES = new Set(["admin_only", "forbidden_module", "not_an_agency", "not_a_client", "wrong_client", "42501"]);
const BAD_CODES = new Set(["bad_stage", "bad_notes", "bad_decision", "email_invalid", "bad_range", "no_slot", "delete_archived_only"]);
const TECHNICAL = /(fetch|ECONN|ETIMEDOUT|EAI_AGAIN|socket|relation |column |violates|syntax|JSON|undefined|null value|permission denied|TypeError|PGRST|duplicate key|timeout|schema cache|function |\bSQL\b)/i;
/** Message lisible par un humain (phrase française), sans détail technique ? */
const human = (m: string) => m.length >= 3 && m.length <= 300 && /\s/.test(m) && !/[<>{}]/.test(m) && !TECHNICAL.test(m);

/** Toute erreur → réponse en français, avec le bon statut. Un détail technique ne sort jamais (500, message générique). */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  const msg = String((e as { message?: string })?.message ?? "").trim();
  const code = String((e as { code?: string })?.code ?? "");
  const name = (e as { name?: string })?.name ?? "";
  const key = msg.startsWith("wrong_state:") ? "wrong_state" : msg;
  if (key === "wrong_state") return new ApiError(409, "conflit", humanError(msg));
  if (NOT_FOUND_CODES.has(key) || NOT_FOUND_CODES.has(code)) return notFound(humanError(msg) !== msg ? humanError(msg) : "Élément introuvable.");
  if (CONFLICT_CODES.has(key) || CONFLICT_CODES.has(code) || /duplicate key/i.test(msg)) return new ApiError(409, "conflit", humanError(CONFLICT_CODES.has(key) ? msg : /23P01/.test(code) ? "slot_taken" : "23505"));
  if (FORBIDDEN_CODES.has(key) || FORBIDDEN_CODES.has(code)) return new ApiError(403, "acces_refuse", humanError(FORBIDDEN_CODES.has(key) ? msg : "42501"));
  if (BAD_CODES.has(key)) return badRequest(humanError(msg));
  // Erreurs de la base (couche Marketing) : jamais leur texte.
  if (name === "DbError") return new ApiError(500, "erreur_interne", INTERNAL);
  // Messages métier en français (magasin Studio, CRM Marketing) : rendus tels quels.
  if ((name === "Error" || name === "StoreError") && human(msg)) return /introuvable|n'est plus accessible/i.test(msg) ? notFound(msg) : badRequest(msg);
  return new ApiError(500, "erreur_interne", INTERNAL);
}

/* ═══════════════════════════ Validation ═══════════════════════════ */

const TYPE_FR: Record<string, string> = { string: "un texte", number: "un nombre", boolean: "vrai ou faux (true/false)", array: "une liste", object: "un objet" };
const label = (path: PropertyKey[]) => (path.length ? `« ${path.map(String).join(".")} »` : "Le corps de la requête");
type Issue = z.core.$ZodIssue & { input?: unknown };
/** Message français d'une erreur de validation, avec le nom du champ. */
export function zodMessage(issue: Issue): string {
  const f = label(issue.path);
  switch (issue.code) {
    case "unrecognized_keys": {
      const keys = issue.keys.map((k) => `« ${[...issue.path.map(String), k].join(".")} »`).join(", ");
      return `Champ non autorisé : ${keys}. Les champs acceptés sont décrits par GET /api/v1.`;
    }
    case "invalid_type": return issue.input === undefined ? `${f} est obligatoire.` : `${f} : ${TYPE_FR[issue.expected] ?? "une autre valeur"} attendu.`;
    case "too_big": return issue.origin === "string" ? `${f} : ${issue.maximum} caractères au plus.` : issue.origin === "array" ? `${f} : ${issue.maximum} éléments au plus.` : issue.inclusive === false ? `${f} doit être inférieur à ${issue.maximum}.` : `${f} : ${issue.maximum} au plus.`;
    case "too_small": return issue.origin === "string" ? `${f} ne peut pas être vide.` : issue.origin === "array" ? `${f} : ${issue.minimum} élément${Number(issue.minimum) > 1 ? "s" : ""} au moins.` : issue.inclusive === false ? `${f} doit être supérieur à ${issue.minimum}.` : `${f} : ${issue.minimum} au moins.`;
    case "invalid_value": return `${f} : valeur non reconnue. Valeurs possibles : ${issue.values.map(String).join(", ")}.`;
    case "invalid_format": return issue.format === "regex" && /^[a-zà-ÿ]/.test(issue.message) ? `${f} ${issue.message}` : `${f} : format invalide${issue.format === "date" ? " (attendu AAAA-MM-JJ)" : issue.format === "datetime" ? " (date et heure ISO 8601, ex. 2026-12-02T14:00:00Z)" : issue.format === "email" ? " (adresse e-mail)" : ""}.`;
    case "custom": return /^[a-zà-ÿ]/.test(issue.message) ? `${f} ${issue.message}` : issue.message;
    default: return `${f} : valeur invalide.`;
  }
}
export function parse<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const r = schema.safeParse(raw, { reportInput: true });
  if (!r.success) throw badRequest(zodMessage(r.error.issues[0] as Issue));
  return r.data;
}

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const id = z.string().regex(ID_RE, "doit être un identifiant valide.");
/** Texte d'une ligne, nettoyé (caractères de contrôle et invisibles retirés, espaces réduits). */
const line = (max: number) => z.string().max(max).transform((s) => cleanText(s));
/** Texte obligatoire d'une ligne. */
const req = (max: number) => line(max).refine((s) => s.length > 0, "ne peut pas être vide.");
/** Texte sur plusieurs lignes (retours à la ligne gardés). */
const multi = (max: number) => z.string().max(max).transform((s) => cleanText(s, true));
const day = z.iso.date();
const datetime = z.iso.datetime({ offset: true });
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "doit être un mois au format AAAA-MM.");
const money = z.number().finite().min(0).max(1_000_000_000);
const tags = z.array(line(40)).max(30).transform((t) => [...new Set(t.filter(Boolean))]);
const email = z.string().max(254).transform((s) => cleanText(s).toLowerCase()).refine((s) => s === "" || z.email().safeParse(s).success, "doit être une adresse e-mail valide.").transform((s) => s || null);
const https = z.string().max(500).refine((s) => s.trim() === "" || safeHttpsUrl(s) !== null, "doit être un lien https valide (sans identifiants).").transform((s) => (s.trim() ? safeHttpsUrl(s) : null));
const enumOf = <T extends string>(rec: Record<T, string>) => z.enum(Object.keys(rec) as [T, ...T[]]);
const empty = z.strictObject({});

/** Filtre d'adresse : un texte court ; un nombre ou un booléen (outil MCP) est lu comme texte. */
const qv = z.preprocess((v) => (typeof v === "number" || typeof v === "boolean" ? String(v) : v), z.string().max(200));
const yes = (v: string | undefined) => v !== undefined && ["1", "true", "oui", "yes"].includes(v.toLowerCase());
const isBool = (v: string | undefined) => v === undefined || ["1", "true", "oui", "yes", "0", "false", "non", "no"].includes(v.toLowerCase());

/* ═══════════════════════════ Pagination ═══════════════════════════ */

export const PAGE_MAX = 200;
export const PAGE_DEFAULT = 50;
export interface Page { limit: number; offset: number }
export interface Pagination { limit: number; offset: number; total: number | null; suivant: number | null }
function pageOf(q: Record<string, string | undefined>): Page {
  const n = (v: string | undefined, def: number, name: string, min: number, max: number) => {
    if (v === undefined || v === "") return def;
    if (!/^\d{1,7}$/.test(v)) throw badRequest(`« ${name} » doit être un nombre entier.`);
    const x = Number(v);
    if (x < min || x > max) throw badRequest(`« ${name} » doit être entre ${min} et ${max}.`);
    return x;
  };
  return { limit: n(q.limit, PAGE_DEFAULT, "limit", 1, PAGE_MAX), offset: n(q.offset, 0, "offset", 0, 1_000_000) };
}
const slice = <T>(rows: T[], p: Page) => ({ rows: rows.slice(p.offset, p.offset + p.limit), total: rows.length });

/* ═══════════════════════════ Outils communs ═══════════════════════════ */

const nn = <T>(v: T | null | undefined): T | null => (v === undefined ? null : v);
const today = (ctx: ApiContext) => ctx.now().toISOString().slice(0, 10);
const contains = (hay: Array<string | null | undefined>, needle: string | undefined) => !needle || hay.some((h) => typeof h === "string" && h.toLowerCase().includes(needle.toLowerCase()));
const has = <T extends object>(o: T, k: PropertyKey) => Object.prototype.hasOwnProperty.call(o, k);

/** Texte saisi → HTML sûr pour l'éditeur (paragraphes, retours à la ligne), tout caractère spécial échappé. */
export function textToHtml(t: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const paras = t.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return paras.map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
}
/** HTML de l'éditeur → texte brut (lecture). */
export function htmlToText(html: string): string {
  return html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|h[1-6]|li|blockquote)>/gi, "\n\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n").trim();
}

async function clientNames(ctx: ApiContext): Promise<Map<string, string>> {
  return new Map((await ctx.store.clients({ includeArchived: true })).map((c) => [c.id, c.name]));
}
async function profileNames(ctx: ApiContext): Promise<Map<string, string>> {
  return new Map((await ctx.store.profiles()).map((p) => [p.id, p.display_name?.trim() || p.email || "Membre"]));
}
async function requireClient(ctx: ApiContext, clientId: string): Promise<Client> {
  const c = (await ctx.store.clients({ includeArchived: true })).find((x) => x.id === clientId);
  if (!c) throw badRequest("« client_id » : ce client n'existe pas.");
  return c;
}
async function requireAgencyMember(ctx: ApiContext, memberId: string, field: string): Promise<void> {
  const p = (await ctx.store.profiles()).find((x) => x.id === memberId);
  if (!p || p.role !== "agency" || p.disabled_at) throw badRequest(`« ${field} » : ce membre de l'agence n'existe pas.`);
}
async function requireTeamMember(ctx: ApiContext, memberId: string | null | undefined, field: string): Promise<string | null> {
  if (!memberId) return null;
  if (!(await ctx.members()).some((m) => m.id === memberId)) throw badRequest(`« ${field} » : ce membre n'est pas dans l'équipe Marketing.`);
  return memberId;
}
const memberNames = async (ctx: ApiContext) => Object.fromEntries((await ctx.members()).map((m) => [m.id, m.name]));

/* ═══════════════════════════ Vues (projection champ par champ) ═══════════════════════════ */

const stageOfClient = (stages: PipelineStage[], mgmt: Map<string, string>, clientId: string) => {
  const known = new Set(stages.map((s) => s.key)), first = [...stages].sort((a, b) => a.position - b.position)[0]?.key ?? null;
  const s = mgmt.get(clientId);
  return s && known.has(s) ? s : first;
};
function clientView(ctx: ApiContext, c: Client, stages: PipelineStage[], mgmt: Map<string, string>) {
  const stage = stageOfClient(stages, mgmt, c.id);
  return {
    id: c.id, nom: c.name, statut: c.status, statut_libelle: CLIENT_STATUS[c.status] ?? c.status,
    etape: stage, etape_libelle: stages.find((s) => s.key === stage)?.label ?? null,
    secteur: c.sector, segment: c.segment, email_contact: c.contact_email, site_web: c.website, ville: c.city,
    budget_pub_mensuel: c.monthly_budget, honoraires_mensuels: c.retainer, part_resultats_pct: c.performance_fee_pct,
    sante: c.health, sante_libelle: HEALTH[c.health] ?? c.health, etiquettes: c.tags ?? [], fin_contrat: nn(c.contract_end),
    responsable_id: c.owner_id, archive_le: c.archived_at, cree_le: c.created_at, modifie_le: c.updated_at,
    url: `${ctx.appUrl}/studio/clients/${c.id}`,
  };
}
const monthOf = (m: string) => (m ?? "").slice(0, 7);
function briefView(ctx: ApiContext, b: Brief, names: Map<string, string>, counts?: Record<string, number>) {
  return {
    id: b.id, titre: b.title, type: b.kind, statut: b.status, statut_libelle: BRIEF_STATUS[b.status] ?? b.status, mois: monthOf(b.month),
    client_id: b.client_id, client: names.get(b.client_id) ?? null, assigne_id: b.assignee_id, echeance: b.due_date,
    version_script: b.script_version, valide_le: b.validated_at, publie: !!b.public_token,
    nb_concepts: counts ? counts[b.id] ?? 0 : undefined, cree_le: b.created_at, modifie_le: b.updated_at, url: `${ctx.appUrl}/studio/briefs/${b.id}`,
  };
}
function conceptView(kind: Brief["kind"], c: BriefConcept) {
  const x = (c.content ?? {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((i): i is string => typeof i === "string") : []);
  const t = (x.transcription && typeof x.transcription === "object" ? x.transcription : {}) as Record<string, unknown>;
  const contenu = kind === "video"
    ? { concept: s(x.concept), hooks: arr(t.hooks), corps: s(t.corps), ctas: arr(t.ctas), acting: s(x.acting), lieu: s(x.lieu), video_reference: s(x.video_reference) }
    : { reference: s(x.reference), angle: s(x.angle), overlay: s(x.overlay) };
  return { id: c.id, titre: c.title, position: c.position, statut: c.status, commentaire_client: c.review_comment, decide_le: c.decided_at, contenu, modifie_le: c.updated_at };
}
const itemsOut = (items: LivrableItem[]) => (items ?? []).map((i) => ({ nom: i.name, duree_sec: nn(i.duration_sec), lien: nn(i.url) }));
function livrableView(ctx: ApiContext, l: Livrable, names: Map<string, string>) {
  return {
    id: l.id, titre: l.title, type: l.kind, type_libelle: LIVRABLE_KIND[l.kind] ?? l.kind, statut: l.status, statut_libelle: LIVRABLE_STATUS[l.status] ?? l.status,
    mois: monthOf(l.month), client_id: l.client_id, client: names.get(l.client_id) ?? null, brief_id: l.brief_id, lien: l.file_url, duree_sec: l.duration_sec,
    elements: itemsOut(l.items), cree_le: l.created_at, modifie_le: l.updated_at, url: `${ctx.appUrl}/studio/livrables/${l.id}`,
  };
}
function taskView(ctx: ApiContext, t: Task, clients: Map<string, string>, people: Map<string, string>) {
  return {
    id: t.id, titre: t.title, description: t.description, statut: t.status, statut_libelle: TASK_STATUS[t.status] ?? t.status, priorite: t.priority,
    priorite_libelle: TASK_PRIORITY[t.priority] ?? t.priority, assigne_id: t.assignee_id, assigne: t.assignee_id ? people.get(t.assignee_id) ?? null : null,
    client_id: t.client_id, client: t.client_id ? clients.get(t.client_id) ?? null : null, brief_id: t.brief_id, livrable_id: t.livrable_id,
    echeance: t.due_date, en_retard: t.status !== "termine" && !!t.due_date && t.due_date < today(ctx), etiquettes: t.labels ?? [], position: t.position,
    cree_le: t.created_at, modifie_le: t.updated_at,
  };
}
function invoiceView(ctx: ApiContext, i: Invoice, names: Map<string, string>) {
  const tot = invoiceTotals(i), r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    id: i.id, numero: i.number, type: i.type, type_libelle: INVOICE_TYPE[i.type] ?? i.type, statut: i.status, statut_libelle: INVOICE_STATUS[i.status] ?? i.status,
    client_id: i.client_id, client: names.get(i.client_id) ?? null, emise_le: i.issue_date, echeance: i.due_date, payee_le: i.paid_at,
    lignes: (i.lines ?? []).map((l) => ({ libelle: l.label, quantite: l.qty, prix_unitaire_ht: l.unit_price, tva_pct: l.vat_pct, total_ht: r2(l.qty * l.unit_price) })),
    notes: i.notes, total_ht: r2(tot.ht), total_tva: r2(tot.tva), total_ttc: r2(tot.ttc), cree_le: i.created_at, modifie_le: i.updated_at,
    url: `${ctx.appUrl}/studio/factures/${i.id}`,
  };
}
function documentView(ctx: ApiContext, d: Document, names: Map<string, string>, full = false) {
  return {
    id: d.id, titre: d.title, icone: d.icon, type: d.kind, type_libelle: DOC_KIND[d.kind] ?? d.kind, client_id: d.client_id, client: d.client_id ? names.get(d.client_id) ?? null : null,
    partage_client: d.shared_with_client, dossier_id: d.folder_id, archive_le: d.archived_at, cree_le: d.created_at, modifie_le: d.updated_at,
    ...(full ? { contenu_texte: htmlToText(d.content ?? ""), contenu_html: d.content ?? "" } : {}),
    url: `${ctx.appUrl}/studio/documents/${d.id}`,
  };
}
const knowledgeView = (k: Knowledge) => ({
  id: k.id, titre: k.title, categorie: k.category, categorie_libelle: KNOWLEDGE_CATEGORY[k.category] ?? k.category, contenu: k.body, etiquettes: k.tags ?? [],
  segment: k.segment, score: k.score, utilisations: k.uses, epingle: k.pinned, auteur_id: k.author_id, cree_le: k.created_at, modifie_le: k.updated_at,
});
const eventView = (e: CalendarEvent, names: Map<string, string>) => ({
  id: e.id, titre: e.title, type: e.kind, type_libelle: EVENT_KIND[e.kind] ?? e.kind, debut: e.starts_at, fin: e.ends_at, client_id: e.client_id,
  client: e.client_id ? names.get(e.client_id) ?? null : null, notes: e.notes, lien: e.link, cree_par: e.created_by,
});

// Marketing
function prospectView(ctx: ApiContext, p: Prospect, stages: Map<string, Stage>, names: Record<string, string>) {
  const st = p.stage_id ? stages.get(p.stage_id) : undefined;
  return {
    id: p.id, nom: p.name, email: p.email, telephone: p.phone, entreprise: p.marque, source: p.source, titre: nn(p.title), valeur: nn(p.value),
    etape_id: nn(p.stage_id), etape: st?.name ?? null, etape_cle: st?.key ?? null, type_etape: st?.kind ?? null,
    setter_id: nn(p.setter_id), setter: p.setter_id ? names[p.setter_id] ?? null : null, closer_id: nn(p.closer_id), closer: p.closer_id ? names[p.closer_id] ?? null : null,
    resultat_appel: nn(p.call_result), issue: nn(p.outcome), montant_signe: nn(p.signed_amount), note_appel: nn(p.call_note), notes: p.notes, besoin: p.besoin, budget: p.budget,
    prochaine_action_le: p.next_action_at, prochaine_action: p.next_action_note, contact_id: nn(p.contact_id), opt_in_le: p.opted_in_at,
    etape_changee_le: nn(p.stage_changed_at), cree_le: p.created_at, modifie_le: p.updated_at, url: `${ctx.appUrl}/marketing/crm/${p.id}`,
  };
}
const contactView = (ctx: ApiContext, c: MkContact) => ({
  id: c.id, nom: c.name, email: c.email, telephone: c.phone, entreprise: c.company, etiquettes: c.tags ?? [], source: c.source,
  derniere_activite: c.last_activity_at, cree_le: c.created_at, modifie_le: c.updated_at, url: `${ctx.appUrl}/marketing/contacts/${c.id}`,
});
const mkTaskView = (ctx: ApiContext, t: MarketingTask, names: Record<string, string>) => ({
  id: t.id, titre: t.title, type: t.kind, type_libelle: MK_TASK_KIND[t.kind] ?? t.kind, statut: t.status, statut_libelle: MK_TASK_STATUS[t.status] ?? t.status,
  note: t.note, assigne_id: t.assignee_id, assigne: t.assignee_id ? names[t.assignee_id] ?? null : null, echeance: t.due_at,
  en_retard: t.status === "ouverte" && !!t.due_at && t.due_at < ctx.now().toISOString(), prospect_id: t.prospect_id, contact_id: t.contact_id, origine: t.origin,
  faite_le: t.done_at, cree_le: t.created_at, modifie_le: t.updated_at,
});

/* ═══════════════════════════ Ressources ═══════════════════════════ */

type Q = Record<string, string | undefined>;
type ListResult = { rows: unknown[]; total: number | null; next?: boolean };
interface Writer<D> { schema: z.ZodType<D>; run: (ctx: ApiContext, data: D) => Promise<unknown> }
interface Patcher<D> { schema: z.ZodType<D>; run: (ctx: ApiContext, id: string, data: D) => Promise<unknown> }
interface Action<D> { description: string; schema: z.ZodType<D>; run: (ctx: ApiContext, id: string, data: D) => Promise<unknown> }
export interface Resource {
  space: "studio" | "marketing";
  description: string;
  /** Filtres de liste acceptés (nom → description). `limit` et `offset` s'ajoutent toujours. */
  filters?: Record<string, string>;
  list?: (ctx: ApiContext, q: Q, page: Page) => Promise<ListResult>;
  /** Ressource sans liste ni fiche : une seule lecture avec paramètres (ex. kpi). */
  read?: { params: Record<string, string>; run: (ctx: ApiContext, q: Q) => Promise<unknown> };
  get?: (ctx: ApiContext, id: string) => Promise<unknown>;
  /* eslint-disable @typescript-eslint/no-explicit-any */
  create?: Writer<any>;
  update?: Patcher<any>;
  actions?: Record<string, Action<any>>;
  /* eslint-enable @typescript-eslint/no-explicit-any */
}
const writer = <D>(schema: z.ZodType<D>, run: Writer<D>["run"]): Writer<D> => ({ schema, run });
const patcher = <D>(schema: z.ZodType<D>, run: Patcher<D>["run"]): Patcher<D> => ({ schema, run });
const action = <D>(description: string, schema: z.ZodType<D>, run: Action<D>["run"]): Action<D> => ({ description, schema, run });

/* ─────────── Studio : clients ─────────── */

const SEGMENT = enumOf(SEGMENTS), HEALTH_E = enumOf(HEALTH);
const clientFields = {
  nom: req(120), secteur: line(120).nullish(), segment: SEGMENT.optional(), email_contact: email.nullish(), site_web: https.nullish(), ville: line(120).nullish(),
  budget_pub_mensuel: money.optional(), honoraires_mensuels: money.optional(), part_resultats_pct: z.number().finite().min(0).max(100).optional(),
};
const clientCreate = z.strictObject({ ...clientFields, etape: z.string().max(60).optional() });
const clientUpdate = z.strictObject({
  ...clientFields, nom: req(120).optional(), sante: HEALTH_E.optional(), etiquettes: tags.optional(), fin_contrat: day.nullable().optional(),
  statut: z.enum(["onboarding", "active", "paused"]).optional(), etape: z.string().max(60).optional(), notes_suivi: multi(20000).optional(),
});
async function clientContext(ctx: ApiContext) {
  const [stages, mgmt] = await Promise.all([ctx.store.stages(), ctx.store.management()]);
  return { stages, mgmt: new Map(mgmt.map((m) => [m.client_id, m.stage])), rows: mgmt };
}
async function oneClient(ctx: ApiContext, cid: string) {
  const c = (await ctx.store.clients({ includeArchived: true })).find((x) => x.id === cid);
  if (!c) throw notFound("Client introuvable.");
  return c;
}
async function clientFull(ctx: ApiContext, cid: string) {
  const c = await oneClient(ctx, cid);
  const [{ stages, mgmt, rows }, contacts] = await Promise.all([clientContext(ctx), ctx.store.contacts(cid)]);
  return {
    ...clientView(ctx, c, stages, mgmt),
    notes_suivi: rows.find((m) => m.client_id === cid)?.notes ?? "",
    contacts: contacts.map((x) => ({ id: x.id, nom: x.full_name, email: x.email, telephone: x.phone, fonction: x.job_title, principal: x.is_primary })),
  };
}
/** Étape du pipeline et notes de suivi, puis le statut d'accès qui suit l'étape (comme l'action de l'app). */
async function saveStage(ctx: ApiContext, cid: string, input: { etape?: string; notes_suivi?: string; statut?: string }) {
  if (input.etape === undefined && input.notes_suivi === undefined) return;
  const { stages, rows } = await clientContext(ctx);
  if (input.etape !== undefined && !stages.some((s) => s.key === input.etape)) throw badRequest(`« etape » : étape inconnue. Étapes possibles : ${stages.map((s) => s.key).join(", ")}.`);
  const m = rows.find((x) => x.client_id === cid);
  const first = [...stages].sort((a, b) => a.position - b.position)[0]?.key ?? "onboarding";
  const stage = input.etape ?? (m && stages.some((s) => s.key === m.stage) ? m.stage : first);
  await ctx.store.saveManagement(cid, stage, input.notes_suivi ?? m?.notes ?? "", m?.revision ?? 0);
  if (input.statut !== undefined || input.etape === undefined) return;
  const c = await ctx.store.client(cid);
  if (c && c.status !== "archived") {
    if (stage !== "onboarding" && c.status === "onboarding") await ctx.store.updateClient(cid, { status: "active" });
    if (stage === "onboarding" && c.status === "active") await ctx.store.updateClient(cid, { status: "onboarding" });
  }
}
const clients: Resource = {
  space: "studio",
  description: "Espaces clients de l'agence : fiche, étape du pipeline, honoraires, santé.",
  filters: { statut: "onboarding | active | paused | archived", etape: "clé d'une étape du pipeline (voir /etapes)", q: "nom contient…", archives: "true pour inclure les clients archivés" },
  list: async (ctx, q, page) => {
    if (q.statut && !has(CLIENT_STATUS, q.statut)) throw badRequest("« statut » : valeur non reconnue. Valeurs possibles : onboarding, active, paused, archived.");
    const [all, { stages, mgmt }] = await Promise.all([ctx.store.clients({ includeArchived: yes(q.archives) || q.statut === "archived" }), clientContext(ctx)]);
    const rows = all.filter((c) => (!q.statut || c.status === q.statut) && contains([c.name], q.q) && (!q.etape || stageOfClient(stages, mgmt, c.id) === q.etape));
    return slice(rows.map((c) => clientView(ctx, c, stages, mgmt)), page);
  },
  get: (ctx, cid) => clientFull(ctx, cid),
  create: writer(clientCreate, async (ctx, d) => {
    if (d.etape !== undefined && !(await ctx.store.stages()).some((s) => s.key === d.etape)) throw badRequest("« etape » : étape inconnue (voir GET /api/v1/etapes).");
    const c = await ctx.store.createClient({
      name: d.nom, sector: d.secteur ?? undefined, contact_email: d.email_contact ?? undefined, segment: d.segment, website: d.site_web ?? undefined,
      monthly_budget: d.budget_pub_mensuel, retainer: d.honoraires_mensuels, performance_fee_pct: d.part_resultats_pct, city: d.ville ?? undefined,
    });
    if (d.etape !== undefined) await saveStage(ctx, c.id, { etape: d.etape });
    return clientFull(ctx, c.id);
  }),
  update: patcher(clientUpdate, async (ctx, cid, d) => {
    await oneClient(ctx, cid);
    const patch: Partial<Client> = {};
    const map: Array<[keyof typeof d, keyof Client]> = [["nom", "name"], ["secteur", "sector"], ["segment", "segment"], ["email_contact", "contact_email"], ["site_web", "website"], ["ville", "city"],
      ["budget_pub_mensuel", "monthly_budget"], ["honoraires_mensuels", "retainer"], ["part_resultats_pct", "performance_fee_pct"], ["sante", "health"], ["etiquettes", "tags"], ["fin_contrat", "contract_end"], ["statut", "status"]];
    for (const [from, to] of map) if (d[from] !== undefined) (patch as Record<string, unknown>)[to] = d[from];
    if (Object.keys(patch).length) await ctx.store.updateClient(cid, patch);
    await saveStage(ctx, cid, { etape: d.etape, notes_suivi: d.notes_suivi, statut: d.statut });
    return clientFull(ctx, cid);
  }),
  actions: {
    archiver: action("Archive le client (réversible avec « desarchiver »).", empty, async (ctx, cid) => { await oneClient(ctx, cid); await ctx.store.archiveClient(cid, true); return clientFull(ctx, cid); }),
    desarchiver: action("Rend le client à nouveau actif.", empty, async (ctx, cid) => { await oneClient(ctx, cid); await ctx.store.archiveClient(cid, false); return clientFull(ctx, cid); }),
  },
};

/* ─────────── Studio : étapes du pipeline ─────────── */

const etapes: Resource = {
  space: "studio",
  description: "Étapes du pipeline des clients (Studio), dans l'ordre, avec le nombre de clients à chaque étape.",
  list: async (ctx, _q, page) => {
    const [stages, all, { mgmt }] = await Promise.all([ctx.store.stages(), ctx.store.clients(), clientContext(ctx)]);
    const sorted = [...stages].sort((a, b) => a.position - b.position);
    return slice(sorted.map((s) => ({ cle: s.key, libelle: s.label, couleur: s.color, position: s.position, clients: all.filter((c) => stageOfClient(stages, mgmt, c.id) === s.key).length })), page);
  },
};

/* ─────────── Studio : briefs ─────────── */

const conceptFields = {
  titre: line(200).optional(), texte: multi(10000).optional(), concept: multi(10000).optional(), hooks: z.array(multi(2000)).max(20).optional(), corps: multi(20000).optional(),
  ctas: z.array(multi(2000)).max(20).optional(), acting: multi(5000).optional(), reference: multi(5000).optional(), angle: multi(10000).optional(), overlay: multi(5000).optional(),
};
const conceptIn = z.strictObject(conceptFields);
const briefCreate = z.strictObject({ client_id: id.optional(), client: line(160).optional(), titre: req(200), type: z.enum(["video", "statique"]), mois: month, concepts: z.array(conceptIn).max(30).optional() });
const briefUpdate = z.strictObject({
  titre: req(200).optional(), mois: month.optional(), echeance: day.nullable().optional(), assigne_id: id.nullable().optional(),
  concepts: z.array(z.strictObject({ concept_id: id, ...conceptFields })).max(30).optional(), nouveaux_concepts: z.array(conceptIn).max(30).optional(),
});
async function oneBrief(ctx: ApiContext, bid: string): Promise<Brief> {
  const b = await ctx.store.brief(bid);
  if (!b) throw notFound("Brief introuvable.");
  return b;
}
async function briefFull(ctx: ApiContext, bid: string) {
  const b = await oneBrief(ctx, bid);
  const [names, concepts] = await Promise.all([clientNames(ctx), ctx.store.concepts(bid)]);
  return { ...briefView(ctx, b, names, { [b.id]: concepts.length }), concepts: concepts.map((c) => conceptView(b.kind, c)) };
}
const briefs: Resource = {
  space: "studio",
  description: "Briefs (scripts vidéo et statiques) et leurs concepts. Un brief créé naît « en rédaction », invisible du client.",
  filters: { client_id: "espace client", mois: "AAAA-MM", statut: "redaction | attente_ibra | attente_client | valide | archived", corbeille: "true pour inclure la corbeille" },
  list: async (ctx, q, page) => {
    if (q.mois && !/^\d{4}-(0[1-9]|1[0-2])$/.test(q.mois)) throw badRequest("« mois » doit être un mois au format AAAA-MM.");
    if (q.statut && !has(BRIEF_STATUS, q.statut)) throw badRequest(`« statut » : valeur non reconnue. Valeurs possibles : ${Object.keys(BRIEF_STATUS).join(", ")}.`);
    const [all, names] = await Promise.all([ctx.store.briefs({ clientId: q.client_id, month: q.mois, includeArchived: yes(q.corbeille) || q.statut === "archived" }), clientNames(ctx)]);
    const { rows, total } = slice(all.filter((b) => !q.statut || b.status === q.statut), page);
    const counts = rows.length ? await ctx.store.conceptCounts(rows.map((b) => b.id)) : {};
    return { rows: rows.map((b) => briefView(ctx, b, names, counts)), total };
  },
  get: (ctx, bid) => briefFull(ctx, bid),
  create: writer(briefCreate, async (ctx, d) => {
    if (!d.client_id && !d.client) throw badRequest("Fournis « client_id » (ou « client », le nom exact).");
    const r = await createBriefWithConcepts(ctx.store, d).catch((e: unknown) => { throw badRequest(e instanceof Error ? e.message : String(e)); });
    return briefFull(ctx, r.brief.id);
  }),
  update: patcher(briefUpdate, async (ctx, bid, d) => {
    const b = await oneBrief(ctx, bid);
    if (d.assigne_id) await requireAgencyMember(ctx, d.assigne_id, "assigne_id");
    const patch: Partial<Brief> = {};
    if (d.titre !== undefined) patch.title = d.titre;
    if (d.mois !== undefined) patch.month = `${d.mois}-01`;
    if (d.echeance !== undefined) patch.due_date = d.echeance;
    if (d.assigne_id !== undefined) patch.assignee_id = d.assigne_id;
    if (Object.keys(patch).length) await ctx.store.updateBrief(bid, patch);
    if (d.concepts?.length) {
      const existing = new Map((await ctx.store.concepts(bid)).map((c) => [c.id, c]));
      for (const c of d.concepts) {
        const cur = existing.get(c.concept_id);
        if (!cur) throw notFound(`Concept introuvable dans ce brief : « ${c.concept_id} ».`);
        await ctx.store.updateConcept(cur.id, { ...(c.titre ? { title: c.titre } : {}), content: mergeConceptContent(b.kind, cur.content as Record<string, unknown>, c) });
      }
    }
    if (d.nouveaux_concepts?.length) {
      let n = (await ctx.store.concepts(bid)).length;
      for (const c of d.nouveaux_concepts) await ctx.store.createConcept(bid, { title: c.titre || `Concept ${++n}`, content: conceptContent(b.kind, c) });
    }
    return briefFull(ctx, bid);
  }),
  actions: {
    transition: action(
      "Change le statut du brief, comme dans le studio : redaction → attente_ibra → attente_client (vidéo) ou valide (statique) ; retour en redaction possible.",
      z.strictObject({ statut: z.enum(["attente_ibra", "attente_client", "valide", "redaction"]) }),
      async (ctx, bid, d) => {
        const b = await oneBrief(ctx, bid);
        // Message clair plutôt qu'un simple « conflit » : ce que le brief peut devenir depuis son statut actuel.
        const back = d.statut === "redaction" && (b.status === "attente_ibra" || b.status === "attente_client");
        const next = briefTransition("agency", b);
        if (!back && next !== d.statut) {
          throw new ApiError(409, "conflit", `Ce brief est « ${BRIEF_STATUS[b.status] ?? b.status} » : ${next ? `l'étape suivante est « ${next} »` : "aucune étape suivante côté agence"}${b.status === "attente_ibra" || b.status === "attente_client" ? ", ou « redaction » pour le reprendre" : ""}.`);
        }
        await ctx.store.transitionBrief(bid, d.statut);
        return briefFull(ctx, bid);
      },
    ),
  },
};

/* ─────────── Studio : livrables ─────────── */

const itemIn = z.strictObject({ nom: req(200), duree_sec: z.number().int().min(0).max(36000).nullable().optional(), lien: https.nullable().optional() });
const livrableFields = {
  titre: req(200), type: enumOf(LIVRABLE_KIND), mois: month, lien: https.nullable().optional(), brief_id: id.nullable().optional(),
  elements: z.array(itemIn).max(200).optional(), duree_sec: z.number().int().min(0).max(360000).nullable().optional(),
};
const livrableCreate = z.strictObject({ client_id: id, ...livrableFields });
const livrableUpdate = z.strictObject({ ...livrableFields, titre: req(200).optional(), type: enumOf(LIVRABLE_KIND).optional(), mois: month.optional() });
const itemsIn = (list: Array<z.output<typeof itemIn>>): LivrableItem[] => list.map((i) => ({ name: i.nom, duration_sec: i.duree_sec ?? null, url: i.lien ?? null }));
const totalDuration = (items: LivrableItem[]) => { const n = items.reduce((a, i) => a + (i.duration_sec ?? 0), 0); return n > 0 ? n : null; };
async function oneLivrable(ctx: ApiContext, lid: string) { const l = await ctx.store.livrable(lid); if (!l) throw notFound("Livrable introuvable."); return l; }
async function livrableFull(ctx: ApiContext, lid: string) {
  const l = await oneLivrable(ctx, lid);
  const [names, comments] = await Promise.all([clientNames(ctx), ctx.store.livrableComments(lid)]);
  return { ...livrableView(ctx, l, names), commentaires: comments.map((c) => ({ auteur_id: c.author, texte: c.body, cree_le: c.created_at })) };
}
async function checkBrief(ctx: ApiContext, briefId: string | null | undefined, clientId: string) {
  if (!briefId) return;
  const b = await ctx.store.brief(briefId);
  if (!b || b.client_id !== clientId) throw badRequest("« brief_id » : ce brief n'existe pas pour ce client.");
}
const livrables: Resource = {
  space: "studio",
  description: "Livrables (batchs de vidéos, statiques, rushs) : un lien, la liste des éléments livrés, le statut de validation.",
  filters: { client_id: "espace client", mois: "AAAA-MM", statut: "en_controle | attente_client | valide | correction" },
  list: async (ctx, q, page) => {
    if (q.mois && !/^\d{4}-(0[1-9]|1[0-2])$/.test(q.mois)) throw badRequest("« mois » doit être un mois au format AAAA-MM.");
    if (q.statut && !has(LIVRABLE_STATUS, q.statut)) throw badRequest(`« statut » : valeur non reconnue. Valeurs possibles : ${Object.keys(LIVRABLE_STATUS).join(", ")}.`);
    const [all, names] = await Promise.all([ctx.store.livrables({ clientId: q.client_id, month: q.mois }), clientNames(ctx)]);
    return slice(all.filter((l) => !q.statut || l.status === q.statut).map((l) => livrableView(ctx, l, names)), page);
  },
  get: (ctx, lid) => livrableFull(ctx, lid),
  create: writer(livrableCreate, async (ctx, d) => {
    await requireClient(ctx, d.client_id);
    await checkBrief(ctx, d.brief_id, d.client_id);
    const items = itemsIn(d.elements ?? []);
    const l = await ctx.store.createLivrable({ client_id: d.client_id, month: `${d.mois}-01`, kind: d.type, title: d.titre, file_url: d.lien ?? null, brief_id: d.brief_id ?? null, items, duration_sec: items.length ? totalDuration(items) : d.duree_sec ?? null });
    return livrableFull(ctx, l.id);
  }),
  update: patcher(livrableUpdate, async (ctx, lid, d) => {
    const cur = await oneLivrable(ctx, lid);
    if (d.brief_id) await checkBrief(ctx, d.brief_id, cur.client_id);
    const patch: Partial<Livrable> = {};
    if (d.titre !== undefined) patch.title = d.titre;
    if (d.type !== undefined) patch.kind = d.type;
    if (d.mois !== undefined) patch.month = `${d.mois}-01`;
    if (d.lien !== undefined) patch.file_url = d.lien;
    if (d.brief_id !== undefined) patch.brief_id = d.brief_id;
    if (d.duree_sec !== undefined) patch.duration_sec = d.duree_sec;
    if (d.elements !== undefined) { patch.items = itemsIn(d.elements); patch.duration_sec = patch.items.length ? totalDuration(patch.items) : d.duree_sec ?? null; }
    if (Object.keys(patch).length) await ctx.store.updateLivrable(lid, patch);
    return livrableFull(ctx, lid);
  }),
  actions: {
    transition: action(
      "Envoie le livrable en validation au client (statut attente_client), depuis « en_controle » ou « correction ». Aucun message ni e-mail n'est envoyé.",
      z.strictObject({ statut: z.enum(["attente_client"]) }),
      async (ctx, lid, d) => {
        const l = await oneLivrable(ctx, lid);
        if (!allowedLivrableTransition("agency", l, d.statut)) throw new ApiError(409, "conflit", `Ce livrable est « ${LIVRABLE_STATUS[l.status] ?? l.status} » : seul un livrable « en_controle » ou « correction » s'envoie en validation.`);
        await ctx.store.transitionLivrable(lid, d.statut, null);
        return livrableFull(ctx, lid);
      },
    ),
  },
};

/* ─────────── Studio : tâches ─────────── */

const TASK_STATUS_E = enumOf(TASK_STATUS), PRIORITY_E = enumOf(TASK_PRIORITY);
const taskFields = {
  titre: req(200), description: multi(5000).nullable().optional(), priorite: PRIORITY_E.optional(), statut: TASK_STATUS_E.optional(), assigne_id: id.nullable().optional(),
  client_id: id.nullable().optional(), brief_id: id.nullable().optional(), livrable_id: id.nullable().optional(), echeance: day.nullable().optional(), etiquettes: tags.optional(),
};
const taskCreate = z.strictObject(taskFields);
const taskUpdate = z.strictObject({ ...taskFields, titre: req(200).optional() });
async function oneTask(ctx: ApiContext, tid: string) { const t = (await ctx.store.tasks()).find((x) => x.id === tid); if (!t) throw notFound("Tâche introuvable."); return t; }
async function taskOut(ctx: ApiContext, tid: string) { const [t, c, p] = await Promise.all([oneTask(ctx, tid), clientNames(ctx), profileNames(ctx)]); return taskView(ctx, t, c, p); }
async function checkTaskRefs(ctx: ApiContext, d: { assigne_id?: string | null; client_id?: string | null; brief_id?: string | null; livrable_id?: string | null }) {
  if (d.assigne_id) await requireAgencyMember(ctx, d.assigne_id, "assigne_id");
  if (d.client_id) await requireClient(ctx, d.client_id);
  if (d.brief_id && !(await ctx.store.brief(d.brief_id))) throw badRequest("« brief_id » : ce brief n'existe pas.");
  if (d.livrable_id && !(await ctx.store.livrable(d.livrable_id))) throw badRequest("« livrable_id » : ce livrable n'existe pas.");
}
const taches: Resource = {
  space: "studio",
  description: "Tâches de l'agence (Studio) : à faire, en cours, en revue, terminées.",
  filters: { client_id: "espace client", assigne_id: "membre de l'agence", statut: "a_faire | en_cours | revue | termine", priorite: "basse | normale | haute | urgente", ouvertes: "true : non terminées", en_retard: "true : non terminées et échéance passée" },
  list: async (ctx, q, page) => {
    if (q.statut && !has(TASK_STATUS, q.statut)) throw badRequest(`« statut » : valeur non reconnue. Valeurs possibles : ${Object.keys(TASK_STATUS).join(", ")}.`);
    const [all, c, p] = await Promise.all([ctx.store.tasks({ clientId: q.client_id, assigneeId: q.assigne_id }), clientNames(ctx), profileNames(ctx)]);
    const rows = all.map((t) => taskView(ctx, t, c, p)).filter((t) => (!q.statut || t.statut === q.statut) && (!q.priorite || t.priorite === q.priorite) && (!yes(q.ouvertes) || t.statut !== "termine") && (!yes(q.en_retard) || t.en_retard));
    return slice(rows, page);
  },
  get: (ctx, tid) => taskOut(ctx, tid),
  create: writer(taskCreate, async (ctx, d) => {
    await checkTaskRefs(ctx, d);
    const t = await ctx.store.createTask({
      title: d.titre, description: d.description ?? null, priority: d.priorite ?? "normale", status: d.statut ?? "a_faire", assignee_id: d.assigne_id ?? null, client_id: d.client_id ?? null,
      brief_id: d.brief_id ?? null, livrable_id: d.livrable_id ?? null, due_date: d.echeance ?? null, labels: d.etiquettes ?? [],
    });
    return taskOut(ctx, t.id);
  }),
  update: patcher(taskUpdate, async (ctx, tid, d) => {
    await oneTask(ctx, tid);
    await checkTaskRefs(ctx, d);
    const patch: Partial<Task> = {};
    const map: Array<[keyof typeof d, keyof Task]> = [["titre", "title"], ["description", "description"], ["priorite", "priority"], ["statut", "status"], ["assigne_id", "assignee_id"],
      ["client_id", "client_id"], ["brief_id", "brief_id"], ["livrable_id", "livrable_id"], ["echeance", "due_date"], ["etiquettes", "labels"]];
    for (const [from, to] of map) if (d[from] !== undefined) (patch as Record<string, unknown>)[to] = d[from];
    if (Object.keys(patch).length) await ctx.store.updateTask(tid, patch);
    return taskOut(ctx, tid);
  }),
  actions: {
    deplacer: action("Déplace la tâche dans une colonne (statut), à une position (0 = en haut ; par défaut en bas).",
      z.strictObject({ statut: TASK_STATUS_E, position: z.number().int().min(0).max(100000).optional() }),
      async (ctx, tid, d) => { await oneTask(ctx, tid); await ctx.store.moveTask(tid, d.statut, d.position ?? 100000); return taskOut(ctx, tid); }),
  },
};

/* ─────────── Studio : factures ─────────── */

const lineIn = z.strictObject({ libelle: req(300), quantite: z.number().finite().gt(0).max(1_000_000), prix_unitaire_ht: z.number().finite().min(-1_000_000_000).max(1_000_000_000), tva_pct: z.number().finite().min(0).max(100) });
const invoiceFields = { lignes: z.array(lineIn).max(100).optional(), notes: multi(5000).nullable().optional(), emise_le: day.optional(), echeance: day.optional() };
const invoiceCreate = z.strictObject({ client_id: id, type: enumOf(INVOICE_TYPE).optional(), ...invoiceFields });
const invoiceUpdate = z.strictObject({ ...invoiceFields, statut: enumOf(INVOICE_STATUS).optional() });
let lineSeq = 0;
const linesIn = (list: Array<z.output<typeof lineIn>>) => list.map((l) => ({ id: `l${Date.now().toString(36)}${(lineSeq++).toString(36)}`, label: l.libelle, qty: l.quantite, unit_price: l.prix_unitaire_ht, vat_pct: l.tva_pct }));
async function oneInvoice(ctx: ApiContext, iid: string) { const i = await ctx.store.invoice(iid); if (!i) throw notFound("Facture introuvable."); return i; }
async function invoiceOut(ctx: ApiContext, iid: string) { const [i, n] = await Promise.all([oneInvoice(ctx, iid), clientNames(ctx)]); return invoiceView(ctx, i, n); }
const factures: Resource = {
  space: "studio",
  description: "Factures, devis et avoirs. Une pièce créée par l'API est toujours un brouillon ; rien n'est envoyé au client.",
  filters: { client_id: "espace client", statut: "brouillon | envoyee | payee | en_retard | annulee", type: "facture | devis | avoir" },
  list: async (ctx, q, page) => {
    if (q.statut && !has(INVOICE_STATUS, q.statut)) throw badRequest(`« statut » : valeur non reconnue. Valeurs possibles : ${Object.keys(INVOICE_STATUS).join(", ")}.`);
    if (q.type && !has(INVOICE_TYPE, q.type)) throw badRequest("« type » : valeur non reconnue. Valeurs possibles : facture, devis, avoir.");
    const [all, names] = await Promise.all([ctx.store.invoices({ clientId: q.client_id }), clientNames(ctx)]);
    return slice(all.filter((i) => (!q.statut || i.status === q.statut) && (!q.type || i.type === q.type)).map((i) => invoiceView(ctx, i, names)), page);
  },
  get: (ctx, iid) => invoiceOut(ctx, iid),
  create: writer(invoiceCreate, async (ctx, d) => {
    await requireClient(ctx, d.client_id);
    if (d.emise_le && d.echeance && d.echeance < d.emise_le) throw badRequest("« echeance » ne peut pas précéder « emise_le ».");
    const i = await ctx.store.createInvoice({ client_id: d.client_id, type: d.type ?? "facture", status: "brouillon", lines: linesIn(d.lignes ?? []), notes: d.notes ?? null, issue_date: d.emise_le, due_date: d.echeance });
    return invoiceOut(ctx, i.id);
  }),
  update: patcher(invoiceUpdate, async (ctx, iid, d) => {
    const cur = await oneInvoice(ctx, iid);
    const issue = d.emise_le ?? cur.issue_date, due = d.echeance ?? cur.due_date;
    if (due < issue) throw badRequest("« echeance » ne peut pas précéder « emise_le ».");
    const patch: Partial<Invoice> = {};
    if (d.lignes !== undefined) patch.lines = linesIn(d.lignes);
    if (d.notes !== undefined) patch.notes = d.notes;
    if (d.emise_le !== undefined) patch.issue_date = d.emise_le;
    if (d.echeance !== undefined) patch.due_date = d.echeance;
    if (d.statut !== undefined && d.statut !== cur.status) patch.status = d.statut;
    if (Object.keys(patch).length) await ctx.store.updateInvoice(iid, patch);
    return invoiceOut(ctx, iid);
  }),
};

/* ─────────── Studio : documents ─────────── */

const docFields = {
  titre: req(200), type: enumOf(DOC_KIND).optional(), contenu: multi(100_000).optional(), client_id: id.nullable().optional(), partage_client: z.boolean().optional(),
  dossier_id: id.nullable().optional(), icone: line(8).optional(),
};
const docCreate = z.strictObject(docFields);
const docUpdate = z.strictObject({ ...docFields, titre: req(200).optional() });
/** Document de Studio (les SOPs et ressources de l'espace Marketing n'en font pas partie). */
async function oneDoc(ctx: ApiContext, did: string) {
  const d = await ctx.store.document(did);
  if (!d || ((d as Document & { space?: string }).space ?? "studio") !== "studio") throw notFound("Document introuvable.");
  return d;
}
async function docOut(ctx: ApiContext, did: string) { const [d, n] = await Promise.all([oneDoc(ctx, did), clientNames(ctx)]); return documentView(ctx, d, n, true); }
async function checkDocRefs(ctx: ApiContext, d: { client_id?: string | null; dossier_id?: string | null }) {
  if (d.client_id) await requireClient(ctx, d.client_id);
  if (d.dossier_id && !(await ctx.store.folders()).some((f) => f.id === d.dossier_id)) throw badRequest("« dossier_id » : ce dossier n'existe pas.");
}
const documents: Resource = {
  space: "studio",
  description: "Documents de l'agence (stratégie, comptes-rendus, SOP…). Le contenu s'écrit en texte simple ; il est lu en texte et en HTML.",
  filters: { client_id: "espace client, ou « interne » pour les documents sans client", type: Object.keys(DOC_KIND).join(" | "), q: "titre contient…", archives: "true pour inclure les archivés" },
  list: async (ctx, q, page) => {
    const [all, names] = await Promise.all([ctx.store.documents({ clientId: q.client_id === "interne" ? null : q.client_id, includeArchived: yes(q.archives) }), clientNames(ctx)]);
    return slice(all.filter((d) => (!q.type || d.kind === q.type) && contains([d.title], q.q)).map((d) => documentView(ctx, d, names)), page);
  },
  get: (ctx, did) => docOut(ctx, did),
  create: writer(docCreate, async (ctx, d) => {
    await checkDocRefs(ctx, d);
    if (d.partage_client && !d.client_id) throw badRequest("« partage_client » demande un « client_id ».");
    const doc = await ctx.store.createDocument({ title: d.titre, kind: d.type ?? "doc", content: textToHtml(d.contenu ?? ""), client_id: d.client_id ?? null, shared_with_client: d.partage_client ?? false, folder_id: d.dossier_id ?? null, ...(d.icone ? { icon: d.icone } : {}) });
    return docOut(ctx, doc.id);
  }),
  update: patcher(docUpdate, async (ctx, did, d) => {
    const cur = await oneDoc(ctx, did);
    await checkDocRefs(ctx, d);
    if (d.partage_client && !(d.client_id !== undefined ? d.client_id : cur.client_id)) throw badRequest("« partage_client » demande un « client_id ».");
    const patch: Partial<Document> = {};
    if (d.titre !== undefined) patch.title = d.titre;
    if (d.type !== undefined) patch.kind = d.type;
    if (d.contenu !== undefined) patch.content = textToHtml(d.contenu);
    if (d.client_id !== undefined) patch.client_id = d.client_id;
    if (d.partage_client !== undefined) patch.shared_with_client = d.partage_client;
    if (d.dossier_id !== undefined) patch.folder_id = d.dossier_id;
    if (d.icone !== undefined) patch.icon = d.icone;
    if (Object.keys(patch).length) await ctx.store.updateDocument(did, patch);
    return docOut(ctx, did);
  }),
  actions: {
    archiver: action("Range le document dans les archives (réversible).", empty, async (ctx, did) => { await oneDoc(ctx, did); await ctx.store.archiveDocument(did, true); return docOut(ctx, did); }),
    desarchiver: action("Sort le document des archives.", empty, async (ctx, did) => { await oneDoc(ctx, did); await ctx.store.archiveDocument(did, false); return docOut(ctx, did); }),
  },
};

/* ─────────── Studio : base de connaissances ─────────── */

const knowledgeFields = {
  titre: req(200), categorie: enumOf(KNOWLEDGE_CATEGORY), contenu: multi(20000).refine((s) => s.length > 0, "ne peut pas être vide."), etiquettes: tags.optional(),
  segment: z.enum([...(Object.keys(SEGMENTS) as [string, ...string[]]), "tous"]).optional(), score: z.number().int().min(0).max(100).nullable().optional(), epingle: z.boolean().optional(),
};
const knowledgeCreate = z.strictObject(knowledgeFields);
const knowledgeUpdate = z.strictObject({ ...knowledgeFields, titre: req(200).optional(), categorie: enumOf(KNOWLEDGE_CATEGORY).optional(), contenu: multi(20000).refine((s) => s.length > 0, "ne peut pas être vide.").optional() });
async function oneKnowledge(ctx: ApiContext, kid: string) { const k = (await ctx.store.knowledge()).find((x) => x.id === kid); if (!k) throw notFound("Fiche introuvable."); return k; }
const connaissances: Resource = {
  space: "studio",
  description: "Base de connaissances de l'agence (Brain) : angles, hooks, frameworks, SOP, objections…",
  filters: { categorie: Object.keys(KNOWLEDGE_CATEGORY).join(" | "), segment: "segment client, ou « tous »", q: "titre ou contenu contient…", epingle: "true : seulement les épinglées" },
  list: async (ctx, q, page) => {
    const all = await ctx.store.knowledge();
    return slice(all.filter((k) => (!q.categorie || k.category === q.categorie) && (!q.segment || k.segment === q.segment) && (!yes(q.epingle) || k.pinned) && contains([k.title, k.body], q.q)).map(knowledgeView), page);
  },
  get: async (ctx, kid) => knowledgeView(await oneKnowledge(ctx, kid)),
  create: writer(knowledgeCreate, async (ctx, d) => {
    const k = await ctx.store.createKnowledge({ title: d.titre, category: d.categorie, body: d.contenu, tags: d.etiquettes, segment: d.segment as Knowledge["segment"] | undefined, score: d.score ?? null, pinned: d.epingle });
    return knowledgeView(await oneKnowledge(ctx, k.id));
  }),
  update: patcher(knowledgeUpdate, async (ctx, kid, d) => {
    await oneKnowledge(ctx, kid);
    const patch: Partial<Knowledge> = {};
    const map: Array<[keyof typeof d, keyof Knowledge]> = [["titre", "title"], ["categorie", "category"], ["contenu", "body"], ["etiquettes", "tags"], ["segment", "segment"], ["score", "score"], ["epingle", "pinned"]];
    for (const [from, to] of map) if (d[from] !== undefined) (patch as Record<string, unknown>)[to] = d[from];
    if (Object.keys(patch).length) await ctx.store.updateKnowledge(kid, patch);
    return knowledgeView(await oneKnowledge(ctx, kid));
  }),
};

/* ─────────── Studio : planning ─────────── */

const eventCreate = z.strictObject({ titre: req(200), type: enumOf(EVENT_KIND), debut: datetime, fin: datetime.nullable().optional(), client_id: id.nullable().optional(), notes: multi(2000).nullable().optional() });
const isoOrDay = (v: string | undefined, name: string): string | undefined => {
  if (v === undefined || v === "") return undefined;
  if (day.safeParse(v).success) return v;
  if (datetime.safeParse(v).success) return new Date(v).toISOString();
  throw badRequest(`« ${name} » : date (AAAA-MM-JJ) ou date et heure ISO 8601 attendue.`);
};
const planning: Resource = {
  space: "studio",
  description: "Planning de l'agence : tournages, livraisons, appels, deadlines. Par défaut, du jour même à 60 jours.",
  filters: { from: "début de la fenêtre (AAAA-MM-JJ ou ISO 8601) ; par défaut aujourd'hui", to: "fin de la fenêtre ; par défaut 60 jours après « from »", client_id: "espace client", type: Object.keys(EVENT_KIND).join(" | ") },
  list: async (ctx, q, page) => {
    const from = isoOrDay(q.from, "from") ?? today(ctx);
    const to = isoOrDay(q.to, "to") ?? new Date(Date.parse(from.length === 10 ? `${from}T00:00:00Z` : from) + 60 * 86400000).toISOString();
    const toBound = to.length === 10 ? `${to}T23:59:59.999Z` : to;
    if (toBound < from) throw badRequest("« to » ne peut pas précéder « from ».");
    const [all, names] = await Promise.all([ctx.store.events({ from, to: toBound, clientId: q.client_id }), clientNames(ctx)]);
    const res = slice(all.filter((e) => !q.type || e.kind === q.type).map((e) => eventView(e, names)), page);
    return { ...res, fenetre: { from, to: toBound } } as ListResult;
  },
  get: async (ctx, eid) => {
    const [all, names] = await Promise.all([ctx.store.events(), clientNames(ctx)]);
    const e = all.find((x) => x.id === eid); if (!e) throw notFound("Événement introuvable.");
    return eventView(e, names);
  },
  create: writer(eventCreate, async (ctx, d) => {
    if (d.fin && Date.parse(d.fin) < Date.parse(d.debut)) throw badRequest("« fin » ne peut pas précéder « debut ».");
    if (d.client_id) await requireClient(ctx, d.client_id);
    const e = await ctx.store.createEvent({ title: d.titre, kind: d.type, starts_at: new Date(d.debut).toISOString(), ends_at: d.fin ? new Date(d.fin).toISOString() : null, client_id: d.client_id ?? null, notes: d.notes ?? null });
    return eventView(e, await clientNames(ctx));
  }),
};

/* ─────────── Studio : activité ─────────── */

const activite: Resource = {
  space: "studio",
  description: "Journal d'activité du studio (lecture seule), du plus récent au plus ancien. Les écritures faites par l'API portent « via le cockpit (API) ».",
  filters: { client_id: "espace client" },
  list: async (ctx, q, page) => {
    const want = Math.min(page.offset + page.limit + 1, 501);
    const all = await ctx.store.activity({ clientId: q.client_id, limit: want });
    const rows = all.slice(page.offset, page.offset + page.limit).map((a) => ({ id: a.id, type: a.kind, resume: a.summary, client_id: a.client_id, element_id: a.entity_id, auteur_id: a.actor_id, cree_le: a.created_at }));
    return { rows, total: null, next: all.length > page.offset + page.limit };
  },
};

/* ─────────── Marketing : équipe et étapes ─────────── */

const membres: Resource = {
  space: "marketing",
  description: "Membres de l'équipe à qui l'on peut attribuer un prospect ou une tâche Marketing (setters, closers, agence).",
  list: async (ctx, _q, page) => slice((await ctx.members()).map((m) => ({ id: m.id, nom: m.name, role_appel: m.marketing_role, administrateur: m.admin, commercial: m.sales })), page),
};
async function mkStages(ctx: ApiContext, inactive = true): Promise<Stage[]> {
  if (ctx.demo) await crm.ensureStages(ctx.db);
  return crm.listStages(ctx.db, { includeInactive: inactive });
}
const etapesMarketing: Resource = {
  space: "marketing",
  description: "Étapes du pipeline des prospects (Marketing), dans l'ordre, avec le nombre de prospects à chaque étape.",
  filters: { inactives: "true pour inclure les étapes retirées" },
  list: async (ctx, q, page) => {
    const stages = (await mkStages(ctx)).filter((s) => s.active || yes(q.inactives));
    const counts = await Promise.all(stages.map((s) => ctx.db.count("marketing_prospects", [["eq", "stage_id", s.id]])));
    return slice(stages.map((s, i) => ({ id: s.id, cle: s.key, nom: s.name, type: s.kind, type_libelle: STAGE_KIND[s.kind] ?? s.kind, position: s.position, active: s.active, prospects: counts[i] })), page);
  },
};

/* ─────────── Marketing : prospects ─────────── */

const CALL_E = enumOf(CALL_RESULT), OUTCOME_E = enumOf(OUTCOME);
const prospectCreate = z.strictObject({
  nom: line(160).optional(), email: email.optional(), telephone: line(40).optional(), entreprise: line(120).optional(), source: line(120).optional(), etape: z.string().max(80).optional(),
  titre: line(160).optional(), valeur: money.nullable().optional(), setter_id: id.nullable().optional(), closer_id: id.nullable().optional(), notes: multi(4000).optional(),
});
const prospectUpdate = z.strictObject({
  etape: z.string().max(80).optional(), setter_id: id.nullable().optional(), closer_id: id.nullable().optional(), titre: line(160).nullable().optional(), valeur: money.nullable().optional(),
  montant_signe: money.nullable().optional(), resultat_appel: CALL_E.nullable().optional(), issue: OUTCOME_E.nullable().optional(), note_appel: multi(4000).nullable().optional(),
  notes: multi(4000).nullable().optional(), besoin: multi(2000).nullable().optional(), budget: line(200).nullable().optional(), prochaine_action_le: datetime.nullable().optional(),
  prochaine_action: line(500).nullable().optional(),
});
/** Étape repérée par son identifiant ou sa clé (« audit_reserve »). */
async function stageRef(ctx: ApiContext, ref: string): Promise<Stage> {
  const s = (await mkStages(ctx, false)).find((x) => x.id === ref || x.key === ref);
  if (!s) throw badRequest("« etape » : étape inconnue (identifiant ou clé, voir GET /api/v1/etapes-marketing).");
  return s;
}
async function oneProspect(ctx: ApiContext, pid: string) { const p = await ctx.db.get<Prospect>("marketing_prospects", pid); if (!p) throw notFound("Prospect introuvable."); return p; }
async function prospectFull(ctx: ApiContext, pid: string) {
  const p = await oneProspect(ctx, pid);
  const [stages, names, events, tasks] = await Promise.all([
    mkStages(ctx), memberNames(ctx),
    ctx.db.list<ProspectEvent>("marketing_prospect_events", { where: [["eq", "prospect_id", pid]], order: ["created_at", "desc"], limit: 100 }),
    ctx.db.list<MarketingTask>("marketing_tasks", { where: [["eq", "prospect_id", pid]], order: ["created_at", "desc"], limit: 100 }),
  ]);
  return {
    ...prospectView(ctx, p, new Map(stages.map((s) => [s.id, s])), names),
    taches: tasks.map((t) => mkTaskView(ctx, t, names)),
    chronologie: events.map((e) => ({ type: e.kind, libelle: PROSPECT_EVENT[e.kind as keyof typeof PROSPECT_EVENT] ?? e.kind, donnees: e.data ?? {}, auteur_id: e.created_by, auteur: e.created_by ? names[e.created_by] ?? null : null, cree_le: e.created_at })),
  };
}
const prospects: Resource = {
  space: "marketing",
  description: "Prospects (affaires) du pipeline Marketing : étape, setter, closer, montant, résultat d'appel. Chaque changement s'écrit dans la chronologie.",
  filters: { etape: "identifiant ou clé d'étape", type_etape: "ouvert | gagne | perdu", setter_id: "membre", closer_id: "membre", q: "nom, e-mail, téléphone ou entreprise contient…" },
  list: async (ctx, q, page) => {
    const stages = await mkStages(ctx);
    const where: Filter[] = [];
    if (q.etape) { const s = stages.find((x) => x.id === q.etape || x.key === q.etape); if (!s) throw badRequest("« etape » : étape inconnue (voir GET /api/v1/etapes-marketing)."); where.push(["eq", "stage_id", s.id]); }
    if (q.type_etape) { if (!has(STAGE_KIND, q.type_etape)) throw badRequest("« type_etape » : valeur non reconnue. Valeurs possibles : ouvert, gagne, perdu."); where.push(["in", "stage_id", stages.filter((s) => s.kind === q.type_etape).map((s) => s.id)]); }
    if (q.setter_id) where.push(["eq", "setter_id", q.setter_id]);
    if (q.closer_id) where.push(["eq", "closer_id", q.closer_id]);
    if (q.q) where.push(["search", ["name", "email", "phone", "marque"], q.q.slice(0, 80)]);
    const [rows, total, names] = await Promise.all([ctx.db.list<Prospect>("marketing_prospects", { where, order: ["created_at", "desc"], limit: page.limit, offset: page.offset }), ctx.db.count("marketing_prospects", where), memberNames(ctx)]);
    const byId = new Map(stages.map((s) => [s.id, s]));
    return { rows: rows.map((p) => prospectView(ctx, p, byId, names)), total };
  },
  get: (ctx, pid) => prospectFull(ctx, pid),
  create: writer(prospectCreate, async (ctx, d) => {
    const stage = d.etape ? await stageRef(ctx, d.etape) : null;
    const [setter, closer] = [await requireTeamMember(ctx, d.setter_id, "setter_id"), await requireTeamMember(ctx, d.closer_id, "closer_id")];
    const r = await crm.upsertLead(ctx.db, {
      name: d.nom, email: d.email ?? null, phone: d.telephone, company: d.entreprise, marque: d.entreprise, source: d.source || "manuel", stage_key: stage?.key ?? null,
      title: d.titre, value: d.valeur ?? null, setter_id: setter, closer_id: closer, notes: d.notes,
    }, { kind: "cree", label: "Cockpit (API)" });
    return { ...(await prospectFull(ctx, r.prospect.id)), cree: r.createdProspect, contact_cree: r.createdContact };
  }),
  update: patcher(prospectUpdate, async (ctx, pid, d) => {
    await oneProspect(ctx, pid);
    const patch: crm.ProspectPatch = {};
    if (d.etape !== undefined) patch.stage_id = (await stageRef(ctx, d.etape)).id;
    if (d.setter_id !== undefined) patch.setter_id = await requireTeamMember(ctx, d.setter_id, "setter_id");
    if (d.closer_id !== undefined) patch.closer_id = await requireTeamMember(ctx, d.closer_id, "closer_id");
    const map: Array<[keyof typeof d, keyof crm.ProspectPatch]> = [["titre", "title"], ["valeur", "value"], ["montant_signe", "signed_amount"], ["resultat_appel", "call_result"], ["issue", "outcome"],
      ["note_appel", "call_note"], ["notes", "notes"], ["besoin", "besoin"], ["budget", "budget"], ["prochaine_action_le", "next_action_at"], ["prochaine_action", "next_action_note"]];
    for (const [from, to] of map) if (d[from] !== undefined) (patch as Record<string, unknown>)[to] = d[from];
    const names = await memberNames(ctx);
    const { before, after } = await crm.updateProspect(ctx.db, pid, patch, names);
    // Les automatisations internes (tâche de relance, passage en « Gagné ») tournent au nom du système, comme dans l'app. Aucun e-mail ici.
    try {
      const members = await ctx.members();
      await afterProspectChange(ctx.systemDb, before, after, { settings: await automationSettings(ctx.systemDb), members, effects: { now: ctx.now, notifyMember: async () => ({ status: "desactivee" }) } });
    } catch { /* best-effort, comme dans l'app */ }
    return prospectFull(ctx, pid);
  }),
  actions: {
    note: action("Ajoute une note libre à la chronologie du prospect.", z.strictObject({ texte: multi(4000).refine((s) => s.length > 0, "ne peut pas être vide.") }),
      async (ctx, pid, d) => { await oneProspect(ctx, pid); await crm.addNote(ctx.db, pid, d.texte); return prospectFull(ctx, pid); }),
  },
};

/* ─────────── Marketing : contacts ─────────── */

const contactFields = { nom: line(160).nullable().optional(), email: email.nullable().optional(), telephone: line(40).nullable().optional(), entreprise: line(120).nullable().optional(), etiquettes: tags.optional(), source: line(120).nullable().optional() };
const contactCreate = z.strictObject(contactFields);
const contactUpdate = z.strictObject(contactFields);
async function oneContact(ctx: ApiContext, cid: string) { const c = await ctx.db.get<MkContact>("marketing_contacts", cid); if (!c) throw notFound("Contact introuvable."); return c; }
async function contactFull(ctx: ApiContext, cid: string) {
  const c = await oneContact(ctx, cid);
  const [deals, stages] = await Promise.all([ctx.db.list<Prospect>("marketing_prospects", { where: [["eq", "contact_id", cid]], order: ["created_at", "desc"], limit: 50 }), mkStages(ctx)]);
  const byId = new Map(stages.map((s) => [s.id, s]));
  return { ...contactView(ctx, c), prospects: deals.map((p) => ({ id: p.id, etape: p.stage_id ? byId.get(p.stage_id)?.name ?? null : null, type_etape: p.stage_id ? byId.get(p.stage_id)?.kind ?? null : null, cree_le: p.created_at })) };
}
const contacts: Resource = {
  space: "marketing",
  description: "Contacts de l'espace Marketing : une fiche par personne (rapprochement par e-mail, puis par téléphone).",
  filters: { q: "nom, e-mail, téléphone ou entreprise contient…", etiquette: "étiquette exacte" },
  list: async (ctx, q, page) => {
    const where: Filter[] = [];
    if (q.q) where.push(["search", ["name", "email", "phone", "company"], q.q.slice(0, 80)]);
    if (q.etiquette) where.push(["has", "tags", q.etiquette.slice(0, 40)]);
    const [rows, total] = await Promise.all([ctx.db.list<MkContact>("marketing_contacts", { where, order: ["created_at", "desc"], limit: page.limit, offset: page.offset }), ctx.db.count("marketing_contacts", where)]);
    return { rows: rows.map((c) => contactView(ctx, c)), total };
  },
  get: (ctx, cid) => contactFull(ctx, cid),
  create: writer(contactCreate, async (ctx, d) => {
    const r = await crm.upsertContact(ctx.db, { name: d.nom, email: d.email, phone: d.telephone, company: d.entreprise, tags: d.etiquettes, source: d.source || "manuel" });
    return { ...(await contactFull(ctx, r.contact.id)), cree: r.created };
  }),
  update: patcher(contactUpdate, async (ctx, cid, d) => {
    await oneContact(ctx, cid);
    const patch: crm.ContactInput = {};
    if (d.nom !== undefined) patch.name = d.nom;
    if (d.email !== undefined) patch.email = d.email;
    if (d.telephone !== undefined) patch.phone = d.telephone;
    if (d.entreprise !== undefined) patch.company = d.entreprise;
    if (d.etiquettes !== undefined) patch.tags = d.etiquettes;
    if (d.source !== undefined) patch.source = d.source;
    await crm.updateContact(ctx.db, cid, patch);
    return contactFull(ctx, cid);
  }),
};

/* ─────────── Marketing : tâches ─────────── */

const MK_KIND_E = enumOf(MK_TASK_KIND), MK_STATUS_E = enumOf(MK_TASK_STATUS);
const mkTaskCreate = z.strictObject({ prospect_id: id, type: MK_KIND_E.optional(), titre: line(160).optional(), note: multi(2000).nullable().optional(), assigne_id: id.nullable().optional(), echeance: datetime.nullable().optional() });
const mkTaskUpdate = z.strictObject({ titre: req(160).optional(), note: multi(2000).nullable().optional(), assigne_id: id.nullable().optional(), echeance: datetime.nullable().optional(), statut: MK_STATUS_E.optional() });
async function oneMkTask(ctx: ApiContext, tid: string) { const t = await ctx.db.get<MarketingTask>("marketing_tasks", tid); if (!t) throw notFound("Tâche introuvable."); return t; }
const tachesMarketing: Resource = {
  space: "marketing",
  description: "Tâches de l'espace Marketing (à appeler, relances…), rattachées à un prospect.",
  filters: { statut: "ouverte | faite | annulee", type: Object.keys(MK_TASK_KIND).join(" | "), assigne_id: "membre", prospect_id: "prospect", en_retard: "true : ouvertes et échéance passée" },
  list: async (ctx, q, page) => {
    const where: Filter[] = [];
    if (q.statut) { if (!has(MK_TASK_STATUS, q.statut)) throw badRequest("« statut » : valeur non reconnue. Valeurs possibles : ouverte, faite, annulee."); where.push(["eq", "status", q.statut]); }
    if (q.type) { if (!has(MK_TASK_KIND, q.type)) throw badRequest(`« type » : valeur non reconnue. Valeurs possibles : ${Object.keys(MK_TASK_KIND).join(", ")}.`); where.push(["eq", "kind", q.type]); }
    if (q.assigne_id) where.push(["eq", "assignee_id", q.assigne_id]);
    if (q.prospect_id) where.push(["eq", "prospect_id", q.prospect_id]);
    if (yes(q.en_retard)) where.push(["eq", "status", "ouverte"], ["lt", "due_at", ctx.now().toISOString()]);
    const [rows, total, names] = await Promise.all([ctx.db.list<MarketingTask>("marketing_tasks", { where, order: ["created_at", "desc"], limit: page.limit, offset: page.offset }), ctx.db.count("marketing_tasks", where), memberNames(ctx)]);
    return { rows: rows.map((t) => mkTaskView(ctx, t, names)), total };
  },
  get: async (ctx, tid) => mkTaskView(ctx, await oneMkTask(ctx, tid), await memberNames(ctx)),
  create: writer(mkTaskCreate, async (ctx, d) => {
    await oneProspect(ctx, d.prospect_id).catch(() => { throw badRequest("« prospect_id » : ce prospect n'existe pas."); });
    const t = await crm.createTask(ctx.db, { prospect_id: d.prospect_id, kind: d.type, title: d.titre, note: d.note ?? null, assignee_id: await requireTeamMember(ctx, d.assigne_id, "assigne_id"), due_at: d.echeance ? new Date(d.echeance).toISOString() : null }, await memberNames(ctx));
    return mkTaskView(ctx, await oneMkTask(ctx, t.id), await memberNames(ctx));
  }),
  update: patcher(mkTaskUpdate, async (ctx, tid, d) => {
    await oneMkTask(ctx, tid);
    const patch: Parameters<typeof crm.updateTask>[2] = {};
    if (d.titre !== undefined) patch.title = d.titre;
    if (d.note !== undefined) patch.note = d.note;
    if (d.assigne_id !== undefined) patch.assignee_id = await requireTeamMember(ctx, d.assigne_id, "assigne_id");
    if (d.echeance !== undefined) patch.due_at = d.echeance ? new Date(d.echeance).toISOString() : null;
    if (Object.keys(patch).length) await crm.updateTask(ctx.db, tid, patch);
    if (d.statut !== undefined) await crm.closeTask(ctx.db, tid, d.statut);
    return mkTaskView(ctx, await oneMkTask(ctx, tid), await memberNames(ctx));
  }),
};

/* ─────────── Marketing : KPI déclarés ─────────── */

type Who = { who: string; name: string; role: string; viaLink: boolean };
interface DeclaredRow { who: string; day: string; metrics: Record<string, unknown> }
interface LinkPerson { id: string; name: string; role: string; active: boolean; last_entry_at: string | null }
const SETTER_KEYS = KPI_FIELDS.setter.map((f) => f.key);
/** Saisies déclarées (membres et liens de saisie) de `from` à `to`, avec les personnes, lues avec la clé service. Jamais un jeton de lien. */
async function declared(ctx: ApiContext, from: string, to: string) {
  const inRange: Filter[] = [["gte", "day", from], ["lte", "day", to]];
  const [memberRows, linkRows, linkPeopleRaw, team] = await Promise.all([
    ctx.db.list<{ profile_id: string; day: string; metrics: Record<string, unknown> }>("marketing_kpi_entries", { where: inRange, order: ["day", "desc"], limit: 6000 }).catch((e) => { if (isMissingTable(e)) return []; throw e; }),
    ctx.db.list<{ person_id: string; day: string; metrics: Record<string, unknown> }>(ENTRIES_TABLE, { where: inRange, order: ["day", "desc"], limit: 6000 }).catch((e) => { if (isMissingTable(e)) return []; throw e; }),
    ctx.db.list<Record<string, unknown>>(PEOPLE_TABLE, { columns: "id,name,role,active,last_entry_at", limit: 500 }).catch((e) => { if (isMissingTable(e)) return []; throw e; }),
    ctx.members(),
  ]);
  // Projection explicite : la mémoire (démo) renverrait toute la ligne, jeton compris.
  const links: LinkPerson[] = linkPeopleRaw.map((p) => ({ id: String(p.id), name: String(p.name ?? ""), role: String(p.role ?? ""), active: p.active === true, last_entry_at: typeof p.last_entry_at === "string" ? p.last_entry_at : null }));
  const rows: DeclaredRow[] = [
    ...memberRows.map((e) => ({ who: `m:${e.profile_id}`, day: e.day, metrics: e.metrics ?? {} })),
    ...linkRows.map((e) => ({ who: `l:${e.person_id}`, day: e.day, metrics: e.metrics ?? {} })),
  ];
  const withRows = new Set(rows.map((r) => r.who)), byId = new Map(team.map((m) => [m.id, m]));
  const people: Who[] = [];
  for (const m of team) if (m.marketing_role === "setter" || m.marketing_role === "closer" || withRows.has(`m:${m.id}`)) people.push({ who: `m:${m.id}`, name: m.name, role: m.marketing_role ?? (m.admin ? "admin" : "equipe"), viaLink: false });
  for (const w of withRows) if (w.startsWith("m:") && !byId.has(w.slice(2))) people.push({ who: w, name: "Ancien membre", role: "equipe", viaLink: false });
  for (const l of links) if (l.active || withRows.has(`l:${l.id}`)) people.push({ who: `l:${l.id}`, name: l.name, role: l.role, viaLink: true });
  const named = new Set(people.map((p) => p.who));
  for (const w of withRows) if (w.startsWith("l:") && !named.has(w)) people.push({ who: w, name: "Personne supprimée", role: "equipe", viaLink: true });
  return { rows, people, links, team };
}
const reportOut = (r: CloserReport) => ({
  jours_saisis: r.days, appels_prevus: r.totals.rdv_prevus, show_up: r.totals.show_up, no_show: r.totals.no_show, annules: r.totals.annules, non_qualifies: r.totals.non_qualifies,
  pitchs: r.totals.pitchs, closes: r.totals.closes, en_reflexion: r.totals.en_reflexion, cash_collecte: r.totals.cash, ca_signe: r.totals.ca_signe,
  taux_show_up: r.rates.showRate, taux_pitch: r.rates.pitchRate, taux_closing: r.rates.closeRate, closing_sur_pitch: r.rates.pitchClose, part_non_qualifies: r.rates.unqualified, panier_moyen: r.rates.average,
});
const setterTotals = (rows: DeclaredRow[]) => {
  const out = Object.fromEntries(SETTER_KEYS.map((k) => [k, 0])) as Record<string, number>;
  for (const r of rows) for (const k of SETTER_KEYS) { const n = Number(r.metrics?.[k]); if (Number.isFinite(n) && n > 0) out[k] += Math.round(n); }
  return { jours_saisis: new Set(rows.map((r) => r.day)).size, appels_passes: out.appels, appels_decroches: out.decroches, messages_envoyes: out.messages, conversations: out.conversations };
};
/** Rapport déclaré sur `jours` jours (aujourd'hui compris, dans le fuseau de l'espace Marketing) : closers et setters. */
export async function kpiReport(ctx: ApiContext, jours: number) {
  const tz = await ctx.timezone(), to = todayIn(tz, ctx.now()), from = shiftDay(to, -(jours - 1)), prevFrom = shiftDay(from, -jours);
  const { rows, people, links, team } = await declared(ctx, prevFrom, to);
  const cur = rows.filter((r) => r.day >= from && r.day <= to);
  // Closers : les mêmes que KPI › Closers (rôle closer, ou chiffres de closer saisis).
  const { listed } = closerPeople(people, rows, { from, to, prevFrom });
  const shown = new Set(listed.map((p) => p.who));
  const closers = listed.map((p) => ({ nom: p.name, via_lien: p.viaLink, ...reportOut(closerReport(cur.filter((r) => r.who === p.who))) }))
    .sort((a, b) => b.closes - a.closes || b.cash_collecte - a.cash_collecte || a.nom.localeCompare(b.nom, "fr"));
  const settersListed = people.filter((p) => p.role === "setter" || cur.some((r) => r.who === p.who && hasSetterFigures(r.metrics)));
  const setterShown = new Set(settersListed.map((p) => p.who));
  return {
    periode: { du: from, au: to, jours, fuseau: tz },
    source: "Chiffres déclarés chaque jour par l'équipe (comptes et liens de saisie), comme dans KPI › Closers. L'app ne les vérifie pas.",
    closers: { total: reportOut(closerReport(cur.filter((r) => shown.has(r.who)))), par_closer: closers },
    setters: { total: setterTotals(cur.filter((r) => setterShown.has(r.who))), par_setter: settersListed.map((p) => ({ nom: p.name, via_lien: p.viaLink, ...setterTotals(cur.filter((r) => r.who === p.who)) })) },
    membres: team.map((m) => ({ id: m.id, nom: m.name, role_appel: m.marketing_role, administrateur: m.admin, commercial: m.sales })),
    liens_de_saisie: links.map((l) => ({ id: l.id, nom: l.name, role: l.role, actif: l.active, derniere_saisie: l.last_entry_at })),
  };
}
const intParam = (v: string | undefined, def: number, name: string, min: number, max: number) => {
  if (v === undefined || v === "") return def;
  if (!/^\d{1,4}$/.test(v) || Number(v) < min || Number(v) > max) throw badRequest(`« ${name} » doit être un nombre entier entre ${min} et ${max}.`);
  return Number(v);
};
const kpi: Resource = {
  space: "marketing",
  description: "KPI déclarés par l'équipe commerciale sur une période : rapport des closers (closes, cash, CA signé, taux) et des setters, membres et liens de saisie.",
  read: { params: { jours: "période en jours, aujourd'hui compris (1 à 365, défaut 30)" }, run: (ctx, q) => kpiReport(ctx, intParam(q.jours, 30, "jours", 1, 365)) },
};
const appels: Resource = {
  space: "marketing",
  description: "Appels à venir : rendez-vous confirmés de l'app et agendas Google reliés (lecture seule).",
  filters: { jours: "fenêtre en jours à partir de maintenant (1 à 31, défaut 7)" },
  list: async (ctx, q, page) => {
    const n = intParam(q.jours, 7, "jours", 1, 31), now = ctx.now();
    return slice(await ctx.upcomingCalls(now, new Date(now.getTime() + n * 86400000)), page);
  },
};

export const RESOURCES: Record<string, Resource> = {
  clients, etapes, briefs, livrables, taches, factures, documents, connaissances, planning, activite,
  membres, "etapes-marketing": etapesMarketing, prospects, contacts, "taches-marketing": tachesMarketing, kpi, appels,
};
export const RESOURCE_NAMES = Object.keys(RESOURCES);

/* ═══════════════════════════ Résumé du fondateur ═══════════════════════════ */

const r2 = (n: number) => Math.round(n * 100) / 100;
export async function apiResume(ctx: ApiContext) {
  const now = ctx.now(), tz = await ctx.timezone().catch(() => "Europe/Paris"), day0 = todayIn(tz, now), monthKey = day0.slice(0, 7);
  const [all, stages, mgmtRows, invoices, briefsAll, livrablesAll, tasks] = await Promise.all([
    ctx.store.clients({ includeArchived: false }), ctx.store.stages(), ctx.store.management(), ctx.store.invoices(), ctx.store.briefs(), ctx.store.livrables(), ctx.store.tasks(),
  ]);
  const mgmt = new Map(mgmtRows.map((m) => [m.client_id, m.stage]));
  const live = all.filter((c) => c.status !== "archived");
  const factures = invoices.filter((i) => i.type === "facture");
  const ttc = (list: Invoice[]) => r2(list.reduce((a, i) => a + invoiceTotals(i).ttc, 0));
  const paidThisMonth = factures.filter((i) => i.status === "payee" && i.paid_at && todayIn(tz, new Date(i.paid_at)).startsWith(monthKey));
  const pending = factures.filter((i) => i.status === "envoyee"), late = factures.filter((i) => i.status === "en_retard");
  const rec = recurringRevenue(all, now.getTime());
  const byStatus = Object.fromEntries(Object.keys(INVOICE_STATUS).map((s) => [s, invoices.filter((i) => i.status === s).length]));
  const openTasks = tasks.filter((t) => t.status !== "termine");
  const todayUtc = now.toISOString().slice(0, 10);

  // Marketing
  const mkStagesAll = await mkStages(ctx);
  const open = mkStagesAll.filter((s) => s.active && s.kind === "ouvert");
  const openCounts = await Promise.all(open.map((s) => ctx.db.count("marketing_prospects", [["eq", "stage_id", s.id]])));
  const report = await kpiReport(ctx, 30);
  const until = new Date(now.getTime() + 7 * 86400000);
  const calls = await ctx.upcomingCalls(now, until);

  return {
    genere_le: now.toISOString(),
    fuseau: tz,
    ...(ctx.demo ? { avertissement: "Données de démonstration (aucune base reliée) : rien de tout cela n'est réel." } : {}),
    studio: {
      clients: {
        periode: "à ce jour", actifs: live.filter((c) => c.status === "active").length, en_onboarding: live.filter((c) => c.status === "onboarding").length,
        en_pause: live.filter((c) => c.status === "paused").length, total: live.length,
        par_etape: [...stages].sort((a, b) => a.position - b.position).map((s) => ({ cle: s.key, libelle: s.label, clients: live.filter((c) => stageOfClient(stages, mgmt, c.id) === s.key).length })),
      },
      facturation: {
        encaisse_ce_mois: { periode: { mois: monthKey, fuseau: tz }, montant_ttc: ttc(paidThisMonth), factures: paidThisMonth.length, regle: "Factures payées ce mois-ci (date de paiement), TTC." },
        a_encaisser: { periode: "à ce jour", montant_ttc: ttc(pending), factures: pending.length, dont_echeance_passee: pending.filter((i) => i.due_date < todayUtc).length, regle: "Factures envoyées, pas encore payées, TTC." },
        en_retard: { periode: "à ce jour", montant_ttc: ttc(late), factures: late.length, regle: "Factures marquées « En retard », TTC." },
        pieces: { periode: "toutes", total: invoices.length, par_statut: byStatus },
      },
      revenus_recurrents: {
        periode: "mensuel, à ce jour", source: "Facturation › Revenus récurrents (honoraires saisis sur les fiches clients)",
        mensuel: r2(rec.mrr), sur_12_mois: r2(rec.mrr * 12), clients_actifs_payants: rec.active.length, honoraire_moyen: rec.active.length ? r2(rec.mrr / rec.active.length) : null,
        a_risque: r2(rec.risky.reduce((a, c) => a + c.retainer, 0)), en_onboarding_non_comptes: r2(rec.coming.reduce((a, c) => a + c.retainer, 0)),
        fins_de_contrat_90_jours: rec.ending.length, contrats_echus: rec.expired.length,
      },
      validations: {
        periode: "à ce jour",
        briefs_a_controler: briefsAll.filter((b) => b.status === "attente_ibra").length, briefs_attente_client: briefsAll.filter((b) => b.status === "attente_client").length,
        livrables_a_controler: livrablesAll.filter((l) => l.status === "en_controle" || l.status === "correction").length, livrables_attente_client: livrablesAll.filter((l) => l.status === "attente_client").length,
      },
      taches: { periode: "à ce jour", ouvertes: openTasks.length, en_retard: openTasks.filter((t) => !!t.due_date && t.due_date < todayUtc).length, pour_aujourdhui: openTasks.filter((t) => t.due_date === todayUtc).length },
    },
    marketing: {
      prospects: { periode: "à ce jour", ouverts: openCounts.reduce((a, n) => a + n, 0), par_etape: open.map((s, i) => ({ id: s.id, cle: s.key, nom: s.name, prospects: openCounts[i] })) },
      kpi_declares: {
        periode: report.periode, source: report.source,
        closes: report.closers.total.closes, cash_collecte: report.closers.total.cash_collecte, ca_signe: report.closers.total.ca_signe,
        taux_closing: report.closers.total.taux_closing, jours_saisis: report.closers.total.jours_saisis,
      },
      appels_a_venir: { periode: { du: now.toISOString(), au: until.toISOString(), jours: 7 }, nombre: calls.length, prochains: calls.slice(0, 10) },
    },
  };
}

/* ═══════════════════════════ Points d'entrée (REST et MCP) ═══════════════════════════ */

export interface ApiResult { data: unknown; pagination?: Pagination; [k: string]: unknown }
const resourceOf = (name: string): Resource => {
  const r = has(RESOURCES, name) ? RESOURCES[name] : undefined;
  if (!r) throw notFound(`Ressource inconnue : « ${name} ». Liste des ressources : GET /api/v1.`);
  return r;
};
const checkId = (v: unknown): string => { if (typeof v !== "string" || !ID_RE.test(v)) throw notFound("Élément introuvable."); return v; };
/** Paramètres de liste : seulement les filtres déclarés, `limit` et `offset`. Un filtre inconnu est refusé. */
function queryOf(r: Resource, raw: Record<string, unknown>): Q {
  const allowed = new Set([...Object.keys(r.filters ?? {}), ...Object.keys(r.read?.params ?? {}), ...(r.list ? ["limit", "offset"] : [])]);
  const out: Q = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!allowed.has(k)) throw badRequest(`Filtre inconnu : « ${k} ». Filtres possibles : ${[...allowed].join(", ") || "aucun"}.`);
    if (v === undefined || v === null) continue;
    const p = qv.safeParse(v);
    if (!p.success) throw badRequest(`« ${k} » : texte court attendu.`);
    out[k] = p.data.trim();
  }
  for (const k of ["archives", "corbeille", "ouvertes", "en_retard", "epingle", "inactives"]) if (allowed.has(k) && !isBool(out[k])) throw badRequest(`« ${k} » : true ou false attendu.`);
  for (const k of ["client_id", "assigne_id", "setter_id", "closer_id", "prospect_id"]) if (out[k] && !ID_RE.test(out[k]!) && !(k === "client_id" && out[k] === "interne")) throw badRequest(`« ${k} » doit être un identifiant valide.`);
  return out;
}
const withDemo = (ctx: ApiContext, r: ApiResult): ApiResult => (ctx.demo ? { ...r, demo: true } : r);
/** Toute erreur devient une ApiError ; une erreur inattendue (500) est écrite au journal du serveur, jamais renvoyée. */
async function guard<T>(ctx: ApiContext, what: string, fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch (e) {
    const err = toApiError(e);
    if (err.status >= 500) ctx.logError?.(`[api cockpit] ${what} : ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`.slice(0, 500));
    throw err;
  }
}

export async function apiList(ctx: ApiContext, name: string, raw: Record<string, unknown> = {}): Promise<ApiResult> {
  return guard(ctx, `liste ${name}`, async () => {
    const r = resourceOf(name), q = queryOf(r, raw);
    if (r.read) return withDemo(ctx, { data: await r.read.run(ctx, q) });
    if (!r.list) throw new ApiError(405, "methode_non_permise", "Cette ressource ne se liste pas.");
    const page = pageOf(q);
    const res = await r.list(ctx, q, page);
    const { rows, total, next, ...extra } = res as ListResult & Record<string, unknown>;
    const more = total === null ? !!next : page.offset + page.limit < total;
    return withDemo(ctx, { data: rows, pagination: { limit: page.limit, offset: page.offset, total, suivant: more ? page.offset + page.limit : null }, ...extra });
  });
}
export async function apiGet(ctx: ApiContext, name: string, rawId: unknown): Promise<ApiResult> {
  return guard(ctx, `fiche ${name}`, async () => {
    const r = resourceOf(name);
    if (!r.get) throw new ApiError(405, "methode_non_permise", r.read ? "Cette ressource se lit sans identifiant : GET /api/v1/" + name + "." : "Cette ressource n'a pas de fiche : utilise la liste.");
    return withDemo(ctx, { data: await r.get(ctx, checkId(rawId)) });
  });
}
export async function apiCreate(ctx: ApiContext, name: string, body: unknown): Promise<ApiResult> {
  return guard(ctx, `création ${name}`, async () => {
    const r = resourceOf(name);
    if (!r.create) throw new ApiError(405, "methode_non_permise", "Cette ressource ne se crée pas avec l'API.");
    return withDemo(ctx, { data: await r.create.run(ctx, parse(r.create.schema, body ?? {})) });
  });
}
export async function apiUpdate(ctx: ApiContext, name: string, rawId: unknown, body: unknown): Promise<ApiResult> {
  return guard(ctx, `modification ${name}`, async () => {
    const r = resourceOf(name);
    if (!r.update) throw new ApiError(405, "methode_non_permise", "Cette ressource ne se modifie pas avec l'API.");
    const itemId = checkId(rawId);
    const data = parse(r.update.schema, body ?? {}) as Record<string, unknown>;
    if (!Object.values(data).some((v) => v !== undefined)) throw badRequest("Aucun champ à modifier.");
    return withDemo(ctx, { data: await r.update.run(ctx, itemId, data) });
  });
}
export async function apiAction(ctx: ApiContext, name: string, rawId: unknown, actionName: string, body: unknown): Promise<ApiResult> {
  return guard(ctx, `action ${name}`, async () => {
    const r = resourceOf(name);
    const a = r.actions && has(r.actions, actionName) ? r.actions[actionName] : undefined;
    if (!a) throw notFound(`Action inconnue : « ${actionName} ».${r.actions ? ` Actions possibles : ${Object.keys(r.actions).join(", ")}.` : " Cette ressource n'a pas d'action."}`);
    const itemId = checkId(rawId);
    return withDemo(ctx, { data: await a.run(ctx, itemId, parse(a.schema, body ?? {})) });
  });
}
export async function apiResumeResult(ctx: ApiContext): Promise<ApiResult> { return guard(ctx, "résumé", async () => withDemo(ctx, { data: await apiResume(ctx) })); }

/** Champs d'écriture d'un schéma (auto-documentation). */
const fieldsOf = (s: z.ZodType | undefined): string[] => {
  const shape = (s as unknown as { shape?: Record<string, unknown> } | undefined)?.shape;
  return shape ? Object.keys(shape) : [];
};
/** GET /api/v1 : qui est connecté, ce que l'on peut faire. */
export function apiIndex(ctx: ApiContext): ApiResult {
  const base = "/api/v1";
  return withDemo(ctx, {
    data: {
      api: "IconFlow · API du cockpit fondateur", version: "v1",
      compte: { id: ctx.account.id, nom: ctx.account.name },
      documentation: "docs/API.md",
      authentification: "En-tête « Authorization: Bearer <jeton> », jamais dans l'adresse.",
      limites: { requetes_par_minute: 120, pagination: { limit_par_defaut: PAGE_DEFAULT, limit_max: PAGE_MAX } },
      resume: `GET ${base}/resume`,
      ressources: RESOURCE_NAMES.map((n) => {
        const r = RESOURCES[n];
        return {
          nom: n, espace: r.space, description: r.description,
          lister: r.list ? `GET ${base}/${n}` : undefined,
          lire: r.read ? `GET ${base}/${n}` : r.get ? `GET ${base}/${n}/{id}` : undefined,
          creer: r.create ? `POST ${base}/${n}` : undefined,
          modifier: r.update ? `PATCH ${base}/${n}/{id}` : undefined,
          filtres: r.list || r.read ? { ...(r.filters ?? {}), ...(r.read?.params ?? {}), ...(r.list ? { limit: `1 à ${PAGE_MAX} (défaut ${PAGE_DEFAULT})`, offset: "à partir de 0" } : {}) } : undefined,
          champs_creation: r.create ? fieldsOf(r.create.schema) : undefined,
          champs_modification: r.update ? fieldsOf(r.update.schema) : undefined,
          actions: r.actions ? Object.entries(r.actions).map(([k, a]) => ({ nom: k, appel: `POST ${base}/${n}/{id}/${k}`, description: a.description, champs: fieldsOf(a.schema) })) : undefined,
        };
      }),
      impossible: [
        "Supprimer définitivement quoi que ce soit (pas de DELETE) : archive ou fais-le dans Studio.",
        "Envoyer un message ou un e-mail à un client ou à un prospect.",
        "Lire un jeton d'intégration, un mot de passe, un jeton de lien public ou une clé serveur.",
      ],
    },
  });
}
