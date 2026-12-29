/**
 * Vérification hors ligne : un prospect closé devient un client de Studio (src/lib/marketing/studio-client.ts).
 * Aucune base, aucun réseau. Marketing en mémoire (MemoryDb), Studio remplacé par un faux port, puis par le magasin
 * de démonstration (DemoStore) pour vérifier le vrai branchement.
 * Lancer : pnpm dlx tsx scripts/studio-client-selfcheck.ts
 */
import { MemoryDb, scopeDb, type MemoryTables } from "../src/lib/marketing/db";
import { createStage, deleteProspect, ensureStages, isLost, isSigned, listStages, updateContact, updateProspect, upsertLead, type LeadInput, type ProspectPatch } from "../src/lib/marketing/crm";
import { afterContactChange, afterProspectChange, afterProspectCreated, mergeAutomations, type AutomationContext, type AutomationSettings } from "../src/lib/marketing/automations";
import {
  clientContacts, clientOrigins, dismissStudioClient, ensureStudioClient, linkOf, NAME_NEEDED, ONBOARDING_TASKS, planOf, proposalOf, propose, resultText, STUCK_AFTER_MS, studioCard, studioCatchUp, studioNotice, studioRuns, viaMarketing, waitingSales,
  type Proposal, type StudioClient, type StudioPort, type StudioSnapshot,
} from "../src/lib/marketing/studio-client";
import { studioClientNow, studioPort, studioSnapshot } from "../src/lib/marketing/studio-port";
import { importContacts, importOpportunities } from "../src/lib/marketing/import-ghl";
import { DemoStore, demoSession, resetDemoDb } from "../src/lib/data/demo-store";
import type { Contact, Member, Prospect } from "../src/lib/marketing/types";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) { pass++; console.log(`  ok  ${name}`); } else { fail++; console.log(`ÉCHEC ${name}`, extra); } };
type Row = Record<string, unknown>;
const ADMIN = "adm-1", CLOCK = Date.parse("2026-11-10T10:00:00Z");
const members: Member[] = [
  { id: "s-1", name: "Sam Setter", email: null, marketing_role: "setter", admin: false, sales: true },
  { id: "c-1", name: "Cléo Closer", email: null, marketing_role: "closer", admin: false, sales: true },
];

/** Faux Studio : mêmes unicités que la base (repère unique → 23505), et des pannes à la demande. */
function fakeStudio(clients: Array<Partial<StudioClient> & { name: string }> = []) {
  const stages = [{ key: "onboarding", label: "Onboarding" }, { key: "production", label: "Production" }, { key: "completed", label: "Terminé" }];
  const db = {
    stages, contactEmails: [] as StudioSnapshot["contactEmails"],
    clients: clients.map((c, i): StudioClient => ({ id: `st-${i + 1}`, slug: c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), status: "active", email: null, stage: "production", ...c })),
    contacts: [] as Row[], tasks: [] as Row[], briefs: [] as Row[], log: [] as Row[], started: [] as Row[],
    /** Écritures qui échouent (nom de la méthode → message), et ce qui se passe juste avant de créer un client. */
    broken: {} as Record<string, string>, beforeCreate: null as null | (() => Promise<void> | void), taskQuota: Infinity,
  };
  // Une vraie base répond après un aller-retour : deux passages s'entremêlent.
  const wire = () => new Promise<void>((r) => setTimeout(r, 1));
  const guard = async (name: string) => { await wire(); if (db.broken[name]) throw new Error(db.broken[name]); };
  const port: StudioPort = {
    async snapshot() { await guard("snapshot"); return JSON.parse(JSON.stringify({ clients: db.clients, contactEmails: db.contactEmails, stages: db.stages })) as StudioSnapshot; },
    async createClient(c) {
      await guard("createClient"); await db.beforeCreate?.();
      if (db.clients.some((x) => x.slug === c.slug)) throw Object.assign(new Error("duplicate key value violates unique constraint \"clients_slug_key\""), { code: "23505" });
      const client: StudioClient = { id: `st-${db.clients.length + 1}`, name: c.name, slug: c.slug, email: c.email, status: "onboarding", stage: null }; db.clients.push(client); return { id: client.id, name: client.name };
    },
    async startAt(id, stage) { await guard("startAt"); const c = db.clients.find((x) => x.id === id)!; c.stage = stage; c.status = "onboarding"; db.started.push({ id, stage }); },
    async addContact(id, p) { await guard("addContact"); db.contacts.push({ client_id: id, ...p }); if (p.email) db.contactEmails.push({ client_id: id, email: p.email }); },
    async addTask(id, t) { await guard("addTask"); if (db.tasks.length >= db.taskQuota) throw new Error("quota"); db.tasks.push({ client_id: id, ...t }); },
    async addBrief(id, b) { await guard("addBrief"); db.briefs.push({ client_id: id, ...b }); },
    async journal(id, text) { await guard("journal"); db.log.push({ client_id: id, text }); },
  };
  return { ...db, db, port };
}
type Fake = ReturnType<typeof fakeStudio>;

(async () => {
  const world = async (fake: Fake = fakeStudio(), over: Partial<AutomationSettings["signed"]> = {}) => {
    const tables: MemoryTables = {}, db = new MemoryDb(tables, null); await ensureStages(db);
    let clock = CLOCK; const now = () => new Date(clock);
    const settings = mergeAutomations({ signed: over });
    const ctx: AutomationContext = { settings, members, effects: { now, notifyMember: async () => ({ status: "simulee" }), studioClient: (p, how) => ensureStudioClient(db, fake.port, p.id, { by: "auto", resigned: how?.resigned, now }) } };
    const lead = async (input: LeadInput) => (await upsertLead(db, { source: "manuel", ...input }, { kind: "cree", label: "Saisie à la main" })).prospect;
    const change = async (id: string, patch: ProspectPatch) => { const c = await updateProspect(db, id, patch, {}); return afterProspectChange(db, c.before, c.after, ctx); };
    const stage = async (key: string) => (await listStages(db)).find((s) => s.key === key)!.id;
    const prospect = async (id: string) => (await db.get<Prospect>("marketing_prospects", id))!;
    const stageKey = async (id: string) => (await listStages(db, { includeInactive: true })).find((s) => s.id === tables.marketing_prospects.find((p) => p.id === id)!.stage_id)?.key ?? null;
    const auto = (id: string) => ensureStudioClient(db, fake.port, id, { by: "auto", now });
    const admin = (id: string, choice?: Parameters<typeof ensureStudioClient>[3]["choice"]) => ensureStudioClient(db, fake.port, id, { by: "admin", author: ADMIN, choice, now });
    const dismiss = (id: string) => dismissStudioClient(db, id, { author: ADMIN, now: now(), exists: async (c) => fake.db.clients.some((x) => x.id === c) });
    const link = async (id: string) => linkOf(await proposalOf(db, id), fake.db.clients, now());
    const events = (id: string, kind?: string) => (tables.marketing_prospect_events ?? []).filter((e) => e.prospect_id === id && (!kind || e.kind === kind));
    /** Contenu de la carte, telle que la fiche la reçoit. */
    const card = async (id: string, isAdmin = true) => {
      const p = await prospect(id), row = await proposalOf(db, id), contact = p.contact_id ? await db.get<Contact>("marketing_contacts", p.contact_id) : null, snap = await fake.port.snapshot(), stages = await listStages(db, { includeInactive: true });
      const [last] = await studioRuns(db, { prospectId: id });
      return studioCard({ admin: isAdmin, signed: isSigned(p, stages), lost: isLost(p, stages), link: linkOf(row, snap.clients, now()), plan: await planOf(db, p, contact, snap), stages: snap.stages, lastError: last && !last.ok && row?.status === "en_attente" ? last.detail : null });
    };
    return { db, tables, ctx, fake: fake.db, port: fake.port, now, wait: (ms: number) => { clock += ms; }, lead, change, stage, prospect, stageKey, auto, admin, dismiss, link, events, card };
  };

  console.log("Création du client");
  { const w = await world(), p = await w.lead({ name: "Jean Dupont", company: "Maison Dupont", email: "Jean@Dupont.fr", phone: "06 12 34 56 78", closer_id: "c-1" });
    const r = await w.change(p.id, { outcome: "signe", signed_amount: 4000 });
    const [c] = w.fake.clients;
    ok("le client porte l'entreprise du contact et son e-mail", r?.status === "cree" && w.fake.clients.length === 1 && c.name === "Maison Dupont" && c.email === "jean@dupont.fr", r);
    ok("il est posé explicitement à l'étape « Onboarding »", c.stage === "onboarding" && c.status === "onboarding" && r?.stage === "Onboarding");
    ok("un contact principal : nom, e-mail, téléphone", w.fake.contacts.length === 1 && w.fake.contacts[0].name === "Jean Dupont" && w.fake.contacts[0].email === "jean@dupont.fr" && String(w.fake.contacts[0].phone).includes("12 34 56 78"));
    ok("les 4 tâches d'onboarding, avec leurs échéances", w.fake.tasks.map((t) => t.title).join() === ONBOARDING_TASKS.join() && w.fake.tasks[0].due === "2026-11-12" && w.fake.tasks[3].due === "2026-11-18");
    ok("un premier brief vide, au mois en cours", w.fake.briefs.length === 1 && w.fake.briefs[0].month === "2026-11" && w.fake.briefs[0].title === "Premier brief · Maison Dupont");
    const row = await proposalOf(w.db, p.id);
    ok("le prospect est relié à ce client", row?.status === "cree" && row.client_id === c.id && (await w.link(p.id)).kind === "relie");
    ok("tracé dans la chronologie, et au journal", w.events(p.id, "automatisation").some((e) => String((e.data as Row).detail).includes("Client « Maison Dupont » créé dans Studio")) && (await studioRuns(w.db))[0].ok);
    ok("phrase pour l'administrateur, et phrase sans nom pour l'équipe", resultText(r!) === "Client « Maison Dupont » créé dans Studio, en Onboarding." && resultText(r!, true) === "Client transmis à Studio.");
  }
  { const w = await world();
    const a = await w.lead({ name: "Ana Seule", email: "ana@x.fr" }); await w.change(a.id, { outcome: "signe" });
    ok("sans entreprise : le nom du contact", w.fake.clients[0].name === "Ana Seule");
    const b = await w.lead({ email: "b@x.fr" }); await w.db.update("marketing_prospects", b.id, { name: "Bob du Prospect" }); await w.change(b.id, { outcome: "signe" });
    ok("ni entreprise ni nom de contact : le nom du prospect", w.fake.clients[1].name === "Bob du Prospect");
    const zh = await w.lead({ name: "東京", email: "zh@x.fr" }); const r = await w.change(zh.id, { outcome: "signe" });
    ok("nom sans lettre latine : client créé, nom gardé, repère de secours", r?.status === "cree" && w.fake.clients[2].name === "東京" && /^client-[a-z0-9-]+$/.test(w.fake.clients[2].slug), w.fake.clients[2]?.slug);
  }
  { const w = await world(), p = await w.lead({ email: "sansnom@x.fr", phone: "0611111111" });
    const r = await w.change(p.id, { outcome: "signe" });
    ok("aucun nom : rien n'est créé, la proposition attend, la raison est claire", r?.status === "bloque" && r.reason === NAME_NEEDED && w.fake.clients.length === 0 && (await w.link(p.id)).kind === "attente");
    ok("la signature, elle, est enregistrée", (await w.prospect(p.id)).outcome === "signe" && await w.stageKey(p.id) === "gagne");
    const c = await w.card(p.id);
    ok("la fiche le dit et propose de compléter le contact", c?.tone === "alerte" && c.note === `${NAME_NEEDED}.` && c.completeContact && !c.actions.some((a) => a.do === "creer"));
    const t = await w.card(p.id, false);
    ok("un setter ou un closer lit la raison, sans lien ni bouton", t?.title === "Client pas encore transmis à Studio" && t.note === `${NAME_NEEDED}.` && !t.completeContact && !t.href && t.actions.length === 0);
    const before = (await w.db.get<Contact>("marketing_contacts", (await w.prospect(p.id)).contact_id!))!, after = await updateContact(w.db, before.id, { company: "Nom trouvé" });
    const again = await afterContactChange(w.db, before, after, w.ctx);
    ok("entreprise saisie ensuite sur le contact : la création est reprise toute seule", again?.status === "cree" && w.fake.clients[0]?.name === "Nom trouvé");
    const tag = await updateContact(w.db, before.id, { tags: ["vip"] });
    ok("une autre modification du contact ne relance rien", (await afterContactChange(w.db, after, tag, w.ctx)) === null && w.fake.clients.length === 1);
  }
  { const fake = fakeStudio(); fake.db.stages = [{ key: "accueil", label: "Accueil" }, { key: "production", label: "Production" }];
    const w = await world(fake), p = await w.lead({ name: "Sans Étape", email: "se@x.fr" }), r = await w.change(p.id, { outcome: "signe" });
    ok("étape « onboarding » retirée du pipeline : la première étape", w.fake.clients[0].stage === "accueil" && r?.stage === "Accueil");
    const none = fakeStudio(); none.db.stages = []; const w2 = await world(none), p2 = await w2.lead({ name: "Zéro Étape", email: "z@x.fr" }), r2 = await w2.change(p2.id, { outcome: "signe" });
    ok("aucune étape dans Studio : le client est créé quand même", r2?.status === "cree" && r2.stage === null && resultText(r2) === "Client « Zéro Étape » créé dans Studio, prêt à démarrer.");
  }

  console.log("Jamais deux fois");
  { const w = await world(), p = await w.lead({ name: "Une Fois", email: "une@x.fr" });
    await w.change(p.id, { outcome: "signe" });
    const r = await w.auto(p.id), r2 = await w.admin(p.id);
    ok("déjà relié : ni l'app ni un clic ne refont rien", r.status === "deja" && r2.status === "deja" && w.fake.clients.length === 1 && w.fake.tasks.length === 4 && w.fake.contacts.length === 1);
    await w.change(p.id, { outcome: "non_signe" }); await w.change(p.id, { outcome: "signe" });
    ok("signature retirée puis remise : toujours un seul client", w.fake.clients.length === 1 && w.fake.briefs.length === 1);
  }
  { const w = await world(), p = await w.lead({ name: "Deux Onglets", email: "deux@x.fr" });
    const both = await Promise.all([w.auto(p.id), w.auto(p.id), w.admin(p.id)]);
    ok("deux onglets et un clic en même temps : un seul client", w.fake.clients.length === 1 && w.fake.tasks.length === 4 && both.filter((r) => r.status === "cree").length === 1, both.map((r) => r.status));
    ok("les autres disent « en cours » ou « déjà relié »", both.filter((r) => r.status !== "cree").every((r) => r.status === "en_cours" || r.status === "deja"));
    ok("une seule proposition pour ce prospect", (w.tables.marketing_client_proposals ?? []).length === 1);
  }
  { const w = await world(), a = await w.lead({ name: "Même Personne", email: "meme@x.fr" });
    const b = (await upsertLead(w.db, { name: "Même Personne", email: "meme@x.fr", newDeal: true }, { kind: "cree", label: "Seconde affaire" })).prospect;
    const both = await Promise.all([w.auto(a.id), w.auto(b.id)]);
    ok("deux affaires de la même personne signées en même temps : un client, deux liens", w.fake.clients.length === 1 && both.map((r) => r.status).sort().join() === "cree,relie" && both[0].clientId === both[1].clientId, both.map((r) => r.status));
  }
  // Sans e-mail, seul le lien entre les deux affaires (le même contact) peut les réunir ; et « 東京 » ne donne aucun repère.
  for (const name of ["Sans E-mail", "東京"]) {
    const w = await world(), a = await w.lead({ name, phone: "0612121212" });
    const b = (await upsertLead(w.db, { name, phone: "0612121212", newDeal: true }, { kind: "cree", label: "Seconde affaire" })).prospect;
    const both = await Promise.all([w.auto(a.id), w.auto(b.id)]);
    ok(`… même sans e-mail (« ${name} ») : un seul client`, a.id !== b.id && a.contact_id === b.contact_id && w.fake.clients.length === 1 && both.map((r) => r.status).sort().join() === "cree,relie", both.map((r) => r.status));
  }

  console.log("Doublons");
  { const fake = fakeStudio([{ name: "Lashéa", slug: "lashea", email: "Camille@Lashea.FR", stage: "production" }]);
    const w = await world(fake), p = await w.lead({ name: "Camille", company: "Lashéa Paris", email: "camille@lashea.fr" }), r = await w.change(p.id, { outcome: "signe" });
    ok("même e-mail, majuscules comprises : relié, pas de second client", r?.status === "relie" && w.fake.clients.length === 1 && r.clientName === "Lashéa");
    ok("client en cours de mission : son étape ne bouge pas", w.fake.clients[0].stage === "production" && w.fake.started.length === 0 && !r!.restarted && r!.stage === "Production");
    ok("relier n'ajoute ni tâche, ni brief, ni contact", !w.fake.tasks.length && !w.fake.briefs.length && !w.fake.contacts.length && w.fake.log.length === 1);
  }
  { const fake = fakeStudio([{ name: "NovaSkin", email: "ops@novaskin.co" }]); fake.db.contactEmails.push({ client_id: "st-1", email: "INES@novaskin.co" });
    const w = await world(fake), p = await w.lead({ name: "Inès", email: "ines@NovaSkin.co" }), r = await w.change(p.id, { outcome: "signe" });
    ok("e-mail d'un contact du client dans Studio : relié", r?.status === "relie" && r.clientId === "st-1" && w.fake.clients.length === 1);
  }
  { const fake = fakeStudio([{ name: "Maison Rose", slug: "maison-rose", email: "contact@maisonrose.fr" }]);
    const w = await world(fake), p = await w.lead({ name: "Rose", company: "maison  rose", email: "rose@autre.fr" }), r = await w.change(p.id, { outcome: "signe" });
    ok("même nom, autre e-mail : l'app ne devine pas", r?.status === "bloque" && r.reason === "Un client « Maison Rose » existe déjà dans Studio" && w.fake.clients.length === 1, r);
    ok("la proposition reste en attente, sans réservation", (await w.link(p.id)).kind === "attente" && (await proposalOf(w.db, p.id))!.decided_at === null);
    const c = (await w.card(p.id))!;
    ok("l'administrateur choisit : relier, ou créer un autre client", c.note === "Un client « Maison Rose » existe déjà dans Studio." && c.actions.map((a) => a.do).join() === "relier,autre,ecarter" && c.actions[0].clientId === "st-1");
    const t = (await w.card(p.id, false))!;
    ok("l'équipe commerciale n'apprend rien des clients de Studio", !JSON.stringify(t).includes("Maison") && !JSON.stringify(t).includes("st-1") && !t.actions.length && t.href === null && t.note === "L'administrateur doit confirmer.");
    const other = await w.admin(p.id, { kind: "autre" });
    ok("« Créer un autre client » : même nom affiché, repère différent", other.status === "cree" && w.fake.clients[1].name === "maison rose" && w.fake.clients[1].slug === "maison-rose-2", w.fake.clients[1]);
  }
  { const fake = fakeStudio([{ name: "Maison Rose", slug: "maison-rose", email: null }]);
    const w = await world(fake), p = await w.lead({ name: "Maison Rose", email: "rose@autre.fr" }), r = await w.change(p.id, { outcome: "signe" });
    ok("même nom, e-mail inconnu dans Studio : l'app ne devine pas non plus", r?.status === "bloque");
    const linked = await w.admin(p.id, { kind: "relier", clientId: "st-1" });
    ok("« Relier à ce client » : relié, rien de créé", linked.status === "relie" && w.fake.clients.length === 1 && (await w.link(p.id)).kind === "relie");
    const p2 = await w.lead({ name: "Zoé", email: "zoe@x.fr" }), gone = await w.admin(p2.id, { kind: "relier", clientId: "inconnu" });
    ok("client choisi supprimé entre-temps : refusé en clair, rien de réservé", gone.status === "bloque" && gone.reason === "Ce client n'existe plus dans Studio" && (await proposalOf(w.db, p2.id))!.decided_at === null);
  }
  { const fake = fakeStudio([{ name: "Duo", slug: "duo", email: "un@duo.fr" }, { name: "Duo", slug: "duo-2", email: "deux@duo.fr" }]);
    const w = await world(fake), p = await w.lead({ name: "Duo", email: "trois@duo.fr" }); await w.change(p.id, { outcome: "signe" });
    const labels = (await w.card(p.id))!.actions.map((a) => a.label);
    ok("deux clients au même nom : l'administrateur tranche, entre leurs e-mails", labels[0] === "Relier à un@duo.fr" && labels[1] === "Relier à deux@duo.fr", labels);
  }
  { const fake = fakeStudio([{ name: "Studio A", email: "x@x.fr" }, { name: "Studio B", email: "X@x.fr" }]);
    const w = await world(fake), p = await w.lead({ name: "Studio C", email: "x@x.fr" }), r = await w.change(p.id, { outcome: "signe" });
    const labels = (await w.card(p.id))!.actions.filter((a) => a.do === "relier").map((a) => a.label);
    ok("deux clients au même e-mail : l'administrateur tranche, entre leurs noms", r?.status === "bloque" && r.reason === "Plusieurs clients de Studio correspondent à ce contact" && labels.length === 2 && labels[0].startsWith("Relier à « Studio A »") && labels[1].startsWith("Relier à « Studio B »"), labels);
    const q = await w.lead({ name: "Studio B", email: "y@y.fr" }); await w.db.update("marketing_contacts", (await w.prospect(q.id)).contact_id!, { email: "X@X.fr" });
    ok("… sauf si l'un d'eux porte aussi le même nom", (await w.auto(q.id)).clientName === "Studio B");
  }
  { const w = await world(), p = await w.lead({ name: "Course", email: "course@x.fr" });
    let once = true; w.fake.beforeCreate = () => { if (once) { once = false; w.fake.clients.push({ id: "st-rival", name: "Course", slug: "course", email: null, status: "onboarding", stage: "onboarding" }); } };
    const r = await w.auto(p.id);
    ok("un client du même nom créé au même instant : l'app relit Studio et demande", r.status === "bloque" && r.reason === "Un client « Course » existe déjà dans Studio" && w.fake.clients.length === 1 && (await proposalOf(w.db, p.id))!.decided_at === null, r);
  }

  console.log("Client déjà connu, mission finie");
  { const fake = fakeStudio([{ name: "Archivé", email: "arch@x.fr", status: "archived", stage: "production" }, { name: "Terminé", email: "fini@x.fr", stage: "completed" }]);
    const w = await world(fake), a = await w.lead({ name: "Archivé", email: "arch@x.fr" }), b = await w.lead({ name: "Terminé", email: "fini@x.fr" });
    const ra = await w.change(a.id, { outcome: "signe" }), rb = await w.change(b.id, { outcome: "signe" });
    ok("client archivé : restauré et remis en Onboarding", ra?.status === "relie" && ra.restarted && w.fake.clients[0].status === "onboarding" && w.fake.clients[0].stage === "onboarding");
    ok("client à la dernière étape : remis en Onboarding", rb?.status === "relie" && rb.restarted && w.fake.clients[1].stage === "onboarding" && resultText(rb) === "Relié au client « Terminé » de Studio, remis en Onboarding.");
  }

  for (const [why, end] of [["archivé", { status: "archived" }], ["à la dernière étape", { stage: "completed" }]] as const) {
    const w = await world(), p = await w.lead({ name: "Revient", email: "revient@x.fr" }); await w.change(p.id, { outcome: "signe" });
    const c = w.fake.clients[0], tasks = w.fake.tasks.length;
    Object.assign(c, { status: "active", stage: "production" }); await w.change(p.id, { stage_id: await w.stage("perdu") }); const busy = await w.change(p.id, { stage_id: await w.stage("gagne") });
    ok(`affaire re-signée, client en cours de mission : il ne bouge pas (${why})`, busy?.status === "deja" && !busy.restarted && c.stage === "production" && c.status === "active");
    Object.assign(c, end); const was = JSON.stringify(w.fake.clients); await w.change(p.id, { stage_id: await w.stage("perdu") });
    ok("… perdue : rien ne bouge dans Studio", JSON.stringify(w.fake.clients) === was);
    const r = await w.change(p.id, { stage_id: await w.stage("gagne") });
    ok(`affaire re-signée, client relié ${why} : remis en Onboarding, sans doublon`, r?.restarted === true && c.stage === "onboarding" && c.status === "onboarding" && w.fake.clients.length === 1 && w.fake.tasks.length === tasks && (await w.link(p.id)).kind === "relie" && resultText(r) === "Client « Revient » de Studio remis en Onboarding.", r);
    ok("… et c'est tracé", w.events(p.id, "automatisation").some((e) => (e.data as Row).detail === "Nouvelle signature : client remis en Onboarding dans Studio"));
    Object.assign(c, end); const ended = JSON.stringify(c);
    ok("rejouer sans nouvelle signature ne rouvre rien", (await w.auto(p.id)).restarted === false && JSON.stringify(c) === ended);
  }
  { const w = await world(), p = await w.lead({ name: "Déjà Gagné", email: "deja@x.fr" }); await w.change(p.id, { outcome: "signe" });
    await w.db.update("marketing_prospects", p.id, { outcome: null }); Object.assign(w.fake.clients[0], { stage: "completed", status: "active" });
    const r = await w.change(p.id, { outcome: "signe" });
    ok("issue « Signé » redite sur une affaire déjà en « Gagné » : ce n'est pas une nouvelle signature", r?.status === "deja" && w.fake.clients[0].stage === "completed");
  }
  { const w = await world(), p = await w.lead({ name: "Rouvrir Raté", email: "rate@x.fr" }); await w.change(p.id, { outcome: "signe" }); await updateContact(w.db, p.contact_id!, { email: "autre@x.fr", name: "Autre Nom" });
    Object.assign(w.fake.clients[0], { status: "archived" }); await w.change(p.id, { stage_id: await w.stage("perdu") }); w.fake.broken.startAt = "réseau coupé";
    const r = await w.change(p.id, { stage_id: await w.stage("gagne") });
    ok("Studio en panne au moment de rouvrir : dit en clair, et la vente attend l'administrateur", r?.status === "erreur" && resultText(r) === "Client « Rouvrir Raté » pas remis en Onboarding dans Studio. réseau coupé" && (await w.link(p.id)).kind === "attente", r);
    delete w.fake.broken.startAt; const c = (await w.card(p.id))!, todo = await studioCatchUp(w.db, await w.port.snapshot(), w.now());
    ok("… elle garde son client : un clic le rouvre, sans doublon", c.actions[0].clientId === "st-1" && todo[0]?.text === "Relié à « Rouvrir Raté », remis en Onboarding" && (await w.admin(p.id)).restarted && w.fake.clients.length === 1 && w.fake.clients[0].stage === "onboarding", [c, todo]);
  }

  { const reopened = async (keys: string[], stage: string) => {
      const fake = fakeStudio([{ name: "Étapes", email: "etapes@x.fr", stage }]); fake.db.stages.splice(0, 9, ...keys.map((key) => ({ key, label: key })));
      const w = await world(fake), p = await w.lead({ name: "Étapes", email: "etapes@x.fr" }); return (await w.change(p.id, { outcome: "signe" }))?.restarted;
    };
    const more = ["onboarding", "in_progress", "completed", "fidelisation"];
    ok("étape ajoutée après « Terminé » : « Terminé » est toujours la fin, l'étape ajoutée ne l'est pas", await reopened(more, "completed") === true && await reopened(more, "fidelisation") === false);
    ok("« Terminé » retirée du pipeline : un client « En cours » ne bouge pas, une étape de fin maison compte", await reopened(["onboarding", "in_progress"], "in_progress") === false && await reopened(["onboarding", "in_progress", "fini"], "fini") === true);
  }

  console.log("Client supprimé dans Studio");
  { const w = await world(), p = await w.lead({ name: "Parti", email: "parti@x.fr" });
    await w.change(p.id, { outcome: "signe" }); w.fake.clients.length = 0; w.fake.contactEmails.length = 0;
    const r = await w.auto(p.id);
    ok("jamais recréé tout seul", r.status === "supprime" && w.fake.clients.length === 0);
    await w.change(p.id, { outcome: "non_signe" }); const again = await w.change(p.id, { outcome: "signe" });
    ok("… même si la vente est signée à nouveau", again?.status === "supprime" && w.fake.clients.length === 0);
    const c = (await w.card(p.id))!, t = (await w.card(p.id, false))!;
    ok("la fiche reste lisible : « Client supprimé dans Studio »", c.title === "Client supprimé dans Studio" && t.title === c.title && !t.actions.length);
    ok("un clic de l'administrateur le recrée", c.actions[0].label === "Recréer le client" && (await w.admin(p.id)).status === "cree" && w.fake.clients.length === 1 && (await w.link(p.id)).kind === "relie");
  }
  { const w = await world(), p = await w.lead({ name: "Parti Bis", email: "bis@x.fr" });
    await w.change(p.id, { outcome: "signe" }); w.fake.clients.length = 0; w.fake.contactEmails.length = 0; w.fake.broken.createClient = "réseau coupé";
    const r = await w.admin(p.id);
    ok("recréation en échec : l'app se souvient qu'il avait été supprimé", r.status === "erreur" && (await w.link(p.id)).kind === "supprime" && (await w.auto(p.id)).status === "supprime");
  }

  console.log("Pannes");
  { const w = await world(), p = await w.lead({ name: "Panne", email: "panne@x.fr" }); w.fake.broken.createClient = "réseau coupé";
    const r = await w.change(p.id, { outcome: "signe", signed_amount: 900 });
    ok("Studio en panne : la signature est enregistrée quand même", (await w.prospect(p.id)).signed_amount === 900 && await w.stageKey(p.id) === "gagne" && r?.status === "erreur");
    const [run] = await studioRuns(w.db);
    ok("l'erreur est notée, visible par l'administrateur", !run.ok && run.detail === "réseau coupé" && (await w.card(p.id))!.note === "Dernier essai en échec : réseau coupé");
    ok("la réservation est rendue : un nouvel essai marche tout de suite", (await proposalOf(w.db, p.id))!.decided_at === null);
    delete w.fake.broken.createClient;
    ok("… et crée un seul client", (await w.admin(p.id)).status === "cree" && w.fake.clients.length === 1 && (await proposalOf(w.db, p.id))!.decided_by === ADMIN);
    const q = await w.lead({ name: "Panne Lecture", email: "lecture@x.fr" }); w.fake.broken.snapshot = "lecture impossible";
    ok("Studio illisible : noté, jamais levé", (await w.change(q.id, { outcome: "signe" }))?.status === "erreur" && (await w.prospect(q.id)).outcome === "signe");
  }
  { const w = await world(), p = await w.lead({ name: "Incomplet", email: "inc@x.fr" }); w.fake.broken.addContact = "non"; w.fake.broken.addBrief = "non"; w.fake.taskQuota = 3;
    const r = await w.change(p.id, { outcome: "signe" });
    ok("contact, tâche et brief en échec : le client reste, et l'app dit ce qui manque", r?.status === "cree" && w.fake.clients.length === 1 && r.missing.join() === "le contact principal,1 tâche d'onboarding,le premier brief", r?.missing);
    ok("la phrase le dit aussi", resultText(r!).endsWith("Il manque : le contact principal, 1 tâche d'onboarding, le premier brief.") && studioNotice(r!, false)!.ok === false);
    ok("le lien est posé : rejouer ne recrée rien", (await w.auto(p.id)).status === "deja" && w.fake.clients.length === 1);
    const e = await world(), q = await e.lead({ name: "Sans Étape Posée", email: "sep@x.fr" }); e.fake.broken.startAt = "non";
    ok("étape non posée : dit en clair", (await e.change(q.id, { outcome: "signe" }))?.missing.join() === "l'étape « Onboarding »");
  }
  { const w = await world(), p = await w.lead({ name: "Coupure", email: "coupure@x.fr" });
    // Le serveur s'arrête juste après avoir réservé : la ligne reste réservée, sans client.
    const row = await propose(w.db, p.id); await w.db.update("marketing_client_proposals", row.id, { decided_at: w.now().toISOString() }); await w.change(p.id, { outcome: "signe" });
    ok("réservation toute fraîche : personne ne passe devant", (await w.auto(p.id)).status === "en_cours" && (await w.admin(p.id)).status === "en_cours" && w.fake.clients.length === 0);
    w.wait(STUCK_AFTER_MS + 1000);
    ok("restée en plan : l'app seule ne force pas", (await w.auto(p.id)).status === "en_cours");
    const c = (await w.card(p.id))!;
    ok("l'administrateur la débloque d'un clic", c.title === "La création est restée bloquée" && c.actions[0].label === "Débloquer et réessayer" && (await w.admin(p.id)).status === "cree" && w.fake.clients.length === 1);
  }

  console.log("Affaire perdue : jamais signée, jamais de client créé");
  { const w = await world(), lost = await w.stage("perdu"), p = await w.lead({ email: "sansnom@perdu.fr" });
    await w.change(p.id, { outcome: "signe" }); await w.change(p.id, { stage_id: lost });
    const before = (await w.db.get<Contact>("marketing_contacts", p.contact_id!))!, after = await updateContact(w.db, before.id, { name: "Hugo Essai", company: "Atelier Essai" });
    ok("fiche contact complétée après « Perdu » : aucun client créé", (await afterContactChange(w.db, before, after, w.ctx)) === null && w.fake.clients.length === 0 && (await w.prospect(p.id)).outcome === "non_signe");
    ok("la fiche ne propose plus de client, et la vente quitte « À rattraper »", (await w.card(p.id)) === null && (await w.card(p.id, false)) === null && !(await studioCatchUp(w.db, await w.port.snapshot(), w.now())).length);
    const r = await w.admin(p.id);
    ok("un clic depuis une page restée ouverte : refusé, rien de créé", r.status === "bloque" && r.reason === "Cette affaire est perdue" && w.fake.clients.length === 0);
    const old = await w.lead({ name: "Ancienne Fiche", email: "ancienne@perdu.fr" }); await w.db.update("marketing_prospects", old.id, { stage_id: lost, outcome: "signe" });
    ok("ancienne fiche « Perdu » et « Signé » : pas à rattraper, et rien ne se crée", !(await studioCatchUp(w.db, await w.port.snapshot(), w.now())).length && (await w.auto(old.id)).status === "bloque" && w.fake.clients.length === 0);
    await w.change(old.id, { stage_id: await w.stage("proposition"), outcome: null }); const signed = await w.change(old.id, { stage_id: await w.stage("gagne") });
    await w.change(old.id, { stage_id: lost }); const c = (await w.card(old.id))!, t = (await w.card(old.id, false))!;
    ok("client déjà créé, puis affaire perdue : il reste, et la carte le dit", signed?.status === "cree" && w.fake.clients.length === 1 && c.title === "Cette affaire est perdue" && c.note === "Le client « Ancienne Fiche » existe toujours dans Studio." && !!c.href && !c.actions.length && t.note === "Son client existe toujours dans Studio." && !t.href, c);
    const again = await w.change(old.id, { outcome: "signe" });
    ok("« Signé » sur une affaire perdue : « Gagné », et le même client", await w.stageKey(old.id) === "gagne" && again?.status === "deja" && w.fake.clients.length === 1);
  }

  console.log("Ce qui attend l'administrateur (accueil et cloche)");
  { const fake = fakeStudio([{ name: "Maison Rose", slug: "maison-rose", email: "contact@maisonrose.fr" }]), w = await world(fake), names = async () => (await waitingSales(w.db, w.now())).map((x) => x.name);
    const done = await w.lead({ name: "Tout Bon", email: "bon@x.fr", closer_id: "c-1" }); await w.change(done.id, { outcome: "signe" }); await w.lead({ name: "Pas Signé", email: "pas@x.fr" });
    ok("client créé, prospect pas signé : rien à signaler", !(await names()).length);
    const twin = await w.lead({ name: "Maison Rose", email: "rose@autre.fr", closer_id: "c-1" }); await w.change(twin.id, { outcome: "signe" });
    ok("homonyme à choisir : la vente du closer est signalée, avec son nom et sa fiche", JSON.stringify(await waitingSales(w.db, w.now())) === JSON.stringify([{ prospectId: twin.id, name: "Maison Rose" }]), await names());
    const nameless = await w.lead({ email: "sansnom@x.fr" }); await w.change(nameless.id, { outcome: "signe" });
    w.fake.broken.createClient = "réseau coupé"; const broken = await w.lead({ name: "Panne", email: "panne@x.fr" }); await w.change(broken.id, { outcome: "signe" }); delete w.fake.broken.createClient;
    ok("nom à compléter et erreur : signalés aussi", (await names()).length === 3);
    await w.change(nameless.id, { stage_id: await w.stage("perdu") }); await w.admin(broken.id); await w.dismiss(twin.id);
    ok("affaire perdue, client créé ou vente ignorée : plus rien à signaler", !(await names()).length);
    const cut = await w.lead({ name: "Coupure", email: "coupure@x.fr", stage_key: "gagne" }), row = await propose(w.db, cut.id); await w.db.update("marketing_client_proposals", row.id, { decided_at: w.now().toISOString() });
    const during = (await names()).length; w.wait(STUCK_AFTER_MS + 1000);
    ok("création en cours : rien ; restée bloquée : signalée", during === 0 && (await names()).join() === "Coupure");
  }

  console.log("Écarter");
  { const w = await world(fakeStudio(), { create_client: false }), p = await w.lead({ name: "Non Merci", email: "non@x.fr" });
    await w.change(p.id, { outcome: "signe" }); await w.dismiss(p.id);
    const row = (await proposalOf(w.db, p.id)) as Proposal;
    ok("« Ignorer » : écarté, par qui et quand", row.status === "ignoree" && row.decided_by === ADMIN && !!row.decided_at);
    ok("plus rien ne le relance, sauf l'administrateur", (await w.auto(p.id)).status === "ecarte" && w.fake.clients.length === 0 && (await w.card(p.id))!.actions[0].do === "creer" && (await w.admin(p.id)).status === "cree");
    ok("écarter deux fois : refusé en clair", await w.dismiss(p.id).then(() => false, (e: Error) => e.message === "Cette proposition a déjà été traitée."));
  }
  { const w = await world(), p = await w.lead({ name: "Parti Exprès", email: "expres@x.fr" });
    await w.change(p.id, { outcome: "signe" });
    ok("client bien présent dans Studio : « Ignorer » est refusé, le lien reste", await w.dismiss(p.id).then(() => false, () => true) && (await w.link(p.id)).kind === "relie");
    w.fake.clients.length = 0; w.fake.contactEmails.length = 0;
    ok("client supprimé dans Studio : la fiche propose de le recréer ou d'ignorer la vente", (await w.card(p.id))!.actions.map((a) => a.label).join() === "Recréer le client,Ignorer" && (await studioCatchUp(w.db, await w.port.snapshot(), w.now()))[0]?.action === "recreer");
    await w.dismiss(p.id); const c = (await w.card(p.id))!, t = (await w.card(p.id, false))!;
    ok("ignorée : elle quitte « À rattraper », et la fiche dit toujours « Client supprimé dans Studio »", !(await studioCatchUp(w.db, await w.port.snapshot(), w.now())).length && c.title === "Client supprimé dans Studio" && c.actions.map((a) => a.label).join() === "Recréer le client" && t.title === c.title && !t.actions.length);
    ok("… et l'administrateur peut encore le recréer", (await w.auto(p.id)).status === "ecarte" && (await w.admin(p.id)).status === "cree" && w.fake.clients.length === 1);
  }

  console.log("Déclenchement : tous les chemins");
  { const w = await world(), p = await w.lead({ name: "Glissé", email: "glisse@x.fr" });
    const r = await w.change(p.id, { stage_id: await w.stage("gagne") });
    const q = await w.prospect(p.id);
    ok("glissé en « Gagné » : issue « Signé » posée, client créé", q.outcome === "signe" && r?.status === "cree" && w.fake.clients.length === 1);
    ok("… et tracé dans la chronologie", w.events(p.id, "appel").some((e) => (e.data as Row).issue === "signe" && (e.data as Row).auto === true) && w.events(p.id, "automatisation").some((e) => (e.data as Row).detail === "Issue « Signé » posée"));
    const log = w.events(p.id).length;
    ok("aucune boucle : enregistrer à nouveau n'écrit plus rien", (await w.change(p.id, { stage_id: await w.stage("gagne"), outcome: "signe" })) === null && w.events(p.id).length === log);
    await w.change(p.id, { signed_amount: 1200 }); await w.change(p.id, { stage_id: await w.stage("proposition") });
    ok("ressorti de « Gagné » : l'issue posée par l'app repart, tracée", (await w.prospect(p.id)).outcome === null && w.events(p.id, "automatisation").some((e) => String((e.data as Row).detail).startsWith("Sorti de « Gagné »")));
    ok("… et le client de Studio reste", w.fake.clients.length === 1 && (await w.link(p.id)).kind === "relie");
    const s = await w.lead({ name: "Saisi", email: "saisi@x.fr" }); await w.change(s.id, { outcome: "signe" });
    ok("issue « Signé » saisie : l'étape « Gagné » suit", await w.stageKey(s.id) === "gagne");
    await w.change(s.id, { stage_id: await w.stage("proposition") });
    ok("… et une issue saisie par quelqu'un n'est jamais retirée", (await w.prospect(s.id)).outcome === "signe");
  }
  { const w = await world(), won = await w.lead({ name: "Direct", email: "direct@x.fr", stage_key: "gagne" });
    const r = await afterProspectCreated(w.db, won, w.ctx);
    ok("prospect créé directement en « Gagné » : client créé, issue posée", r?.status === "cree" && (await w.prospect(won.id)).outcome === "signe");
    const open = await w.lead({ name: "Ouvert", email: "ouvert@x.fr" });
    ok("prospect créé à une autre étape : rien", (await afterProspectCreated(w.db, open, w.ctx)) === null && w.fake.clients.length === 1 && (await proposalOf(w.db, open.id)) === null);
  }
  { const w = await world(), ids: string[] = []; const won = await w.stage("gagne");
    for (const n of ["Un", "Deux", "Trois"]) ids.push((await w.lead({ name: `Lot ${n}`, email: `lot-${n}@x.fr` })).id);
    for (const id of ids) await w.change(id, { stage_id: won });
    ok("actions groupées : un client par prospect, chacun avec ses tâches", w.fake.clients.length === 3 && w.fake.tasks.length === 12);
  }
  { const w = await world(), sales = scopeDb(w.db, { id: "c-1", role: "closer" }, w.tables), p = await w.lead({ name: "Du Closer", email: "closer@x.fr", closer_id: "c-1" });
    await w.change(p.id, { outcome: "signe" });
    ok("un closer ne lit ni le lien ni le journal : c'est le serveur qui écrit", (await sales.list("marketing_client_proposals")).length === 0 && (await sales.list("marketing_automation_runs")).length === 0 && w.fake.clients.length === 1);
    ok("… et ne peut pas réserver une proposition", await sales.updateWhere("marketing_client_proposals", [["eq", "prospect_id", p.id]], { status: "ignoree" }).then((r) => r.length === 0, () => true) && (await w.link(p.id)).kind === "relie");
  }

  { // Une étape gagnée ajoutée dans les réglages compte comme « Gagné ».
    const w = await world(), own = await createStage(w.db, { name: "Contrat signé", kind: "gagne" }), p = await w.lead({ name: "Étape Maison", email: "maison@x.fr" }), r = await w.change(p.id, { stage_id: own.id });
    ok("autre étape de type gagné : signé, client créé, et l'affaire y reste", r?.status === "cree" && w.fake.clients.length === 1 && (await w.prospect(p.id)).outcome === "signe" && (await w.prospect(p.id)).stage_id === own.id);
  }

  console.log("Réglage");
  { const def = mergeAutomations(null).signed, old = mergeAutomations({ signed: { enabled: true, propose_client: true } }).signed, off = mergeAutomations({ signed: { propose_client: false } }).signed;
    ok("création automatique activée par défaut, réglage ancien compris", def.create_client && old.create_client);
    ok("propositions coupées avant : la création automatique ne s'allume pas toute seule", !off.create_client);
    const w = await world(fakeStudio(), { create_client: false }), p = await w.lead({ name: "À Valider", email: "valider@x.fr" }), r = await w.change(p.id, { outcome: "signe" });
    ok("désactivé : proposition à valider, rien dans Studio", r?.status === "propose" && w.fake.clients.length === 0 && (await w.link(p.id)).kind === "attente" && await w.stageKey(p.id) === "gagne");
    ok("… puis un clic de l'administrateur crée le client", (await w.card(p.id))!.actions.map((a) => a.label).join() === "Créer le client dans Studio,Ignorer" && (await w.admin(p.id)).status === "cree");
    const none = await world(fakeStudio(), { create_client: false, propose_client: false }), q = await none.lead({ name: "Rien", email: "rien@x.fr" });
    ok("tout éteint : « Gagné » sans proposition", (await none.change(q.id, { outcome: "signe" })) === null && (await proposalOf(none.db, q.id)) === null && await none.stageKey(q.id) === "gagne");
    const dead = await world(fakeStudio(), { enabled: false }), z = await dead.lead({ name: "Éteint", email: "eteint@x.fr" });
    ok("règle éteinte : rien ne bouge", (await dead.change(z.id, { outcome: "signe" })) === null && await dead.stageKey(z.id) === "nouveau_lead" && !dead.tables.marketing_client_proposals?.length);
  }
  { const w = await world(), first = await w.lead({ name: "Première", email: "premiere@x.fr" }); await w.change(first.id, { outcome: "signe" }); const [sent] = await studioRuns(w.db);
    delete w.ctx.effects.studioClient; const won = await w.stage("gagne");
    for (let i = 0; i < 70; i++) { const p = await w.lead({ name: `Lot ${i}`, email: `lot${i}@x.fr` }); await w.change(p.id, { stage_id: won }); }
    ok("« Dernier envoi » reste affiché après un lot de 70 ventes laissées en attente", !!sent && (await studioRuns(w.db))[0]?.action === sent.action);
  }
  { // Un import n'a pas l'effet « Studio » : même une signature qu'il rapporte reste une proposition.
    const w = await world(); delete w.ctx.effects.studioClient;
    const p = await w.lead({ name: "Historique", email: "histo@x.fr" }), r = await w.change(p.id, { outcome: "signe" });
    ok("reprise d'historique : aucune création, une proposition à rattraper", r?.status === "propose" && w.fake.clients.length === 0 && (await studioCatchUp(w.db, await w.port.snapshot(), w.now())).length === 1);
  }

  console.log("Import GoHighLevel");
  { const w = await world(), won = await w.stage("gagne");
    await importContacts(w.db, [{ line: 1, external_id: "g1", name: "Ancien Client", email: "ancien@x.fr", phone: null, company: "Ancienne Maison", tags: [], source: null, created_at: "2025-03-01T10:00:00.000Z" }]);
    await importOpportunities(w.db, [{ line: 1, external_id: "o1", title: "Vente 2025", contact_external_id: "g1", contact_name: "Ancien Client", email: "ancien@x.fr", phone: null, pipeline: "Ventes", stage: "Gagné", status: "won", value: 3000, source: null, assigned: null, created_at: "2025-03-02T10:00:00.000Z", tags: [], notes: null }],
      { stages: { "Gagné": "gagne" }, owners: {} }, []);
    const deal = (w.tables.marketing_prospects ?? [])[0] as unknown as Prospect;
    ok("l'import pose la vente gagnée, et rien dans Studio", deal?.stage_id === won && deal.outcome === "signe" && w.fake.clients.length === 0 && !(w.tables.marketing_client_proposals ?? []).length && !(await studioRuns(w.db)).length, deal);
    const [row] = await studioCatchUp(w.db, await w.port.snapshot(), w.now());
    ok("elle est proposée au rattrapage, marquée « importée »", row?.imported && row.action === "creer" && row.text === "Nouveau client « Ancienne Maison »", row);
  }

  console.log("À rattraper");
  { const fake = fakeStudio([{ name: "Déjà Là", email: "deja@x.fr", status: "archived" }, { name: "Homonyme", email: "autre@y.fr" }]);
    const w = await world(fake, { create_client: false });
    const mk = async (input: LeadInput) => { const p = await w.lead({ ...input, stage_key: "gagne" }); return p; };
    const a = await mk({ name: "Nouvelle", email: "n@x.fr" }), b = await mk({ name: "Peu Importe", email: "deja@x.fr" }), c = await mk({ name: "Homonyme", email: "h@x.fr" }), d = await mk({ email: "sans@x.fr", phone: "0622222222" });
    const e = (await upsertLead(w.db, { name: "Nouvelle", email: "n@x.fr", stage_key: "gagne", newDeal: true }, { kind: "cree", label: "Seconde vente" })).prospect;
    const lost = await w.lead({ name: "Perdu Signé", email: "perdu@x.fr" }); await w.db.update("marketing_prospects", lost.id, { outcome: "signe", stage_id: await w.stage("perdu") });
    await w.lead({ name: "En Cours", email: "encours@x.fr" });
    const list = await studioCatchUp(w.db, await w.port.snapshot(), w.now()), of = (id: string) => list.find((x) => x.prospectId === id);
    ok("liste : signés sans client, ni les perdus ni les ouverts", list.length === 5 && !of(lost.id), list.map((x) => x.name));
    ok("ce qui sera créé, relié (et restauré) ou bloqué", [of(a.id), of(e.id)].map((x) => x?.action).sort().join() === "creer,relier" && of(b.id)?.text === "Relié à « Déjà Là », remis en Onboarding" && of(c.id)?.action === "bloque" && of(d.id)?.text === NAME_NEEDED, list.map((x) => x.text));
    ok("lire la liste n'écrit rien", w.fake.clients.length === 2 && !(w.tables.marketing_client_proposals ?? []).length);
    for (const it of list) await w.admin(it.prospectId);
    ok("rattrapage lancé : un seul client pour la personne aux deux ventes", w.fake.clients.length === 3 && w.fake.clients.filter((x) => x.name === "Nouvelle").length === 1 && w.fake.clients[0].status === "onboarding");
    const left = await studioCatchUp(w.db, await w.port.snapshot(), w.now());
    ok("il ne reste que les bloqués", left.length === 2 && left.every((x) => x.action === "bloque"));
  }

  console.log("Lectures : fiche, contacts, fiche client de Studio");
  { const w = await world(), p = await w.lead({ name: "Lue", email: "lue@x.fr", setter_id: "s-1", closer_id: "c-1" });
    ok("pas encore signé : l'administrateur peut créer à la main, l'équipe ne voit rien", (await w.card(p.id))!.title === "Pas encore signé" && (await w.card(p.id))!.actions[0].label === "Créer le client dans Studio" && (await w.card(p.id, false)) === null);
    const early = await w.admin(p.id);
    ok("création à la main avant la signature : client relié, prospect inchangé", early.status === "cree" && (await w.prospect(p.id)).outcome === null && (await clientOrigins(w.db, w.fake.clients[0].id))[0].signed === false);
    await w.change(p.id, { outcome: "signe", signed_amount: 5000 });
    ok("puis signé : rien de créé en plus", w.fake.clients.length === 1);
    const c = (await w.card(p.id))!, t = (await w.card(p.id, false))!;
    ok("administrateur : nom, étape et lien ; équipe : étape seule", c.title === "Lue · Onboarding" && c.href === "/studio/clients/st-1" && t.title === "Client transmis à Studio · Onboarding" && t.href === null && !JSON.stringify(t).includes("st-1"));
    w.fake.clients[0].stage = "production";
    ok("l'étape est celle de Studio, lue en direct", (await w.card(p.id, false))!.title === "Client transmis à Studio · Production");
    w.fake.clients[0].status = "archived";
    ok("client archivé : dit « Archivé »", (await w.card(p.id))!.title === "Lue · Archivé"); w.fake.clients[0].status = "active";
    const [o] = await clientOrigins(w.db, "st-1");
    ok("« Vient de Marketing » : date, closer, setter, montant", o.signed && !!o.signedAt && o.closerId === "c-1" && o.setterId === "s-1" && o.amount === 5000 && o.prospectId === p.id);
    ok("un client créé à la main dans Studio n'a pas cette carte", (await clientOrigins(w.db, "st-manuel")).length === 0);
    const contact = (await w.prospect(p.id)).contact_id!;
    ok("pastille « Client » sur le contact relié", (await clientContacts(w.db, async () => ["st-1"])).has(contact));
    ok("… retirée si le client n'existe plus dans Studio", !(await clientContacts(w.db, async () => [])).has(contact));
    await deleteProspect(w.db, p.id);
    ok("supprimer le prospect ne supprime jamais le client", w.fake.clients.length === 1);
  }

  console.log("Branchement réel (magasin de démonstration)");
  { resetDemoDb();
    const store = (via?: string) => new DemoStore(demoSession("agency")!, { via }), studio = store();
    const tables: MemoryTables = {}, db = new MemoryDb(tables, null); await ensureStages(db);
    const mk = async (input: LeadInput) => (await upsertLead(db, input, { kind: "cree", label: "essai" })).prospect;
    const send = (id: string) => ensureStudioClient(db, studioPort(() => store(viaMarketing("Cléo Closer"))), id, { by: "auto" });
    const p = await mk({ name: "Zoé Martin", company: "Atelier Zoé", email: "zoe@atelier.fr", phone: "0633333333", stage_key: "gagne" }), r = await send(p.id);
    const client = (await studio.client(r.clientId!))!, follow = (await studio.management()).find((m) => m.client_id === client.id);
    ok("client créé : segment « autre », en onboarding, étape posée", r.status === "cree" && client.segment === "autre" && client.status === "onboarding" && follow?.stage === "onboarding" && client.contact_email === "zoe@atelier.fr" && client.website === null, client);
    const contacts = await studio.contacts(client.id);
    ok("contact principal dans Studio", contacts.length === 1 && contacts[0].is_primary && contacts[0].full_name === "Zoé Martin" && contacts[0].email === "zoe@atelier.fr");
    const tasks = (await studio.tasks({ clientId: client.id })), me = studio.session.user.id;
    ok("4 tâches assignées à l'administrateur, et un brief", tasks.length === 4 && tasks.every((t) => t.assignee_id === me) && (await studio.briefs({ clientId: client.id })).length === 1);
    const log = await studio.activity({ clientId: client.id, limit: 50 });
    ok("journal de Studio : « via IconFlow Marketing (signé par …) »", log.length > 0 && log.every((a) => a.summary.endsWith("via IconFlow Marketing (signé par Cléo Closer)")), log.map((a) => a.summary));
    const twin = await mk({ name: "Autre Nom", email: "CAMILLE@lashea.fr", stage_key: "gagne" }), before = (await studio.clients({ includeArchived: true })).length, rt = await send(twin.id);
    ok("même e-mail qu'un client existant : relié", rt.status === "relie" && (await studio.clients({ includeArchived: true })).length === before);
    const done = (await studioSnapshot(studio)).clients.find((c) => c.stage === "completed")!, back = await mk({ name: "Retour", email: done.email ?? (await studio.contacts(done.id))[0].email!, stage_key: "gagne" }), rb = await send(back.id);
    ok("client terminé : remis en Onboarding, statut compris", rb.restarted && (await studioClientNow(studio, done.id)).client?.stage === "onboarding" && (await studio.client(done.id))?.status === "onboarding", rb);
    await studio.archiveClient(client.id, true); const more = (await upsertLead(db, { name: "Zoé Martin", email: "zoe@atelier.fr", stage_key: "gagne", newDeal: true }, { kind: "cree", label: "essai" })).prospect, ra = await send(more.id);
    ok("client archivé : restauré à la nouvelle vente", ra.status === "relie" && ra.restarted && (await studio.client(client.id))?.status === "onboarding");
    await studio.deleteClient(client.id);
    ok("client supprimé dans Studio : vu comme supprimé, jamais recréé", (await send(p.id)).status === "supprime" && (await studioClientNow(studio, client.id)).client === null);
    resetDemoDb();
  }

  console.log(`\n${pass} vérification(s) réussie(s), ${fail} échec(s).`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
