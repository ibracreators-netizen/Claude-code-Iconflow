/**
 * Vérification hors ligne des résultats d'appel : la page Tâches, la fiche du prospect, l'outil de réservation, l'agenda et le planificateur
 * avancent ensemble, et une ligne cochée ne revient pas. Aucune base, aucun réseau, des personnes inventées.
 * Lancer : NODE_OPTIONS=--conditions=react-server pnpm dlx tsx scripts/calls-selfcheck.ts
 */
import { afterProspectChange, mergeAutomations, runTimedRules, undoNoShow, type AutomationContext } from "../src/lib/marketing/automations";
import { alignCalls, followCard, noteCall, settleCall, undoCall, waitingCalls } from "../src/lib/marketing/calls";
import { closeTask, createTask, ensureStages, listStages, updateProspect, upsertLead } from "../src/lib/marketing/crm";
import type { Crm } from "../src/lib/marketing/crm-server";
import { MemoryDb, type MemoryTables } from "../src/lib/marketing/db";
import { buildKpi } from "../src/lib/marketing/kpi";
import { applyBooking } from "../src/lib/marketing/sources/ingest";
import type { SourceBooking } from "../src/lib/marketing/sources/types";
import { taskList, todoItems, todoSummary } from "../src/lib/marketing/todo-server";
import type { Appointment, CallResult, MarketingTask, Member, Prospect } from "../src/lib/marketing/types";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) { pass++; console.log(`  ok  ${name}`); } else { fail++; console.log(`ÉCHEC ${name}`, extra); } };
const eq = (name: string, got: unknown, want: unknown) => ok(name, JSON.stringify(got) === JSON.stringify(want), `\n     obtenu  ${JSON.stringify(got)}\n     attendu ${JSON.stringify(want)}`);
const ME = "moi", H = 3_600_000, D = 24 * H, now = Date.now(), iso = (t: number) => new Date(t).toISOString();
const team: Member[] = [{ id: ME, name: "Agence", email: null, marketing_role: null, admin: true, sales: false }, { id: "c-1", name: "Closer", email: null, marketing_role: "closer", admin: false, sales: true }];

(async () => {
  const world = async () => {
    const tables: MemoryTables = {}, db = new MemoryDb(tables, ME), sys = new MemoryDb(tables, null); await ensureStages(db);
    const ctx: AutomationContext = { settings: mergeAutomations(null), members: team, effects: { now: () => new Date(now), notifyMember: async () => ({ status: "simulee" }) } };
    const crm = (who = ME) => ({ db: new MemoryDb(tables, who), demo: false }) as unknown as Crm;
    let n = 0;
    const person = async (name: string) => (await upsertLead(db, { name, email: `p${++n}@exemple.test`, source: "site" }, { kind: "cree", label: "essai" })).prospect;
    const call = (p: Prospect, start: number, over: Partial<Appointment> = {}) => sys.insert<Appointment>("marketing_appointments", { prospect_id: p.id, starts_at: iso(start), ends_at: iso(start + H / 2), title: `Appel ${p.name}`, source: "google", ...over });
    /** La tâche que l'automatisation crée deux heures après un appel sans résultat. */
    const asked = (p: Prospect, start: number, over: Partial<MarketingTask> = {}) => sys.insert<MarketingTask>("marketing_tasks", { prospect_id: p.id, kind: "resultat", title: "Saisir le résultat de l'appel", assignee_id: ME, due_at: iso(start + 2.5 * H), created_at: iso(start + 2.5 * H), origin: "automatisation", ...over });
    const list = async (who = ME, role: "closer" | "setter" | null = null) => todoItems(crm(who), { who, role, tz: "Europe/Paris" });
    const lines = async (who = ME, role: "closer" | "setter" | null = null) => (await list(who, role)).map((i) => `${i.prospectName}${i.callId ? "" : " (sans appel)"}`);
    const appt = (id: string) => db.get<Appointment>("marketing_appointments", id) as Promise<Appointment>, prospect = (id: string) => db.get<Prospect>("marketing_prospects", id) as Promise<Prospect>;
    const open = () => (tables.marketing_tasks ?? []).filter((t) => t.status === "ouverte").length;
    /** Une saisie sur la fiche, comme le fait l'application. */
    const card = async (p: Prospect, call_result: CallResult | null) => { const change = await updateProspect(db, p.id, { call_result }); await followCard(db, change, now); return change; };
    const kpi = async () => buildKpi({ prospects: (tables.marketing_prospects ?? []) as never, appointments: (tables.marketing_appointments ?? []) as never, tasks: [], entries: [], members: [], stages: await listStages(db), from: iso(now - 60 * D), to: iso(now + D), now: iso(now) } as never).closing;
    return { tables, db, sys, ctx, crm, person, call, asked, list, lines, appt, prospect, open, card, kpi };
  };

  console.log("Le cas du 26 décembre : sept appels cochés « fait »");
  {
    const w = await world(), names = ["Ana", "Bruno", "Chloé", "David", "Emma", "Farid"], people = await Promise.all(names.map((x) => w.person(x)));
    const starts = [29, 28, 25, 24, 24, 22].map((d) => now - d * D);
    for (const [k, p] of people.entries()) { await w.call(p, starts[k]); await w.asked(p, starts[k]); }
    await w.call(people[2], now - 18 * D, { title: "Second appel" }); // un deuxième appel, couvert par la même tâche
    eq("avant : une ligne par appel, chacune avec sa case et son appel", (await w.lines()).sort(), ["Ana", "Bruno", "Chloé", "Chloé", "David", "Emma", "Farid"]);
    for (const t of [...w.tables.marketing_tasks] as unknown as MarketingTask[]) await closeTask(w.db, t.id, "faite");
    eq("cochées : plus aucune ligne", await w.lines(), []);
    await runTimedRules(w.sys, w.ctx); await runTimedRules(w.sys, w.ctx);
    eq("le planificateur repasse : elles ne reviennent pas", [await w.lines(), w.open()], [[], 0]);
    const s = await todoSummary(w.crm(), { who: ME, role: null, tz: "Europe/Paris" });
    eq("la cloche et le menu comptent zéro", [s.open, s.late, s.today, s.results.length], [0, 0, 0, 0]);
    eq("les chiffres restent honnêtes : sept appels sans résultat", (await w.kpi()).pending, 7);
  }

  console.log("Noté sur la fiche");
  {
    const w = await world(), p = await w.person("Didi"), a = await w.call(p, now - 5 * D); await w.asked(p, now - 5 * D);
    eq("une seule ligne, pas de doublon", await w.lines(), ["Didi"]);
    await w.card(p, "present");
    eq("le rendez-vous le sait, la ligne et la tâche partent", [(await w.appt(a.id)).result, await w.lines(), w.open()], ["present", [], 0]);
    eq("les KPI le comptent", [(await w.kpi()).held, (await w.kpi()).pending], [1, 0]);
    await w.card(p, "absent"); eq("corrigé sur la fiche : corrigé partout", [(await w.appt(a.id)).result, (await w.kpi()).noShow], ["absent", 1]);
    await w.card(p, null); eq("retiré de la fiche : retiré du rendez-vous", (await w.appt(a.id)).result, "a_venir");
    ok("retiré : la ligne cochée ne revient pas pour autant", !(await w.lines()).length);
  }
  {
    const w = await world(), p = await w.person("Olia"), a = await w.call(p, now - 9 * D), b = await w.call(p, now - 2 * D); await w.asked(p, now - 9 * D);
    await w.card(p, "present");
    eq("deux appels, fiche remplie : le dernier la reçoit, plus rien n'est demandé", [(await w.appt(a.id)).result, (await w.appt(b.id)).result, await w.lines(), w.open()], ["a_venir", "present", [], 0]);
  }
  {
    const w = await world(), p = await w.person("Rita"), a = await w.call(p, now - 3 * D, { result: "present" }), b = await w.call(p, now + 2 * D);
    await updateProspect(w.db, p.id, { call_result: "present" }); await w.card(await w.prospect(p.id), "reporte");
    eq("reporté avant l'heure : c'est le prochain appel", [(await w.appt(a.id)).result, (await w.appt(b.id)).result], ["present", "reporte"]);
    const q = await w.person("Sam"), c = await w.call(q, now + 3 * D); await w.card(q, "present");
    eq("« présent » alors que l'appel est à venir : il n'est pas touché", (await w.appt(c.id)).result, "a_venir");
    const r = await w.person("Tim"), d = await w.call(r, now + 5 * 60_000); await w.card(r, "present");
    eq("appel commencé un peu en avance : il le prend", (await w.appt(d.id)).result, "present");
    const x = await w.person("Uma"); await w.card(x, "present"); ok("fiche sans rendez-vous : rien ne casse", (await w.prospect(x.id)).call_result === "present");
  }

  console.log("Noté depuis la page Tâches");
  {
    const w = await world(), p = await w.person("Vera"), a = await w.call(p, now - 9 * D, { title: "Premier" }), b = await w.call(p, now - 2 * D, { title: "Second" }); await w.asked(p, now - 9 * D);
    const [first] = await w.list(); eq("la tâche parle du plus ancien appel", [first.callId, first.note, first.taskId !== null], [a.id, "Premier", true]);
    const r = await noteCall(w.db, a.id, "present", {}, now);
    eq("le premier est noté : seul le second reste demandé", [(await w.appt(a.id)).result, (await w.list()).map((i) => i.callId), r.card], ["present", [b.id], null]);
    eq("la fiche suit le dernier appel seulement", (await w.prospect(p.id)).call_result, null);
    const r2 = await noteCall(w.db, b.id, "absent", {}, now); if (r2.card) await afterProspectChange(w.sys, r2.card.before, r2.card.after, w.ctx);
    eq("le second est noté : la fiche suit, la relance se crée", [await w.lines(), (await w.prospect(p.id)).call_result, w.tables.marketing_tasks.filter((t) => t.kind === "relance" && t.status === "ouverte").length], [[], "absent", 1]);
    const back = await undoCall(w.db, r2.undo); if (back?.before.call_result === "absent") await undoNoShow(w.sys, p.id, new Date(now + 1000));
    eq("annulé : l'appel, la fiche et la relance reviennent en arrière", [(await w.appt(b.id)).result, (await w.prospect(p.id)).call_result, (await w.list()).map((i) => i.callId), w.open()], ["a_venir", null, [b.id], 0]);
    const again = await noteCall(w.db, b.id, "absent", {}, now); if (again.card) await afterProspectChange(w.sys, again.card.before, again.card.after, w.ctx);
    eq("noté de nouveau : la relance se recrée", w.tables.marketing_tasks.filter((t) => t.kind === "relance" && t.status === "ouverte").length, 1);
    await undoCall(w.db, r.undo);
    eq("annuler le premier rouvre sa tâche, avec son échéance d'origine", (await w.list()).filter((i) => i.callId === a.id).map((i) => [i.taskId === first.taskId, Date.parse(i.due!) === now - 9 * D + 2.5 * H]), [[true, true]]);
  }
  {
    const w = await world(), p = await w.person("Wim"), a = await w.call(p, now - 9 * D), b = await w.call(p, now - 2 * D);
    const u = await settleCall(w.db, a.id, now);
    eq("coché sans résultat : cette ligne part, l'autre reste", [(await w.list()).map((i) => i.callId), (await w.appt(a.id)).result], [[b.id], "a_venir"]);
    const done = (await taskList(w.crm(), { closed: true, tz: "Europe/Paris" })).items; eq("elle est dans « Terminées »", done.map((i) => [i.prospectName, i.status]), [["Wim", "faite"]]);
    await runTimedRules(w.sys, w.ctx);
    eq("le planificateur ne redemande que l'autre", (await w.list()).map((i) => i.callId), [b.id]);
    await undoCall(w.db, u); eq("annulé : la ligne revient, sans trace", [(await w.list()).map((i) => i.callId).sort(), (await taskList(w.crm(), { closed: true, tz: "Europe/Paris" })).items.length], [[a.id, b.id].sort(), 0]);
    await closeTask(w.db, (w.tables.marketing_tasks.find((t) => t.status === "ouverte") as unknown as MarketingTask).id, "faite");
    eq("la tâche cochée depuis la fiche : tout part", await w.lines(), []);
  }
  {
    const w = await world(), p = await w.person("Xena"), start = now - 3 * H; await w.call(p, start);
    const u = await settleCall(w.db, (await w.list())[0].callId!, now); await runTimedRules(w.sys, w.ctx);
    eq("coché avant le rappel automatique : aucun rappel ensuite", [await w.lines(), w.open(), !!u.task?.made], [[], 0, true]);
    let no = 0; for (const f of [() => noteCall(w.db, "inconnu", "present"), () => noteCall(w.db, u.call, "peut-etre" as never), () => settleCall(w.db, "")]) await f().catch(() => no++);
    const c = await w.call(p, now - D, { status: "annule" }); await noteCall(w.db, c.id, "present").catch(() => no++);
    eq("inconnu, résultat inventé, rendez-vous annulé : refusés", no, 4);
  }

  console.log("Qui voit quoi");
  {
    const w = await world(), p = await w.person("Yann"), a = await w.call(p, now - 4 * D, { closer_id: "c-1" }); await w.asked(p, now - 4 * D, { assignee_id: "c-1" });
    eq("le closer a sa tâche, l'agence la ligne de l'équipe, le setter rien", [await w.lines("c-1", "closer"), await w.lines(), await w.lines("s-1", "setter")], [["Yann"], ["Yann"], []]);
    eq("« Toutes les tâches » : la tâche se note aussi là", (await taskList(w.crm(), { closed: false, tz: "Europe/Paris" })).items.map((i) => i.callId), [a.id]);
    await noteCall(w.db, a.id, "present", {}, now);
    eq("notée par l'agence : elle part aussi chez le closer", [await w.lines("c-1", "closer"), await w.lines(), w.open()], [[], [], 0]);
    const manual = await createTask(w.db, { prospect_id: p.id, kind: "resultat", assignee_id: ME, due_at: iso(now + D) });
    eq("une tâche écrite à la main, sans appel à noter, reste une tâche simple", await w.lines(), ["Yann (sans appel)"]);
    await closeTask(w.db, manual.id, "faite"); eq("et part quand on la coche", await w.lines(), []);
    const q = await w.person("Zoé"); await w.call(q, now + 10 * 60_000); await w.call(q, now + 20 * 60_000, { result: "annule" });
    eq("rendez-vous du jour : à tenir, sauf s'il est déjà noté annulé", (await w.list()).filter((i) => i.kind === "rdv").length, 1);
  }

  console.log("Outil de réservation et agenda");
  {
    const w = await world(), src = { source: "iclosed", label: "iClosed", members: team }, start = now - 2 * D;
    const b = (over: Partial<SourceBooking> = {}): SourceBooking => ({ external_id: "e1", contact: { email: "x@exemple.test", name: "Lina" }, starts_at: iso(start), ends_at: iso(start + H / 2), cancelled: false, result: "a_venir", ...over });
    await applyBooking(w.sys, src, b()); const a = w.tables.marketing_appointments[0] as unknown as Appointment; await w.asked({ id: a.prospect_id } as Prospect, start);
    await noteCall(w.db, a.id, "present", {}, now); await applyBooking(w.sys, src, b());
    eq("la synchro suivante n'efface pas ce qui est noté ici", [(await w.appt(a.id)).result, await w.lines()], ["present", []]);
    await applyBooking(w.sys, src, b({ starts_at: iso(now + 3 * D), ends_at: iso(now + 3 * D + H) })); eq("déplacé à plus tard : de nouveau à tenir", (await w.appt(a.id)).result, "a_venir");
    await applyBooking(w.sys, src, b({ external_id: "e2", contact: { email: "y@exemple.test", name: "Milo" } })); const c = w.tables.marketing_appointments[0] as unknown as Appointment; await w.asked({ id: c.prospect_id } as Prospect, start);
    await applyBooking(w.sys, src, b({ external_id: "e2", contact: { email: "y@exemple.test", name: "Milo" }, result: "absent" }));
    eq("résultat saisi dans l'outil : la tâche se ferme aussi", [(await w.appt(c.id)).result, w.tables.marketing_tasks.filter((t) => t.kind === "resultat" && t.status === "ouverte").length], ["absent", 0]);
  }

  console.log("Rattrapage de ce qui était déjà noté sur les fiches");
  {
    const w = await world(), say = (p: Prospect, when: number, resultat: string, over: Record<string, unknown> = {}) => w.sys.insert("marketing_prospect_events", { prospect_id: p.id, kind: "appel", data: { resultat, ...(over.data as object ?? {}) }, created_by: ME, created_at: iso(when), ...("created_by" in over ? { created_by: over.created_by } : {}) });
    const p = await w.person("Nora"), a = await w.call(p, now - 30 * D); await say(p, now - 30 * D + H, "present");
    const q = await w.person("Omar"), b = await w.call(q, now - 10 * D); await say(q, now - 11 * D, "present");
    const r = await w.person("Pia"), c = await w.call(r, now - 10 * D), d = await w.call(r, now - 2 * D); await say(r, now - 9 * D, "present"); await say(r, now - D, "present");
    const s = await w.person("Quinn"), e = await w.call(s, now - 10 * D); await say(s, now - 9 * D, "present", { created_by: null });
    const t = await w.person("Rémi"), f = await w.call(t, now - 10 * D); await say(t, now - 9 * D, "absent"); await say(t, now - 8 * D, "present");
    eq("trois rendez-vous complétés", await alignCalls(w.sys, now), 3);
    const res = async (x: Appointment) => (await w.appt(x.id)).result;
    eq("noté après l'appel : repris", await res(a), "present"); eq("noté avant l'appel : ignoré", await res(b), "a_venir");
    eq("une issue ajoutée plus tard ne note pas le second appel", [await res(c), await res(d)], ["present", "a_venir"]);
    eq("écrit par le système : ignoré", await res(e), "a_venir"); eq("corrigé ensuite : la dernière saisie compte", await res(f), "present");
    eq("rejouable : rien de plus au passage suivant", await alignCalls(w.sys, now), 0);
    await runTimedRules(w.sys, w.ctx); eq("il reste exactement les trois appels jamais notés", (await w.lines()).sort(), ["Omar", "Pia", "Quinn"]);
  }
  eq("aucun appel : aucune ligne", waitingCalls([], [], now), []);
  console.log(`\n${pass} vérifications réussies, ${fail} échec${fail > 1 ? "s" : ""}.`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
