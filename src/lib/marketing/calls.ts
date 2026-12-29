/**
 * Résultat d'un appel : une seule vérité, le rendez-vous. Il se note dans Tâches, sur la fiche du prospect, ou arrive de l'outil de
 * réservation ; ici, le rendez-vous, la fiche et la tâche « Résultat à saisir » avancent ensemble.
 * Écrit contre l'interface `Db` : se vérifie hors ligne (scripts/calls-selfcheck.ts).
 */
import { closeTask, logEvent, updateProspect } from "./crm";
import type { Db } from "./db";
import { isNoted, type Appointment, type CallNote, type CallResult, type MarketingTask, type Prospect, type ProspectEvent } from "./types";

const T = { calls: "marketing_appointments", prospects: "marketing_prospects", tasks: "marketing_tasks", events: "marketing_prospect_events" } as const;

type Call = Pick<Appointment, "id" | "prospect_id" | "starts_at" | "ends_at" | "status" | "result">;
type Ask = Pick<MarketingTask, "id" | "prospect_id" | "due_at" | "status" | "done_at" | "created_at">;
const at = (iso: string): number => Date.parse(iso);
/** L'heure de l'appel qu'une tâche vise : cochée pour lui, elle la porte, donc une échéance d'avant sa création. null : elle vise tous ceux du prospect. */
const aimed = (t: Ask): number | null => (t.due_at && at(t.due_at) < at(t.created_at) - 60_000 ? at(t.due_at) : null);

/**
 * Les appels finis dont on attend encore le résultat, du plus ancien au plus récent, avec la tâche ouverte qui le demande.
 * `asks` : les tâches « Résultat à saisir » de ces prospects, ouvertes ou non. Une tâche terminée clôt l'appel qu'elle vise ; si elle n'en
 * vise aucun (automatisation, tâche écrite à la main), tous ceux finis avant elle : cocher suffit, la ligne ne revient pas.
 */
export function waitingCalls<C extends Call>(calls: readonly C[], asks: readonly Ask[], now: number): { call: C; task: string | null }[] {
  const of = new Map<string, Ask[]>();
  for (const t of asks) if (t.prospect_id) of.set(t.prospect_id, [...(of.get(t.prospect_id) ?? []), t]);
  const closed = (c: C) => (of.get(c.prospect_id) ?? []).some((t) => t.status !== "ouverte" && (aimed(t) === null ? !!t.done_at && at(t.done_at) >= at(c.ends_at) : aimed(t) === at(c.starts_at)));
  const left = calls.filter((c) => c.status === "confirme" && !isNoted(c.result) && at(c.ends_at) <= now && !closed(c))
    .sort((a, b) => at(a.starts_at) - at(b.starts_at)).map((call) => ({ call, task: null as string | null }));
  // Une tâche ouverte demande un seul appel : celui qu'elle vise, sinon le plus ancien qui n'a pas la sienne.
  const open = asks.filter((t) => t.status === "ouverte");
  for (const exact of [true, false]) for (const t of open) {
    if (left.some((x) => x.task === t.id)) continue;
    const free = left.filter((x) => x.call.prospect_id === t.prospect_id && !x.task), hit = exact ? free.find((x) => at(x.call.starts_at) === aimed(t)) : free[0];
    if (hit) hit.task = t.id;
  }
  return left;
}

const callsOf = (db: Db, prospectId: string) => db.list<Appointment>(T.calls, { where: [["eq", "prospect_id", prospectId], ["eq", "status", "confirme"]], order: ["starts_at", "asc"], limit: 200 });
const asksOf = (db: Db, prospectId: string) => db.list<MarketingTask>(T.tasks, { where: [["eq", "prospect_id", prospectId], ["eq", "kind", "resultat"]], limit: 200 });
async function callOr(db: Db, id: string): Promise<Appointment> {
  const call = id ? await db.get<Appointment>(T.calls, id) : null;
  if (!call) throw new Error("Rendez-vous introuvable.");
  if (call.status !== "confirme") throw new Error("Ce rendez-vous est annulé.");
  return call;
}
/** La tâche ouverte qui demande cet appel. À lire avant de noter son résultat. */
async function askFor(db: Db, call: Appointment, now: number): Promise<MarketingTask | null> {
  const [calls, asks] = await Promise.all([callsOf(db, call.prospect_id), asksOf(db, call.prospect_id)]);
  const task = waitingCalls(calls.map((c) => (c.id === call.id ? { ...c, result: "a_venir" as const } : c)), asks, now).find((x) => x.call.id === call.id)?.task;
  return asks.find((t) => t.id === task) ?? null;
}
/** Termine la tâche en la liant à cet appel : les autres appels du prospect restent demandés. */
async function closeAsk(db: Db, ask: MarketingTask, call: Appointment): Promise<void> {
  await db.update(T.tasks, ask.id, { due_at: call.starts_at });
  await closeTask(db, ask.id, "faite");
}

/** L'état d'avant, pour « Annuler ». Il revient du navigateur : tout est relu avec les droits du membre. */
export interface CallUndo { call: string; result?: CallResult; card?: CallResult | null; task?: { id: string; due: string | null; made: boolean } }
export interface CardChange { before: Prospect; after: Prospect }

/** Note le résultat d'un appel. Sa tâche se ferme, et la fiche suit si c'est le dernier appel du prospect. */
export async function noteCall(db: Db, id: string, result: CallNote, names: Record<string, string> = {}, now = Date.now()): Promise<{ undo: CallUndo; card: CardChange | null }> {
  if (!isNoted(result)) throw new Error("Résultat d'appel inconnu.");
  const call = await callOr(db, id), before = call.result ?? "a_venir", ask = await askFor(db, call, now), undo: CallUndo = { call: call.id, result: before };
  if (before !== result) await db.update(T.calls, call.id, { result });
  const [prospect, calls] = await Promise.all([db.get<Prospect>(T.prospects, call.prospect_id), callsOf(db, call.prospect_id)]);
  const last = calls.filter((c) => at(c.starts_at) <= Math.max(now, at(call.starts_at))).at(-1), mark = { appointment_id: call.id };
  let card: CardChange | null = null;
  if (prospect && last?.id === call.id && prospect.call_result !== result) { undo.card = prospect.call_result ?? null; card = await updateProspect(db, prospect.id, { call_result: result }, names, mark); }
  else if (before !== result) await logEvent(db, call.prospect_id, "appel", { resultat: result, issue: prospect?.outcome ?? null, montant_signe_ht: prospect?.signed_amount ?? null, ...mark });
  if (ask) { await closeAsk(db, ask, call); undo.task = { id: ask.id, due: ask.due_at, made: false }; }
  return { undo, card };
}

/** « Fait », sans résultat : cet appel n'est plus demandé. Il reste « à noter » dans les chiffres. */
export async function settleCall(db: Db, id: string, now = Date.now()): Promise<CallUndo> {
  const call = await callOr(db, id), ask = await askFor(db, call, now);
  if (ask) { await closeAsk(db, ask, call); return { call: call.id, task: { id: ask.id, due: ask.due_at, made: false } }; }
  const made = await db.insert<MarketingTask>(T.tasks, {
    prospect_id: call.prospect_id, contact_id: call.contact_id ?? null, kind: "resultat", title: "Saisir le résultat de l'appel", note: null, assignee_id: db.actor, due_at: call.starts_at,
    status: "faite", done_at: new Date(now).toISOString(), done_by: db.actor, origin: "manuel", created_by: db.actor,
  });
  await logEvent(db, call.prospect_id, "tache_faite", { tache: made.title, type: made.kind });
  return { call: call.id, task: { id: made.id, due: null, made: true } };
}

/** Annule un geste de Tâches : l'appel, la fiche et la tâche reviennent comme avant. */
export async function undoCall(db: Db, u: CallUndo, names: Record<string, string> = {}): Promise<CardChange | null> {
  const call = await callOr(db, u.call), known = (r: unknown) => r === "a_venir" || isNoted(r as string);
  const task = u.task?.id ? await db.get<MarketingTask>(T.tasks, u.task.id) : null;
  if (u.task && task && task.kind === "resultat" && task.prospect_id === call.prospect_id && task.status === "faite") {
    if (u.task.made) await db.remove(T.tasks, task.id);
    else { await db.update(T.tasks, task.id, { due_at: u.task.due && !Number.isNaN(at(u.task.due)) ? u.task.due : null }); await closeTask(db, task.id, "ouverte"); }
  }
  if (known(u.result) && u.result !== (call.result ?? "a_venir")) await db.update(T.calls, call.id, { result: u.result });
  return u.card === null || known(u.card) ? updateProspect(db, call.prospect_id, { call_result: u.card ?? null }, names, { appointment_id: call.id }) : null;
}

/**
 * La fiche vient de recevoir un résultat, saisi par quelqu'un : son dernier appel le prend, et plus rien n'est demandé pour ceux d'avant.
 * « Reporté » ou « Annulé » alors que le dernier est déjà noté : c'est du prochain qu'on parle. Résultat retiré : l'appel le perd aussi.
 */
export async function followCard(db: Db, { before, after }: { before: Pick<Prospect, "call_result">; after: Pick<Prospect, "id" | "call_result"> }, now = Date.now()): Promise<void> {
  const result = after.call_result;
  if (before.call_result === result) return;
  // Un appel commencé un peu en avance compte déjà.
  const calls = await callsOf(db, after.id), soon = now + 15 * 60_000, last = calls.filter((c) => at(c.starts_at) <= soon).at(-1), next = calls.find((c) => at(c.starts_at) > soon && !isNoted(c.result));
  if (!isNoted(result)) { if (last && isNoted(before.call_result) && last.result === before.call_result) await db.update(T.calls, last.id, { result: "a_venir" }); return; }
  const call = last && !isNoted(last.result) ? last : (result === "reporte" || result === "annule") && next ? next : last;
  if (!call) return;
  const ask = await askFor(db, call, now);
  if (call.result !== result) await db.update(T.calls, call.id, { result });
  if (ask) await closeAsk(db, ask, call);
  const [left, asks] = await Promise.all([callsOf(db, after.id), asksOf(db, after.id)]);
  for (const w of waitingCalls(left, asks, now)) await settleCall(db, w.call.id, now);
}

/** Le résultat est arrivé d'ailleurs (outil de réservation, agenda) : la tâche qui le demandait se ferme. */
export async function closeAsked(db: Db, call: Appointment, now = Date.now()): Promise<void> {
  const ask = await askFor(db, call, now);
  if (ask) await closeAsk(db, ask, call);
}

/**
 * Rattrapage, à chaque passage du planificateur : un résultat noté par quelqu'un sur la fiche après l'appel, que le rendez-vous n'a pas reçu
 * (saisi avant ce lien, ou par une autre voie). Rend le nombre de rendez-vous complétés.
 */
export async function alignCalls(db: Db, now = Date.now(), days = 90): Promise<number> {
  const since = new Date(now - days * 86_400_000).toISOString(), until = new Date(now).toISOString();
  const missing = await db.list<Appointment>(T.calls, { where: [["eq", "status", "confirme"], ["eq", "result", "a_venir"], ["gte", "starts_at", since], ["lte", "starts_at", until]], limit: 500 });
  const ids = [...new Set(missing.map((c) => c.prospect_id))];
  if (!ids.length) return 0;
  const events: ProspectEvent[] = [];
  for (let i = 0; i < ids.length; i += 100) events.push(...await db.list<ProspectEvent>(T.events, { where: [["in", "prospect_id", ids.slice(i, i + 100)], ["eq", "kind", "appel"], ["gte", "created_at", since]], order: ["created_at", "asc"], limit: 2000 }));
  let done = 0;
  for (const id of ids) {
    let was: unknown; const said: { at: number; result: CallNote }[] = [];
    for (const e of events.filter((x) => x.prospect_id === id).sort((a, b) => at(a.created_at) - at(b.created_at))) {
      const r = e.data?.resultat;
      // Seulement un résultat qui change, écrit par quelqu'un : une note ou une issue ajoutée plus tard répète l'ancien résultat.
      if (r !== was && typeof r === "string" && isNoted(r) && e.created_by && !e.data?.appointment_id) said.push({ at: at(e.created_at), result: r });
      was = r;
    }
    if (!said.length) continue;
    const calls = await callsOf(db, id);
    for (const s of said) {
      const call = calls.filter((c) => at(c.starts_at) <= s.at).at(-1);
      if (!call || !missing.some((m) => m.id === call.id)) continue;
      if (!isNoted(call.result)) { await closeAsked(db, call, now); done++; }
      call.result = s.result;
      await db.update(T.calls, call.id, { result: s.result });
    }
  }
  return done;
}
