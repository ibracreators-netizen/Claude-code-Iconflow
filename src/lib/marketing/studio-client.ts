/**
 * Un prospect closé devient un client de Studio. C'est le seul endroit où l'espace Marketing écrit dans Studio.
 *
 * Écrit UNE fois contre `Db` (Marketing) et `StudioPort` (Studio, réduit à ce qu'il faut), sans dépendance serveur :
 * le même code sert à la signature, au clic de l'administrateur, au rattrapage et à l'API du cockpit, et se vérifie
 * hors ligne (scripts/studio-client-selfcheck.ts). Le branchement sur le magasin de Studio est dans studio-port.ts ;
 * la partie serveur (qui agit, avec quelle clé) dans studio-client-server.ts.
 *
 * Le lien vit dans marketing_client_proposals, une ligne par prospect, sans colonne ajoutée :
 *   en_attente, sans date de décision   → à créer (ou bloqué : la raison est recalculée à la lecture)
 *   en_attente, avec date de décision   → réservé depuis cette date : un passage est en train de créer
 *   en_attente, avec client_id          → à relier de nouveau à ce client (affaire re-signée, client pas encore rouvert)
 *   cree + client_id                    → relié (le client a pu être supprimé depuis dans Studio)
 *   ignoree                             → écarté par l'administrateur
 */
import { slugify } from "@/lib/utils";
import type { Db, Filter } from "./db";
import { isLost, isSigned, listStages, normalizeEmail } from "./crm";
import type { Contact, Prospect } from "./types";

/* ─────────────────────────── Port Studio ─────────────────────────── */

/** `stage` : l'étape de suivi telle que Studio l'affiche (la première si le client n'a pas encore de suivi). */
export interface StudioClient { id: string; name: string; slug: string; status: string; email: string | null; stage: string | null }
export interface StudioStage { key: string; label: string }
export interface StudioSnapshot { clients: StudioClient[]; contactEmails: Array<{ client_id: string; email: string }>; stages: StudioStage[] }

/** Ce que la logique demande à Studio. Tout y est écrit au nom d'un administrateur. */
export interface StudioPort {
  /** Les clients (archivés compris), les e-mails de leurs contacts et les étapes du pipeline, dans l'ordre, lus maintenant. */
  snapshot(): Promise<StudioSnapshot>;
  /** Repère (`slug`) déjà pris : lève une erreur « 23505 », comme la base. */
  createClient(input: { name: string; slug: string; email: string | null }): Promise<{ id: string; name: string }>;
  /** Place le client à cette étape de démarrage : restauré s'il était archivé, notes du suivi gardées. */
  startAt(clientId: string, stage: string): Promise<void>;
  addContact(clientId: string, person: { name: string; email: string | null; phone: string | null }): Promise<void>;
  addTask(clientId: string, task: { title: string; due: string }): Promise<void>;
  addBrief(clientId: string, brief: { month: string; title: string }): Promise<void>;
  /** Ligne au journal d'activité du client. */
  journal(clientId: string, text: string): Promise<void>;
}

/** Mention ajoutée au journal d'activité de Studio (une information interne à l'agence, jamais montrée au client). */
export const viaMarketing = (closer?: string | null) => `via IconFlow Marketing${closer ? ` (signé par ${closer})` : ""}`;
/** Tâches posées dans Studio à la création du client, dans cet ordre. Modifiables ensuite dans Studio › Tâches. */
export const ONBOARDING_TASKS = ["Appel de lancement avec le client", "Récupérer les accès (compte publicitaire, site, visuels)", "Remplir le Brain du client", "Inviter le client sur son portail"];
/** Une réservation plus vieille que cela est restée en plan (serveur coupé au milieu) : l'administrateur peut la débloquer. */
export const STUCK_AFTER_MS = 5 * 60_000;
export const NAME_NEEDED = "Renseigne le nom ou l'entreprise du contact";
export const LOST_DEAL = "Cette affaire est perdue";

/* ─────────────────────────── État du lien ─────────────────────────── */

const TABLE = "marketing_client_proposals";
export interface Proposal { id: string; prospect_id: string; status: "en_attente" | "cree" | "ignoree"; client_id: string | null; decided_by: string | null; decided_at: string | null; created_at: string }
export type StudioLink =
  | { kind: "aucun" } | { kind: "attente" } | { kind: "supprime" }
  /** `deleted` : écarté après la suppression du client dans Studio. */
  | { kind: "ecarte"; deleted: boolean }
  | { kind: "en_cours"; stuck: boolean }
  | { kind: "relie"; client: StudioClient };

const isStuck = (row: Proposal, now: Date) => !!row.decided_at && now.getTime() - Date.parse(row.decided_at) > STUCK_AFTER_MS;
/** Où en est le lien, avec les clients de Studio qui existent maintenant (au moins celui de la proposition). */
export function linkOf(row: Proposal | null | undefined, clients: StudioClient[], now: Date = new Date()): StudioLink {
  if (!row) return { kind: "aucun" };
  if (row.status === "ignoree") return { kind: "ecarte", deleted: !!row.client_id };
  if (row.status === "en_attente" && row.decided_at) return { kind: "en_cours", stuck: isStuck(row, now) };
  const client = row.client_id ? clients.find((c) => c.id === row.client_id) : undefined;
  if (row.status === "cree" && client) return { kind: "relie", client };
  // Déjà relié un jour, client supprimé depuis dans Studio : il n'est jamais recréé tout seul.
  if (row.status === "cree" || (row.client_id && !client)) return { kind: "supprime" };
  return { kind: "attente" };
}
/** Nom de l'étape où se trouve le client, comme dans le pipeline de Studio. */
export const stageLabelOf = (client: Pick<StudioClient, "stage" | "status">, stages: StudioStage[]): string | null =>
  client.status === "archived" ? "Archivé" : stages.find((s) => s.key === client.stage)?.label ?? stages[0]?.label ?? null;

export async function proposalOf(db: Db, prospectId: string): Promise<Proposal | null> {
  return (await db.list<Proposal>(TABLE, { where: [["eq", "prospect_id", prospectId]], limit: 1 }))[0] ?? null;
}
/** Pose la proposition « en attente » si le prospect n'en a pas encore. Rejouable, même par deux passages à la fois. */
export async function propose(db: Db, prospectId: string): Promise<Proposal> {
  const known = await proposalOf(db, prospectId);
  if (known) return known;
  try { return await db.insert<Proposal>(TABLE, { prospect_id: prospectId, status: "en_attente" }); }
  catch (e) { const other = await proposalOf(db, prospectId); if (other) return other; throw e; }
}
/** Rendue à l'administrateur : à traiter, réservée par personne. Le client éventuel (`client_id`) reste noté. */
const WAITING = { status: "en_attente", decided_by: null, decided_at: null } as const;
/** « Cette ligne, encore dans l'état où je l'ai lue » : la condition des écritures qui réservent ou décident. */
const unchanged = (row: Proposal): Filter[] => [["eq", "id", row.id], ["eq", "status", row.status], row.decided_at ? ["eq", "decided_at", row.decided_at] : ["null", "decided_at"]];

/* ─────────────────────────── Que faire de ce prospect ? ─────────────────────────── */

export type StudioChoice = { kind: "relier"; clientId: string } | { kind: "autre" };
export type StudioPlan =
  | { kind: "nom" }
  | { kind: "choix"; why: "nom" | "email"; candidates: StudioClient[] }
  | { kind: "relier"; client: StudioClient; restart: boolean }
  | { kind: "creer"; name: string; slug: string };

const text = (v: string | null | undefined) => v?.replace(/\s+/g, " ").trim() || null;
/** Nom du client : l'entreprise du contact, sinon son nom, sinon le nom du prospect. null : rien n'est connu. */
export const clientNameOf = (p: Pick<Prospect, "name">, c: Pick<Contact, "company" | "name"> | null): string | null => text(c?.company) ?? text(c?.name) ?? text(p.name);
const emailOf = (p: Pick<Prospect, "email">, c: Pick<Contact, "email"> | null) => normalizeEmail(c?.email ?? p.email);

/** L'étape où démarre un client : « Onboarding », ou la première si elle a été retirée du pipeline de Studio. */
export const startStage = (stages: StudioStage[]): StudioStage | null => stages.find((s) => s.key === "onboarding") ?? stages[0] ?? null;
/**
 * L'étape où une mission est finie : « Terminé », même si une étape a été ajoutée après elle. Retirée du pipeline, c'est la
 * dernière, sauf « En cours » ou celle du démarrage (null : aucune étape ne dit qu'une mission est finie).
 */
const endStage = (stages: StudioStage[]): string | null => {
  if (stages.some((s) => s.key === "completed")) return "completed";
  const last = stages.at(-1)?.key;
  return last && last !== "in_progress" && last !== startStage(stages)?.key ? last : null;
};
/** Archivé, ou mission finie : une nouvelle signature la rouvre. */
const finished = (c: StudioClient, stages: StudioStage[]) => c.status === "archived" || (!!c.stage && c.stage === endStage(stages));
const sameName = (c: StudioClient, name: string) => { const s = slugify(name); return s ? c.slug === s || slugify(c.name) === s : c.name.trim().toLowerCase() === name.trim().toLowerCase(); };
function freeSlug(base: string, clients: StudioClient[]): string {
  const taken = new Set(clients.map((c) => c.slug));
  let slug = base; for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

/**
 * Décide sans rien écrire. Dans l'ordre : le client qu'a déjà eu cette affaire (`own`), celui relié à une autre affaire du même contact, puis le client au
 * même e-mail (le sien, puis celui d'un de ses contacts). Le même nom seul ne suffit pas : l'administrateur choisit.
 */
export function planFor(input: { prospect: Pick<Prospect, "id" | "name" | "email" | "contact_id">; contact: Pick<Contact, "company" | "name" | "email"> | null; studio: StudioSnapshot; own?: string | null; siblings?: string[]; choice?: StudioChoice | null }): StudioPlan {
  const { prospect, contact, studio, choice } = input, { clients, stages } = studio;
  const name = clientNameOf(prospect, contact), email = emailOf(prospect, contact);
  const link = (client: StudioClient): StudioPlan => ({ kind: "relier", client, restart: finished(client, stages) });
  if (choice?.kind === "relier") {
    const client = clients.find((c) => c.id === choice.clientId);
    if (!client) throw new Error("Ce client n'existe plus dans Studio.");
    return link(client);
  }
  if (choice?.kind !== "autre") {
    const withEmail = () => {
      const is = (v: string | null) => !!v && v.trim().toLowerCase() === email;
      const own = clients.filter((c) => is(c.email));
      if (own.length) return own;
      const ids = new Set(studio.contactEmails.filter((c) => is(c.email)).map((c) => c.client_id));
      return clients.filter((c) => ids.has(c.id));
    };
    for (const found of [clients.filter((c) => c.id === input.own), clients.filter((c) => input.siblings?.includes(c.id)), email ? withEmail() : []]) {
      if (!found.length) continue;
      const one = found.length === 1 ? found[0] : name ? found.find((c) => sameName(c, name)) : undefined;
      return one ? link(one) : { kind: "choix", why: "email", candidates: found };
    }
    const twins = name ? clients.filter((c) => sameName(c, name)) : [];
    if (twins.length) return { kind: "choix", why: "nom", candidates: twins };
  }
  if (!name) return { kind: "nom" };
  // Un nom sans lettre latine ni chiffre ne donne aucun repère : on en tire un du contact (le même pour toutes ses
  // affaires, donc jamais deux clients pour deux signatures simultanées). Le nom affiché ne change pas.
  return { kind: "creer", name, slug: freeSlug(slugify(name) || `client-${slugify(prospect.contact_id ?? prospect.id).slice(0, 8)}`, clients) };
}
/** Pourquoi rien n'est créé, en clair. `team` : pour l'équipe commerciale, sans rien dire des clients de Studio. */
export function blockedText(plan: Extract<StudioPlan, { kind: "nom" | "choix" }>, team = false): string {
  if (plan.kind === "nom") return NAME_NEEDED;
  if (team) return "L'administrateur doit confirmer le client";
  return plan.why === "nom" ? `Un client « ${plan.candidates[0].name} » existe déjà dans Studio` : "Plusieurs clients de Studio correspondent à ce contact";
}

/* ─────────────────────────── Créer ou relier ─────────────────────────── */

/** « propose » : rien n'a été tenté, la proposition attend l'administrateur (création automatique coupée, ou lot trop long). */
export type StudioStatus = "cree" | "relie" | "deja" | "propose" | "bloque" | "supprime" | "ecarte" | "en_cours" | "erreur";
export interface StudioResult {
  status: StudioStatus;
  clientId: string | null;
  clientName: string | null;
  /** Étape du client dans Studio après ce passage (son nom affiché). */
  stage: string | null;
  /** Pourquoi rien n'est créé : pour l'administrateur, puis pour l'équipe commerciale (sans rien dire de Studio). */
  reason: string | null;
  teamReason: string | null;
  /** Client existant dont la mission était finie : il est revenu au démarrage. */
  restarted: boolean;
  /** Ce qui n'a pas pu être posé avec le client (il reste créé). */
  missing: string[];
}
export interface EnsureOptions {
  /** « auto » : une signature. « admin » : le clic d'un administrateur, seul à pouvoir recréer, reprendre ou débloquer. */
  by: "auto" | "admin";
  /** L'administrateur qui a cliqué : auteur dans la chronologie. Absent : le système. */
  author?: string | null;
  choice?: StudioChoice | null;
  /** Cette affaire n'était pas signée juste avant : si son client a fini sa mission, il est rouvert. */
  resigned?: boolean;
  now?: () => Date;
}

/** Début de la clé des essais vers Studio au journal ; la règle « Signé » elle-même écrit « signed:… ». */
const RUN_KEY = "studio:";
export const studioResult = (status: StudioStatus, more: Partial<StudioResult> = {}): StudioResult => ({ status, clientId: null, clientName: null, stage: null, reason: null, teamReason: null, restarted: false, missing: [], ...more });
const messageOf = (e: unknown) => String((e as { message?: string })?.message ?? e ?? "").trim();
const isDuplicate = (e: unknown) => (e as { code?: string })?.code === "23505" || /23505|duplicate key/i.test(messageOf(e));
const plural = (n: number, one: string) => `${n} ${one}${n > 1 ? "s" : ""}`;

/** Écrit un essai au journal des automatisations (carte « IconFlow Studio » des Réglages) et dans la chronologie. Au mieux. */
async function trace(db: Db, prospectId: string, at: Date, entry: { ok: boolean; action: string; detail?: string | null; author?: string | null }) {
  // Un journal absent n'arrête rien : la création compte plus que sa trace.
  await Promise.allSettled([
    db.insert("marketing_automation_runs", { rule: "signed", dedupe_key: `${RUN_KEY}${prospectId}:${at.toISOString()}`, prospect_id: prospectId, action: entry.action.slice(0, 300), ok: entry.ok, detail: entry.detail?.slice(0, 400) ?? null }),
    db.insert("marketing_prospect_events", { prospect_id: prospectId, kind: "automatisation", data: { regle: "Client dans Studio", detail: entry.action }, created_by: entry.author ?? db.actor }),
  ]);
}
/** Clients déjà reliés aux autres affaires du même contact. */
async function siblingClients(db: Db, prospect: Pick<Prospect, "id" | "contact_id">): Promise<string[]> {
  if (!prospect.contact_id) return [];
  const others = await db.list<{ id: string }>("marketing_prospects", { where: [["eq", "contact_id", prospect.contact_id], ["neq", "id", prospect.id]], limit: 100 });
  if (!others.length) return [];
  const rows = await db.list<Proposal>(TABLE, { where: [["in", "prospect_id", others.map((o) => o.id)], ["eq", "status", "cree"], ["notnull", "client_id"]] });
  return rows.map((r) => r.client_id as string);
}
/** Ce que donnerait un clic maintenant, pour ce prospect (fiche). Rien n'est écrit. */
export async function planOf(db: Db, prospect: Prospect, contact: Contact | null, studio: StudioSnapshot): Promise<StudioPlan> {
  const [row, siblings] = await Promise.all([proposalOf(db, prospect.id), siblingClients(db, prospect)]);
  return planFor({ prospect, contact, studio, own: row?.client_id, siblings });
}

/**
 * Relie ce prospect à un client de Studio : celui qui existe déjà, sinon un nouveau. Rejouable : appelé dix fois, ou
 * par deux onglets en même temps, il ne crée jamais deux clients (la proposition est réservée par une écriture
 * conditionnelle avant de créer, et le repère d'un client est unique dans Studio). Ne lève que si le prospect n'existe
 * pas ou si l'espace Marketing ne répond pas : un échec côté Studio est noté, visible, et peut être retenté.
 */
export async function ensureStudioClient(db: Db, studio: StudioPort, prospectId: string, opts: EnsureOptions): Promise<StudioResult> {
  const admin = opts.by === "admin", now = opts.now ?? (() => new Date()), author = admin ? opts.author ?? null : null;
  const prospect = await db.get<Prospect>("marketing_prospects", prospectId);
  if (!prospect) throw new Error("Prospect introuvable.");
  const [contact, stages] = await Promise.all([prospect.contact_id ? db.get<Contact>("marketing_contacts", prospect.contact_id) : null, listStages(db, { includeInactive: true })]);
  /** `reopened` : ce client existe déjà, c'est sa remise au démarrage qui n'a pas marché. */
  const failed = async (e: unknown, reopened?: { client: StudioClient; stage: string }) => {
    const reason = messageOf(e) || "erreur inconnue";
    await trace(db, prospectId, now(), { ok: false, action: `Client pas ${reopened ? `remis en ${reopened.stage}` : "créé"} dans Studio : une erreur est survenue`, detail: reason, author });
    return studioResult("erreur", { reason, teamReason: `L'administrateur doit ${reopened ? "rouvrir le" : "finir la création du"} client`, clientName: reopened?.client.name ?? null, stage: reopened?.stage ?? null });
  };

  for (let turn = 0; turn < 5; turn++) {
    // La proposition et les autres affaires du contact sont relues à chaque tour, AVANT Studio : un client tout juste
    // relié est alors forcément vu.
    const [row, siblings] = await Promise.all([propose(db, prospectId), siblingClients(db, prospect)]);
    let snap: StudioSnapshot;
    try { snap = await studio.snapshot(); } catch (e) {
      // Affaire re-signée : sans réponse de Studio, on ne sait pas s'il faut rouvrir son client. Elle attend l'administrateur.
      if (opts.resigned && row.status === "cree" && row.client_id) await db.updateWhere(TABLE, unchanged(row), WAITING).catch(() => undefined);
      return failed(e);
    }
    const link = linkOf(row, snap.clients, now());
    const start = startStage(snap.stages);
    // Re-signée alors que son client est archivé ou à la dernière étape : il repart au démarrage. En cours de mission, il ne bouge pas.
    const reopen = link.kind === "relie" && !!opts.resigned && !!start && finished(link.client, snap.stages) ? link.client : null;
    if (link.kind === "relie" && !reopen) return studioResult("deja", { clientId: link.client.id, clientName: link.client.name, stage: stageLabelOf(link.client, snap.stages) });
    if (link.kind === "en_cours") {
      if (!admin || !link.stuck) return studioResult("en_cours", { teamReason: "La création du client est en cours" });
      // Réservation restée en plan : l'administrateur la rend, puis on reprend normalement.
      await db.updateWhere(TABLE, unchanged(row), { decided_by: null, decided_at: null });
      continue;
    }
    // Une affaire perdue ne crée ni ne relie jamais de client, même depuis une page restée ouverte.
    if (isLost(prospect, stages)) return studioResult("bloque", { reason: LOST_DEAL, teamReason: LOST_DEAL });
    if (!admin && (link.kind === "supprime" || link.kind === "ecarte")) return studioResult(link.kind);

    let plan: StudioPlan;
    try { plan = reopen ? { kind: "relier", client: reopen, restart: true } : planFor({ prospect, contact, studio: snap, own: row.client_id, siblings, choice: opts.choice }); } catch (e) { return studioResult("bloque", { reason: messageOf(e).replace(/\.$/, "") }); }
    if (plan.kind === "nom" || plan.kind === "choix") {
      if (!admin) await trace(db, prospectId, now(), { ok: false, action: `Client pas encore créé dans Studio. ${blockedText(plan, true)}.` });
      return studioResult("bloque", { reason: blockedText(plan), teamReason: blockedText(plan, true) });
    }

    // Réservation : seule l'écriture qui trouve la ligne encore dans l'état lu l'obtient.
    const [mine] = await db.updateWhere<Proposal>(TABLE, unchanged(row), { status: "en_attente", decided_by: author, decided_at: now().toISOString() });
    if (!mine) continue;
    // Le lien est posé dès que le client existe. Si la réservation a été reprise entre-temps, il est posé quand même :
    // un client créé pour ce prospect ne doit jamais rester sans lien.
    const attach = async (clientId: string) => {
      const done = { status: "cree", client_id: clientId, decided_by: author, decided_at: now().toISOString() };
      if (!(await db.updateWhere(TABLE, unchanged(mine), done)).length) await db.update(TABLE, row.id, done);
    };
    try {
      if (plan.kind === "relier") {
        if (plan.restart && start) await studio.startAt(plan.client.id, start.key);
        await attach(plan.client.id);
        await studio.journal(plan.client.id, reopen ? "Nouvelle signature dans Marketing" : "Relié à un prospect de Marketing").catch(() => undefined);
        await trace(db, prospectId, now(), { ok: true, action: reopen ? `Nouvelle signature : client remis en ${start!.label} dans Studio` : `Relié à un client déjà présent dans Studio${plan.restart && start ? ` · remis en ${start.label}` : ""}`, author });
        return studioResult(reopen ? "deja" : "relie", { clientId: plan.client.id, clientName: plan.client.name, restarted: plan.restart, stage: plan.restart ? start?.label ?? null : stageLabelOf(plan.client, snap.stages) });
      }
      const client = await studio.createClient({ name: plan.name, slug: plan.slug, email: emailOf(prospect, contact) });
      await attach(client.id);
      const { missing, summary } = await welcome(studio, client, { start, prospect, contact, now: now() });
      await trace(db, prospectId, now(), { ok: missing.length === 0, action: summary, detail: missing.length ? `Il manque : ${missing.join(", ")}` : null, author });
      return studioResult("cree", { clientId: client.id, clientName: client.name, missing, stage: start?.label ?? null });
    } catch (e) {
      // La réservation est rendue : la proposition reprend l'état d'avant, un nouvel essai est possible tout de suite.
      // Client à rouvrir : la vente attend l'administrateur, elle garde son client.
      await db.updateWhere(TABLE, unchanged(mine), reopen ? WAITING : { status: row.status, decided_by: row.decided_by, decided_at: row.decided_at }).catch(() => undefined);
      // Un client du même nom vient d'apparaître : on relit Studio et on décide à nouveau.
      if (isDuplicate(e)) continue;
      return failed(e, reopen && start ? { client: reopen, stage: start.label } : undefined);
    }
  }
  return studioResult("en_cours", { teamReason: "La création du client est en cours" });
}

/**
 * Le client arrive prêt à démarrer. Au mieux : si l'une de ces écritures échoue, il reste créé et l'app dit ce qui manque.
 * Elles ne dépendent pas l'une de l'autre et partent ensemble : la personne qui signe attend moins. Seules les tâches
 * se suivent, pour garder leur ordre.
 */
async function welcome(studio: StudioPort, client: { id: string; name: string }, from: { start: StudioStage | null; prospect: Prospect; contact: Contact | null; now: Date }): Promise<{ missing: string[]; summary: string }> {
  const missing: string[] = [], { start, prospect, contact } = from;
  const attempt = async (write: () => Promise<void>) => { try { await write(); return true; } catch { return false; } };
  const person = text(contact?.name) ?? text(prospect.name), email = emailOf(prospect, contact), phone = text(contact?.phone) ?? text(prospect.phone);
  const day = (n: number) => new Date(from.now.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const addTasks = async () => { let done = 0; for (const [i, title] of ONBOARDING_TASKS.entries()) if (await attempt(() => studio.addTask(client.id, { title, due: day(2 + i * 2) }))) done++; return done; };
  const [placed, reachable, tasks, brief] = await Promise.all([
    !start || attempt(() => studio.startAt(client.id, start.key)),
    !(person || email || phone) || attempt(() => studio.addContact(client.id, { name: person ?? client.name, email, phone })),
    addTasks(),
    attempt(() => studio.addBrief(client.id, { month: day(0).slice(0, 7), title: `Premier brief · ${client.name}` })),
  ]);
  if (start && !placed) missing.push(`l'étape « ${start.label} »`);
  if (!reachable) missing.push("le contact principal");
  if (tasks < ONBOARDING_TASKS.length) missing.push(`${plural(ONBOARDING_TASKS.length - tasks, "tâche")} d'onboarding`);
  if (!brief) missing.push("le premier brief");
  const summary = [`Client « ${client.name} » créé dans Studio`, tasks ? `${plural(tasks, "tâche")} d'onboarding` : null, brief ? "premier brief ouvert" : null, missing.length ? `il manque : ${missing.join(", ")}` : null];
  return { missing, summary: summary.filter(Boolean).join(" · ") };
}

/**
 * Écarte la création pour ce prospect : plus rien ne la relance, sauf l'administrateur. Aussi pour une vente dont le
 * client a été supprimé. `exists` : ce client est-il encore dans Studio ? (Demandé seulement si la vente en a déjà eu un.)
 */
export async function dismissStudioClient(db: Db, prospectId: string, opts: { author: string | null; exists: (clientId: string) => Promise<boolean>; now?: Date }): Promise<void> {
  const { author, now = new Date() } = opts, row = await propose(db, prospectId), link = linkOf(row, [], now);
  if (link.kind === "en_cours" && !link.stuck) throw new Error("La création du client est en cours. Réessaie dans un instant.");
  const over = row.status === "ignoree" || (row.status === "cree" && !!row.client_id && await opts.exists(row.client_id));
  const done = over ? [] : await db.updateWhere<Proposal>(TABLE, unchanged(row), { status: "ignoree", decided_by: author, decided_at: now.toISOString() });
  if (!done.length) throw new Error("Cette proposition a déjà été traitée.");
  await trace(db, prospectId, now, { ok: true, action: "Création du client dans Studio écartée", author });
}

/** Ce que l'app dit après un essai. `team` : setter, closer ou membre limité, sans rien dire des clients de Studio. */
export function resultText(r: StudioResult, team = false): string {
  const at = r.stage ? ` en ${r.stage}` : "";
  if (team) return ["cree", "relie", "deja"].includes(r.status) ? "Client transmis à Studio." : r.teamReason ? `${r.teamReason}.` : "Client pas transmis à Studio.";
  switch (r.status) {
    case "cree": return `Client « ${r.clientName} » créé dans Studio,${at || " prêt à démarrer"}.${r.missing.length ? ` Il manque : ${r.missing.join(", ")}.` : ""}`;
    case "relie": return `Relié au client « ${r.clientName} » de Studio${r.restarted ? `, remis${at}` : ""}.`;
    case "deja": return r.restarted ? `Client « ${r.clientName} » de Studio remis${at}.` : `Déjà relié au client « ${r.clientName} » de Studio.`;
    case "propose": return "Client à créer dans Studio : valide-le sur la fiche du prospect.";
    case "bloque": return `Client pas encore créé dans Studio. ${r.reason}.`;
    case "supprime": return "Ce client a été supprimé dans Studio : il n'est pas recréé tout seul.";
    case "ecarte": return "La création du client dans Studio avait été écartée.";
    case "en_cours": return "La création du client dans Studio est déjà en cours.";
    case "erreur": return `${r.clientName ? `Client « ${r.clientName} » pas remis${at}` : "Client pas créé"} dans Studio. ${r.reason}`;
  }
}
/** Vrai si le prospect a maintenant son client dans Studio. */
export const isLinked = (r: Pick<StudioResult, "status">) => r.status === "cree" || r.status === "relie" || r.status === "deja";
/** Ce qu'une action renvoie au navigateur : une phrase, et si tout va bien. Rien d'autre ne sort (ni identifiant, ni nom pour l'équipe commerciale). */
export interface StudioNotice { ok: boolean; text: string }
export const studioNotice = (r: StudioResult | null, team: boolean): StudioNotice | null => r && { ok: isLinked(r) && !r.missing.length, text: resultText(r, team) };

/* ─────────────────────────── Carte « Client dans Studio » de la fiche ─────────────────────────── */

export interface StudioCardAction { do: "creer" | "relier" | "autre" | "ecarter"; label: string; clientId?: string; main?: boolean }
/** Ce que la fiche affiche, déjà réduit à ce que le lecteur a le droit de voir : l'équipe commerciale n'a ni nom de client, ni lien, ni bouton. */
export interface StudioCard {
  tone: "fait" | "attente" | "alerte";
  title: string;
  note: string | null;
  /** Fiche du client dans Studio (administrateur). Autre application : un vrai chargement de page. */
  href: string | null;
  /** Il manque un nom : la fiche contact est à compléter. */
  completeContact: boolean;
  /** Pas encore signé et rien de fait : la carte se range sous les informations, au lieu d'ouvrir la fiche. */
  early: boolean;
  actions: StudioCardAction[];
}
/** null : rien à montrer (équipe commerciale et prospect pas encore signé, ou affaire perdue sans client). */
export function studioCard(v: { admin: boolean; signed: boolean; lost: boolean; link: StudioLink; plan: StudioPlan | null; stages: StudioStage[]; lastError?: string | null }): StudioCard | null {
  const { admin, signed, link, plan } = v;
  const card = (tone: StudioCard["tone"], title: string, more: Partial<StudioCard> = {}): StudioCard => ({ tone, title, note: null, href: null, completeContact: false, early: false, actions: [], ...more });
  const stage = link.kind === "relie" ? stageLabelOf(link.client, v.stages) : null;
  // Affaire perdue : rien à créer. Son client, s'il existe, reste dans Studio : la carte le dit, l'administrateur décide.
  if (v.lost && link.kind === "relie") return card("attente", LOST_DEAL, admin ? { note: `Le client « ${link.client.name} » existe toujours dans Studio.`, href: `/studio/clients/${link.client.id}` } : { note: "Son client existe toujours dans Studio." });
  if (v.lost && link.kind !== "en_cours") return null;
  if (!admin) {
    switch (link.kind) {
      case "relie": return card("fait", ["Client transmis à Studio", stage].filter(Boolean).join(" · "));
      case "supprime": return card("alerte", "Client supprimé dans Studio");
      case "ecarte": return link.deleted ? card("attente", "Client supprimé dans Studio") : signed ? card("attente", "Création du client écartée") : null;
      case "en_cours": return card("attente", "Client en cours de transmission à Studio");
      default:
        if (!signed) return null;
        return card("attente", "Client pas encore transmis à Studio", { note: plan?.kind === "nom" ? `${NAME_NEEDED}.` : "L'administrateur doit confirmer." });
    }
  }
  if (link.kind === "relie") return card("fait", [link.client.name, stage].filter(Boolean).join(" · "), { href: `/studio/clients/${link.client.id}` });
  if (link.kind === "en_cours") return link.stuck ? card("alerte", "La création est restée bloquée", { actions: [{ do: "creer", label: "Débloquer et réessayer", main: true }] }) : card("attente", "Création du client en cours");

  // Ce qui distingue deux clients : leur e-mail s'ils ont le même nom, leur nom et leur étape s'ils ont le même e-mail.
  const which = (c: StudioClient, why: "nom" | "email") => (why === "nom" && c.email ? c.email : [`« ${c.name} »`, stageLabelOf(c, v.stages)].filter(Boolean).join(" · "));
  const deleted = link.kind === "supprime" || (link.kind === "ecarte" && link.deleted), gone = "Client supprimé dans Studio";
  const verb = deleted ? "Recréer le client" : v.lastError ? "Réessayer" : "Créer le client dans Studio";
  const next: Partial<StudioCard> = !plan || plan.kind === "creer" ? { actions: [{ do: "creer", label: verb, main: true }] }
    : plan.kind === "nom" ? { note: `${NAME_NEEDED}.`, completeContact: true }
    : plan.kind === "relier" ? { note: `Ce contact est déjà client : « ${plan.client.name} ».`, actions: [{ do: "relier", clientId: plan.client.id, label: "Relier à ce client", main: true }, { do: "autre", label: "Créer un autre client" }] }
    : { note: `${blockedText(plan)}.`, actions: [...plan.candidates.slice(0, 4).map((c, i): StudioCardAction => ({ do: "relier", clientId: c.id, label: plan.candidates.length === 1 ? "Relier à ce client" : `Relier à ${which(c, plan.why)}`, main: i === 0 })), { do: "autre", label: "Créer un autre client" }] };
  if (v.lastError && next.actions?.length && !next.note) next.note = `Dernier essai en échec : ${v.lastError}`;
  if (link.kind === "ecarte") return card("attente", deleted ? gone : "Création du client écartée", next);
  if (!signed && link.kind === "aucun") return card("attente", "Pas encore signé", { ...next, early: true });
  const blocked = deleted || plan?.kind === "nom" || plan?.kind === "choix" || !!v.lastError;
  // « Ignorer » : cette vente n'a pas besoin de client, elle quitte aussi la liste « À rattraper » des Réglages.
  return card(blocked ? "alerte" : "attente", deleted ? gone : "Client pas encore créé", { ...next, actions: [...(next.actions ?? []), ...(signed ? [{ do: "ecarter", label: "Ignorer" } satisfies StudioCardAction] : [])] });
}

/* ─────────────────────────── Lectures (contacts, dernier envoi, rattrapage, fiche client de Studio) ─────────────────────────── */

/** Essais notés au journal pour ce lien (le plus récent d'abord), sans les autres lignes de la règle « Signé ». */
export interface StudioRun { prospect_id: string | null; ok: boolean; action: string; detail: string | null; created_at: string }
export async function studioRuns(db: Db, opts: { prospectId?: string; limit?: number } = {}): Promise<StudioRun[]> {
  // Le tri se fait dans la base : un gros lot de signatures écrit des dizaines d'autres lignes de la même règle.
  const where: Filter[] = [["eq", "rule", "signed"], ["search", ["dedupe_key"], RUN_KEY]];
  if (opts.prospectId) where.push(["eq", "prospect_id", opts.prospectId]);
  return db.list<StudioRun>("marketing_automation_runs", { where, order: ["created_at", "desc"], limit: opts.limit ?? 1, columns: "prospect_id,ok,action,detail,created_at" });
}

const byLot = async <T>(ids: string[], load: (lot: string[]) => Promise<T[]>): Promise<T[]> => {
  const out: T[] = [], all = [...new Set(ids)];
  for (let i = 0; i < all.length; i += 100) out.push(...await load(all.slice(i, i + 100)));
  return out;
};
interface LinkedContact { contact_id: string | null; client_id: string }
/** Contact et client de chaque affaire reliée. Le client peut avoir été supprimé : à l'appelant de vérifier. */
async function linkedContacts(db: Db): Promise<LinkedContact[]> {
  const rows = await db.list<Proposal>(TABLE, { where: [["eq", "status", "cree"], ["notnull", "client_id"]] });
  const deals = new Map((await byLot(rows.map((r) => r.prospect_id), (lot) => db.list<Prospect>("marketing_prospects", { where: [["in", "id", lot]] }))).map((p) => [p.id, p.contact_id ?? null]));
  return rows.map((r) => ({ contact_id: deals.get(r.prospect_id) ?? null, client_id: r.client_id as string }));
}
/** Contacts reliés à un client qui existe encore dans Studio (pastille « Client »). `clientIds` : les clients de Studio. */
export async function clientContacts(db: Db, clientIds: () => Promise<string[]>): Promise<Set<string>> {
  const links = await linkedContacts(db);
  if (!links.length) return new Set();
  const alive = new Set(await clientIds());
  return new Set(links.flatMap((l) => (l.contact_id && alive.has(l.client_id) ? [l.contact_id] : [])));
}

const signedAtOf = (p: Prospect, won: Set<string>) => (p.stage_id && won.has(p.stage_id) ? p.stage_changed_at ?? null : null);
const dealNameOf = (p: Prospect, c: Contact | null) => text(p.title) ?? text(c?.name) ?? text(p.name) ?? text(c?.company) ?? text(c?.email) ?? text(p.email) ?? "Sans nom";

/** Les ventes de Marketing reliées à ce client de Studio, la plus récente d'abord (carte « Vient de Marketing »). */
export interface ClientOrigin { prospectId: string; name: string; signed: boolean; signedAt: string | null; closerId: string | null; setterId: string | null; amount: number | null }
export async function clientOrigins(db: Db, clientId: string): Promise<ClientOrigin[]> {
  const rows = await db.list<Proposal>(TABLE, { where: [["eq", "client_id", clientId], ["eq", "status", "cree"]] });
  if (!rows.length) return [];
  const stages = await listStages(db, { includeInactive: true }), won = new Set(stages.filter((s) => s.kind === "gagne").map((s) => s.id));
  const deals = await byLot(rows.map((r) => r.prospect_id), (lot) => db.list<Prospect>("marketing_prospects", { where: [["in", "id", lot]] }));
  const contacts = new Map((await byLot(deals.flatMap((p) => (p.contact_id ? [p.contact_id] : [])), (lot) => db.list<Contact>("marketing_contacts", { where: [["in", "id", lot]] }))).map((c) => [c.id, c]));
  return deals.map((p) => ({ prospectId: p.id, name: dealNameOf(p, contacts.get(p.contact_id ?? "") ?? null), signed: isSigned(p, stages), signedAt: signedAtOf(p, won), closerId: p.closer_id ?? null, setterId: p.setter_id ?? null, amount: p.signed_amount ?? null }))
    .sort((a, b) => (b.signedAt ?? "").localeCompare(a.signedAt ?? ""));
}

/** Une vente signée qui attend l'administrateur : un nom à compléter, un client à choisir ou à valider, une erreur, une création bloquée. */
export interface WaitingSale { prospectId: string; name: string }
/**
 * Ces ventes, sans interroger Studio (accueil et cloche). Les ventes jamais tentées (import GoHighLevel) n'en sont pas :
 * elles restent dans « À rattraper ».
 */
export async function waitingSales(db: Db, now: Date = new Date()): Promise<WaitingSale[]> {
  const rows = (await db.list<Proposal>(TABLE, { where: [["eq", "status", "en_attente"]], order: ["created_at", "desc"] })).filter((r) => !r.decided_at || isStuck(r, now));
  if (!rows.length) return [];
  const [stages, deals] = await Promise.all([listStages(db, { includeInactive: true }), byLot(rows.map((r) => r.prospect_id), (lot) => db.list<Prospect>("marketing_prospects", { where: [["in", "id", lot]] }))]);
  const byId = new Map(deals.map((p) => [p.id, p])), waiting = rows.flatMap((r) => byId.get(r.prospect_id) ?? []).filter((p) => isSigned(p, stages));
  // Un seul nom est affiché : la fiche contact n'est lue que s'il n'y a qu'une vente.
  const contact = waiting.length === 1 && waiting[0].contact_id ? await db.get<Contact>("marketing_contacts", waiting[0].contact_id) : null;
  return waiting.map((p) => ({ prospectId: p.id, name: dealNameOf(p, contact) }));
}

export interface CatchUpItem {
  prospectId: string;
  /** Nom affiché de l'affaire. */
  name: string;
  signedAt: string | null;
  /** Venu de l'import GoHighLevel : une ancienne vente, à cocher seulement si la mission est en cours. */
  imported: boolean;
  /** Ce qui se passerait au clic. « bloque » : à régler sur la fiche du prospect. */
  action: "creer" | "relier" | "recreer" | "bloque";
  text: string;
}
/**
 * « À rattraper » : les prospects signés sans client dans Studio, et ce que chacun donnerait. Rien n'est écrit.
 * Deux affaires de la même personne : la première crée, la suivante est annoncée comme reliée à elle.
 */
export async function studioCatchUp(db: Db, studio: StudioSnapshot, now: Date = new Date()): Promise<CatchUpItem[]> {
  const stages = await listStages(db, { includeInactive: true }), won = new Set(stages.filter((s) => s.kind === "gagne").map((s) => s.id));
  const [byOutcome, byStage, rows, known] = await Promise.all([
    db.list<Prospect>("marketing_prospects", { where: [["eq", "outcome", "signe"]] }),
    won.size ? db.list<Prospect>("marketing_prospects", { where: [["in", "stage_id", [...won]]] }) : Promise.resolve([] as Prospect[]),
    db.list<Proposal>(TABLE), linkedContacts(db),
  ]);
  const links = new Map(rows.map((r) => [r.prospect_id, linkOf(r, studio.clients, now)]));
  const own = new Map(rows.map((r) => [r.prospect_id, r.client_id]));
  const when = (p: Prospect) => signedAtOf(p, won) ?? p.created_at;
  const deals = [...new Map([...byOutcome, ...byStage].map((p) => [p.id, p])).values()]
    .filter((p) => isSigned(p, stages) && !["relie", "ecarte"].includes(links.get(p.id)?.kind ?? ""))
    .sort((a, b) => when(b).localeCompare(when(a)));
  if (!deals.length) return [];
  const [contacts, imports] = await Promise.all([
    byLot(deals.flatMap((p) => (p.contact_id ? [p.contact_id] : [])), (lot) => db.list<Contact>("marketing_contacts", { where: [["in", "id", lot]] })),
    byLot(deals.map((p) => p.id), (lot) => db.list<{ entity_id: string }>("marketing_external_refs", { where: [["eq", "source", "ghl"], ["eq", "entity", "prospect"], ["in", "entity_id", lot]] })).catch(() => []),
  ]);
  const contactOf = new Map(contacts.map((c) => [c.id, c])), imported = new Set(imports.map((r) => r.entity_id)), start = startStage(studio.stages);
  // Les clients que ce rattrapage créerait comptent pour les lignes suivantes.
  const ahead: StudioSnapshot = { ...studio, clients: [...studio.clients] }, soon = new Set<string>(), siblings = [...known];
  return deals.map((p): CatchUpItem => {
    const contact = p.contact_id ? contactOf.get(p.contact_id) ?? null : null, link = links.get(p.id);
    const base = { prospectId: p.id, name: dealNameOf(p, contact), signedAt: signedAtOf(p, won), imported: imported.has(p.id) };
    if (link?.kind === "en_cours") return { ...base, action: "bloque", text: link.stuck ? "La création est restée bloquée" : "Création en cours" };
    const plan = planFor({ prospect: p, contact, studio: ahead, own: own.get(p.id), siblings: p.contact_id ? siblings.filter((s) => s.contact_id === p.contact_id).map((s) => s.client_id) : [] });
    if (plan.kind === "nom" || plan.kind === "choix") return { ...base, action: "bloque", text: blockedText(plan) };
    const target: StudioClient = plan.kind === "relier" ? plan.client : { id: `nouveau:${p.id}`, name: plan.name, slug: plan.slug, status: "onboarding", email: emailOf(p, contact), stage: start?.key ?? null };
    if (plan.kind === "creer") { ahead.clients.push(target); soon.add(target.id); }
    siblings.push({ contact_id: p.contact_id ?? null, client_id: target.id });
    if (plan.kind === "relier") return { ...base, action: "relier", text: `Relié à « ${plan.client.name} »${soon.has(plan.client.id) ? ", créé juste avant" : plan.restart && start ? `, remis en ${start.label}` : ""}` };
    return link?.kind === "supprime" ? { ...base, action: "recreer", text: `« ${plan.name} » supprimé dans Studio : recréé` } : { ...base, action: "creer", text: `Nouveau client « ${plan.name} »` };
  });
}
