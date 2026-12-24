/**
 * DemoStore — implémentation en mémoire du DataStore.
 * Persisté dans globalThis le temps du processus (dev/preview). Reset au redémarrage.
 */
import { FINANCE_DEFAULT_MODULES, isMarketingModule, SALES_ROLE_MODULES, type ModuleKey } from "@/lib/permissions";
import { accountApp, ONE_APP, takenIn } from "@/lib/marketing/invite-errors";
import { slugify, uid } from "@/lib/utils";
import { isStoredImagePath } from "@/lib/avatar-image";
import * as seed from "./demo-data";
import { buildLedger, dayOf } from "@/lib/finance/calc";
import { deleteError, holeError, issueError, numberFor, numberParts, paidPatch } from "@/lib/finance/rules";
import type { Numbering, Payment } from "@/lib/finance/types";
import { invoiceChange, lateInvoices, readsAllPieces, statusEvent, studioFields } from "./invoices";
import { StoreError, type DataStore, type Patch, type Session, type ShellCounts } from "./store";
import type {
  Activity, Avatar, BrainEntry, BrainImport, BrandDossier, BrandDossierData, Brief, BriefConcept, BriefStatus, CalendarEvent, Client, ClientManagement, Contact,
  Document, DocumentFolder, FileAsset, Integration, Invoice, InvoicePayment, Knowledge, Livrable, LivrableComment, LivrableStatus, ManagementStage, Message, Metric, PipelineStage, Profile,
  IaPlan, IaPlanData, ShareLink, Task, TaskStatus, Validation,
} from "./types";
import {
  briefTransition, allowedLivrableTransition, AVATAR_ARCHIVE_DAYS, BRIEF_STATUS, LIVRABLE_STATUS, DEFAULT_STAGES, emptyBriefContent, emptyIaPlanData, stageKeyFromLabel, stageLabel, clientActivity,
} from "./types";

type StoredIntegration = Integration & { access_token: string };
const publicIntegration = (i: StoredIntegration): Integration => { const copy: Partial<StoredIntegration> = { ...i }; delete copy.access_token; return copy as Integration; };
/** Démo : aucun fichier n'est stocké, une image d'avatar prise dans les Fichiers n'a donc pas d'aperçu. */
const demoAvatar = (a: Avatar): Avatar => (isStoredImagePath(a.preview_url) ? { ...a, image_path: a.preview_url, preview_url: null } : { ...a, image_path: null });

interface DB {
  profiles: Profile[]; clients: Client[]; management: ClientManagement[]; contacts: Contact[]; briefs: Brief[];
  livrables: Livrable[]; comments: LivrableComment[]; validations: Validation[]; avatars: Avatar[]; dossiers: BrandDossier[];
  brainEntries: BrainEntry[]; knowledge: Knowledge[]; tasks: Task[]; documents: Document[]; files: FileAsset[];
  invoices: Invoice[]; messages: Message[]; activity: Activity[]; events: CalendarEvent[]; metrics: Metric[]; payments: Payment[]; numbering: Numbering;
  stages: PipelineStage[]; concepts: BriefConcept[]; folders: DocumentFolder[]; integrations: StoredIntegration[]; brainImports: BrainImport[]; shareLinks: ShareLink[]; iaPlans: IaPlan[];
}

/** Dossiers de démonstration : les documents y sont rangés par nature. */
const DEMO_FOLDERS: DocumentFolder[] = [
  { id: "fo-strat", name: "Stratégie", parent_id: null, client_id: null, position: 0, created_by: null, created_at: "2026-01-10T10:00:00.000Z" },
  { id: "fo-cr", name: "Comptes-rendus", parent_id: null, client_id: null, position: 1, created_by: null, created_at: "2026-01-10T10:00:00.000Z" },
  { id: "fo-prod", name: "Production", parent_id: null, client_id: null, position: 2, created_by: null, created_at: "2026-01-10T10:00:00.000Z" },
  { id: "fo-prod-briefs", name: "Briefs de tournage", parent_id: "fo-prod", client_id: null, position: 0, created_by: null, created_at: "2026-01-10T10:00:00.000Z" },
  { id: "fo-sop", name: "Templates & SOP", parent_id: null, client_id: null, position: 3, created_by: null, created_at: "2026-01-10T10:00:00.000Z" },
];
const FOLDER_BY_KIND: Record<string, string> = { strategie: "fo-strat", compte_rendu: "fo-cr", brief: "fo-prod-briefs", sop: "fo-sop", template: "fo-sop" };

/**
 * Compte Comptable d'essai (persona « finance » de la page de connexion). Il vit dans la base démo comme les autres :
 * Finance › Équipe et accès peut changer ses pages ou couper son accès, et on le voit aussitôt en se connectant avec lui.
 */
const DEMO_ACCOUNTANT_ID = "00000000-0000-4000-8000-0000000000f1";
const demoAccountant = (): Profile => ({
  id: DEMO_ACCOUNTANT_ID, role: "finance", client_id: null, display_name: "Comptable (essai)", email: "comptable@demo.invalid", avatar_url: null, title: null,
  permissions: [...FINANCE_DEFAULT_MODULES], disabled_at: null, invited_by: seed.DEMO_IDS.ibra, created_at: new Date(Date.now() - 20 * 86_400_000).toISOString(),
});

const g = globalThis as unknown as { __iconflowDemoDb?: DB };
function db(): DB {
  if (!g.__iconflowDemoDb) {
    g.__iconflowDemoDb = {
      profiles: [...structuredClone(seed.demoProfiles), demoAccountant()], clients: structuredClone(seed.demoClients), management: structuredClone(seed.demoManagement),
      contacts: structuredClone(seed.demoContacts), briefs: structuredClone(seed.demoBriefs), livrables: structuredClone(seed.demoLivrables),
      comments: structuredClone(seed.demoComments), validations: structuredClone(seed.demoValidations), avatars: structuredClone(seed.demoAvatars),
      dossiers: structuredClone(seed.demoDossiers), brainEntries: structuredClone(seed.demoBrainEntries), knowledge: structuredClone(seed.demoKnowledge),
      tasks: structuredClone(seed.demoTasks), documents: structuredClone(seed.demoDocuments), files: structuredClone(seed.demoFiles),
      invoices: structuredClone(seed.demoInvoices), messages: structuredClone(seed.demoMessages), activity: structuredClone(seed.demoActivity),
      events: structuredClone(seed.demoEvents), metrics: structuredClone(seed.demoMetrics), payments: [], numbering: {},
      stages: structuredClone(DEFAULT_STAGES), folders: structuredClone(DEMO_FOLDERS), integrations: [], brainImports: [], shareLinks: [], iaPlans: [],
      // Un concept par brief existant (son contenu), plus un second sur le premier brief pour montrer le volet.
      concepts: seed.demoBriefs.flatMap((b) => {
        const review = { status: "a_valider" as const, decided_by: null, decided_at: null, review_comment: null, history: [] };
        const first: BriefConcept = { id: `bc-${b.id}-1`, brief_id: b.id, title: "Concept 1", position: 0, content: structuredClone(b.content), ...review, created_at: b.created_at, updated_at: b.updated_at };
        if (b.id !== "b-01") return [first];
        const second: BriefConcept = { id: `bc-${b.id}-2`, brief_id: b.id, title: "Concept 2 · Avant/Après", position: 1, ...review, created_at: b.created_at, updated_at: b.updated_at,
          content: { concept: "Avant/après 30 jours filmé au téléphone, voix off sincère.", transcription: { hooks: ["Regarde mes cils il y a 30 jours… et aujourd'hui.", "J'ai testé 6 semaines sans retouche."], corps: "Comparatif en split screen, zoom sur la tenue, mention du rendez-vous unique.", ctas: ["Réserve ton créneau", "Le lien est dans la bio"] }, acting: "Naturel, face cam, lumière du jour." } };
        return [first, second];
      }),
    };
    g.__iconflowDemoDb.documents.forEach((d) => { if (!d.folder_id && FOLDER_BY_KIND[d.kind]) d.folder_id = FOLDER_BY_KIND[d.kind]; });
  }
  return g.__iconflowDemoDb;
}

export function resetDemoDb() { g.__iconflowDemoDb = undefined; }

/** Profil de la base démo vivante (lecture seule), pour les vérifications de l'espace Marketing sans base. */
export function demoProfileById(id: string): Readonly<Profile> | null { return db().profiles.find((p) => p.id === id) ?? null; }
/**
 * Rôle d'appel d'un compte agence, en démo : posé sur le profil vivant, que la session et les écrans relisent.
 * Ne touche ni au rôle, ni aux droits. Les règles (qui peut, pour qui) sont vérifiées par l'appelant.
 */
export function setDemoCallerRole(id: string, role: "setter" | "closer" | null): void {
  const p = db().profiles.find((x) => x.id === id);
  if (!p || p.role !== "agency") throw new StoreError("target_not_found");
  p.marketing_role = role;
}

/** Accès d'IconFlow Finance à la base démo vivante : mêmes factures, mêmes clients et mêmes comptes que Studio. À relire à chaque appel. */
export function demoFinanceTables() { const d = db(); return { invoices: d.invoices, clients: d.clients, profiles: d.profiles, payments: d.payments, numbering: d.numbering, activity: d.activity }; }
/** Même effet que les déclencheurs de la base (0030) : numéro définitif à l'émission, « payée » tenue par les paiements et les avoirs. */
export function demoPatchInvoice(i: Invoice, patch: Patch<Invoice>): Invoice {
  const status = patch.status ?? i.status;
  Object.assign(i, patch, { updated_at: now() });
  if (status !== "payee") { i.paid_from_payments = false; i.paid_at = null; }
  i.number = numberFor(i, status, db().invoices.map((x) => x.number), db().numbering);
  if (i.type === "avoir" && i.origin_id) demoSyncInvoice(i.origin_id);
  return i;
}
export function demoSyncInvoice(id: string): void {
  const d = db(), i = d.invoices.find((x) => x.id === id), patch = i ? paidPatch(i, d.payments, d.invoices) : null;
  if (i && patch) Object.assign(i, patch, { updated_at: now() });
}

const now = () => new Date().toISOString();
const byDateDesc = <T extends { created_at: string }>(a: T, b: T) => b.created_at.localeCompare(a.created_at);

export function demoSession(persona: string): Session | null {
  // Lit le profil dans la base démo vivante (et non la graine) pour refléter nom, fonction, photo et droits.
  // persona : "agency" | "client" | "finance" (comptable) | "member:<id>" (aperçu du studio avec les droits d'un membre).
  const sales = /^marketing:(setter|closer|media_buyer)$/.exec(persona);
  if (sales) {
    const role = sales[1] as "setter" | "closer" | "media_buyer";
    const label = role === "setter" ? "Setter" : role === "closer" ? "Closer" : "Media buyer";
    return { user: { id: `demo-${role}`, email: `${role}@demo.invalid` }, demo: true,
      profile: { id: `demo-${role}`, role: "marketing", client_id: null, display_name: `${label} (essai)`, email: `${role}@demo.invalid`, avatar_url: null, title: label, permissions: [...SALES_ROLE_MODULES[role]], disabled_at: null, invited_by: null, marketing_role: role, created_at: new Date(0).toISOString() } };
  }
  const id = persona === "agency" ? seed.DEMO_IDS.ibra : persona === "client" ? seed.DEMO_IDS.clientUser : persona === "finance" ? DEMO_ACCOUNTANT_ID : persona.startsWith("member:") ? persona.slice(7) : null;
  if (!id) return null;
  const profile = db().profiles.find((p) => p.id === id);
  if (!profile || profile.disabled_at) return null;
  return { user: { id: profile.id, email: profile.email ?? "" }, profile, demo: true };
}

export class DemoStore implements DataStore {
  /** `options.via` est ajouté au journal d'activité (ex. « via le cockpit (API) »). */
  constructor(public readonly session: Session, private readonly options: { via?: string } = {}) {}
  private get isAgency() { return this.session.profile.role === "agency"; }
  private get myClient() { return this.session.profile.client_id; }
  private agencyOnly() { if (!this.isAgency) throw new StoreError("not_an_agency"); }
  private scope(clientId: string | null | undefined) {
    if (!this.isAgency && clientId !== this.myClient) throw new StoreError("wrong_client");
  }
  private visible<T extends { client_id: string | null }>(rows: T[], clientId?: string | null) {
    const base = this.isAgency ? rows : rows.filter((r) => r.client_id === this.myClient);
    return clientId === undefined ? base : base.filter((r) => r.client_id === clientId);
  }
  private async log(kind: Activity["kind"], summary: string, client_id: string | null = null, entity_id: string | null = null) {
    db().activity.unshift({ id: uid("ac"), kind, actor_id: this.session.user.id, client_id, entity_id, summary: this.options.via ? `${summary} · ${this.options.via}` : summary, created_at: now() });
  }

  // People
  async profiles() { return this.isAgency ? db().profiles : db().profiles.filter((p) => p.id === this.session.user.id); }
  async profile(id: string) { const p = db().profiles.find((x) => x.id === id) ?? null; if (!p) return null; if (!this.isAgency && p.id !== this.session.user.id) return null; return p; }
  async inviteMember(input: Parameters<DataStore["inviteMember"]>[0]) {
    this.agencyOnly();
    const email = input.email.trim().toLowerCase();
    const held = db().profiles.find((p) => p.email?.toLowerCase() === email), app = held && accountApp(held);
    if (held) throw new StoreError(app && app !== "Studio" ? `${takenIn(app, null)} ${ONE_APP}` : "email_taken");
    if (input.role === "client" && !input.client_id) throw new StoreError("Choisis l'espace client à rattacher.");
    const p: Profile = { id: uid("usr"), role: input.role, client_id: input.role === "client" ? input.client_id ?? null : null, display_name: input.full_name.trim() || email, email, avatar_url: null, title: input.title ?? null, permissions: input.role === "agency" ? (input.permissions ? input.permissions.filter((k) => !isMarketingModule(k as ModuleKey)) : null) : null, disabled_at: null, invited_by: this.session.user.id, created_at: now() };
    db().profiles.push(p);
    await this.log("note", `${p.display_name} invité${input.role === "client" ? " (compte client)" : " dans l'équipe"}`, p.client_id, p.id);
    return p;
  }
  async updateMemberAccess(id: string, patch: Parameters<DataStore["updateMemberAccess"]>[1]) {
    this.agencyOnly();
    if (id === this.session.user.id && (patch.permissions !== undefined || patch.disabled !== undefined)) throw new StoreError("cannot_edit_self");
    const p = db().profiles.find((x) => x.id === id); if (!p) throw new StoreError("target_not_found");
    if (p.role === "agency" && p.permissions === null && this.session.profile.permissions !== null) throw new StoreError("admin_target");
    // Il reste toujours un administrateur à accès complet actif (même règle que le trigger SQL).
    const demotes = p.role === "agency" && p.permissions === null && !p.disabled_at && (patch.disabled === true || (patch.permissions !== undefined && patch.permissions !== null));
    if (demotes && !db().profiles.some((x) => x.id !== p.id && x.role === "agency" && x.permissions === null && !x.disabled_at)) throw new StoreError("last_admin");
    if (patch.permissions !== undefined) { p.permissions = p.role === "agency" ? patch.permissions : null; if (p.role === "agency") await this.log("note", `${p.display_name} : droits modifiés`, null, p.id); }
    if (patch.title !== undefined) p.title = patch.title;
    if (patch.client_id !== undefined && p.role === "client") p.client_id = patch.client_id;
    if (patch.disabled !== undefined) { p.disabled_at = patch.disabled ? now() : null; await this.log("note", `${p.display_name} : accès ${patch.disabled ? "retiré" : "rétabli"}`, p.client_id, p.id); }
    return p;
  }
  async resendInvite(id: string) {
    this.agencyOnly();
    const p = db().profiles.find((x) => x.id === id); if (!p) throw new StoreError("target_not_found");
    if (p.disabled_at) throw new StoreError("account_disabled");
    await this.log("note", `${p.display_name} : lien de connexion renvoyé`, p.client_id, p.id);
  }
  async deleteMember(id: string): Promise<void> {
    this.agencyOnly();
    if (id === this.session.user.id) throw new StoreError("cannot_edit_self");
    if (!(this.session.profile.role === "agency" && this.session.profile.permissions === null)) throw new StoreError("admin_only");
    const p = db().profiles.find((x) => x.id === id); if (!p) throw new StoreError("target_not_found");
    const me = this.session.user.id;
    // Réattribue ce qu'il a écrit (messages, journal), annule les autres références, puis retire le profil.
    db().messages.forEach((m) => { if (m.author_id === id) m.author_id = me; });
    db().activity.forEach((a) => { if (a.actor_id === id) a.actor_id = me; });
    db().validations.forEach((v) => { if (v.decided_by === id) v.decided_by = null; });
    db().briefs.forEach((bk) => { if (bk.validated_by === id) bk.validated_by = null; });
    db().tasks.forEach((t) => { if (t.assignee_id === id) t.assignee_id = null; if (t.created_by === id) t.created_by = null; });
    db().clients.forEach((c) => { if (c.owner_id === id) c.owner_id = null; });
    db().files.forEach((f) => { if (f.uploaded_by === id) f.uploaded_by = null; });
    db().shareLinks.forEach((s) => { if (s.created_by === id) s.created_by = null; if (s.revoked_by === id) s.revoked_by = null; });
    db().profiles.forEach((x) => { if (x.invited_by === id) x.invited_by = null; });
    const name = p.display_name ?? p.email;
    db().profiles = db().profiles.filter((x) => x.id !== id);
    await this.log("note", `${name} : compte supprimé définitivement`, null, null);
  }
  async updateProfile(patch: Patch<Profile>) {
    const p = db().profiles.find((x) => x.id === this.session.user.id)!;
    Object.assign(p, { display_name: patch.display_name ?? p.display_name, title: patch.title !== undefined ? patch.title : p.title, avatar_url: patch.avatar_url !== undefined ? patch.avatar_url : p.avatar_url });
    return p;
  }

  // Clients
  async clients(opts?: { includeArchived?: boolean }) {
    const rows = this.isAgency ? db().clients : db().clients.filter((c) => c.id === this.myClient);
    return rows.filter((c) => opts?.includeArchived || c.status !== "archived").sort((a, b) => a.name.localeCompare(b.name));
  }
  async client(id: string) { this.scope(id); return db().clients.find((c) => c.id === id) ?? null; }
  async createClient(input: Parameters<DataStore["createClient"]>[0]) {
    this.agencyOnly();
    const slug = slugify(input.slug ?? input.name);
    if (!slug) throw new StoreError("Le nom doit contenir au moins une lettre ou un chiffre.");
    if (db().clients.some((c) => c.slug === slug)) throw new StoreError("23505");
    const c: Client = {
      id: uid("cl"), name: input.name.trim(), slug, status: "onboarding", current_step: 1, sector: input.sector ?? null, contact_email: input.contact_email ?? null,
      created_at: now(), website: input.website ?? null, logo_url: null, segment: input.segment ?? "ecommerce", monthly_budget: input.monthly_budget ?? 0,
      retainer: input.retainer ?? 0, performance_fee_pct: input.performance_fee_pct ?? 0, health: "bon", tags: [], city: input.city ?? null,
      owner_id: this.session.user.id, archived_at: null, updated_at: now(), dashboard_url: null,
    };
    db().clients.push(c);
    const firstStage = [...db().stages].sort((a, b) => a.position - b.position)[0]?.key ?? "onboarding";
    db().management.push({ client_id: c.id, stage: firstStage, notes: "", revision: 0, updated_at: now(), updated_by: this.session.user.id });
    await this.log("client.stage", `${c.name} créé · onboarding`, c.id);
    return c;
  }
  async updateClient(id: string, patch: Patch<Client>) {
    this.agencyOnly();
    const c = db().clients.find((x) => x.id === id); if (!c) throw new StoreError("client_not_available");
    Object.assign(c, patch, { updated_at: now() }); return c;
  }
  async archiveClient(id: string, archived: boolean) {
    this.agencyOnly();
    const c = db().clients.find((x) => x.id === id); if (!c) throw new StoreError("client_not_available");
    c.status = archived ? "archived" : "active"; c.archived_at = archived ? now() : null; c.updated_at = now();
    await this.log("client.stage", `${c.name} ${archived ? "archivé" : "restauré"}`, c.id);
    return c;
  }
  async management() { this.agencyOnly(); return db().management; }
  async saveManagement(clientId: string, stage: ManagementStage, notes: string, revision: number) {
    this.agencyOnly();
    if (notes.length > 20000) throw new StoreError("bad_notes");
    let m = db().management.find((x) => x.client_id === clientId);
    if (!m) { m = { client_id: clientId, stage: "onboarding", notes: "", revision: 0, updated_at: now(), updated_by: null }; db().management.push(m); }
    if (m.revision !== revision) throw new StoreError("stale_revision");
    if (!db().stages.some((s) => s.key === stage)) throw new StoreError("bad_stage");
    const changedStage = m.stage !== stage;
    Object.assign(m, { stage, notes, revision: m.revision + 1, updated_at: now(), updated_by: this.session.user.id });
    if (changedStage) await this.log("client.stage", `${db().clients.find((c) => c.id === clientId)?.name} → ${stageLabel(db().stages, stage)}`, clientId);
    return m;
  }
  async contacts(clientId: string) { this.scope(clientId); return db().contacts.filter((c) => c.client_id === clientId); }
  async contactEmails() { this.agencyOnly(); return db().contacts.flatMap((c) => (c.email ? [{ client_id: c.client_id, email: c.email }] : [])); }
  async upsertContact(input: Parameters<DataStore["upsertContact"]>[0]) {
    this.agencyOnly();
    if ("id" in input && input.id) { const c = db().contacts.find((x) => x.id === input.id)!; Object.assign(c, input); return c; }
    const c: Contact = { id: uid("ct"), created_at: now(), ...(input as Omit<Contact, "id" | "created_at">) };
    db().contacts.push(c); return c;
  }
  async deleteContact(id: string) { this.agencyOnly(); db().contacts = db().contacts.filter((c) => c.id !== id); }

  // Briefs
  async briefs(opts?: { clientId?: string; month?: string; includeArchived?: boolean }) {
    let rows = this.visible(db().briefs, opts?.clientId);
    if (!this.isAgency) rows = rows.filter((b) => b.status !== "redaction");
    if (opts?.month) rows = rows.filter((b) => b.month.startsWith(opts.month!));
    if (!opts?.includeArchived) rows = rows.filter((b) => b.status !== "archived");
    return rows.sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.created_at.localeCompare(b.created_at));
  }
  async brief(id: string) {
    const b = db().briefs.find((x) => x.id === id); if (!b) return null;
    this.scope(b.client_id); if (!this.isAgency && b.status === "redaction") return null; return b;
  }
  async createBrief(input: Parameters<DataStore["createBrief"]>[0]) {
    this.agencyOnly();
    const content = emptyBriefContent(input.kind);
    const siblings = db().briefs.filter((b) => b.client_id === input.client_id && b.month === input.month && b.kind === input.kind);
    const b: Brief = {
      id: uid("b"), client_id: input.client_id, month: input.month.length === 7 ? `${input.month}-01` : input.month, kind: input.kind, title: input.title.trim(),
      status: "redaction", content, source: "agence", validated_by: null, validated_at: null, created_at: now(), script_version: 1,
      submitted_content: null, position: siblings.length + 1, assignee_id: this.session.user.id, due_date: null, updated_at: now(),
      public_token: null, published_at: null,
    };
    db().briefs.push(b);
    db().concepts.push({ id: uid("bc"), brief_id: b.id, title: "Concept 1", position: 0, content: structuredClone(content), status: "a_valider", decided_by: null, decided_at: null, review_comment: null, history: [], created_at: now(), updated_at: now() });
    await this.log("brief.created", `Nouveau brief : ${b.title}`, b.client_id, b.id);
    return b;
  }
  async updateBrief(id: string, patch: Patch<Brief>) {
    this.agencyOnly();
    const b = db().briefs.find((x) => x.id === id); if (!b) throw new StoreError("brief_not_found");
    const contentChanged = patch.content !== undefined && JSON.stringify(patch.content) !== JSON.stringify(b.content);
    Object.assign(b, patch, { updated_at: now() });
    // Toute modification de contenu d'un brief soumis le remet en rédaction (règle legacy).
    if (contentChanged && b.status !== "redaction" && b.status !== "archived") { b.status = "redaction"; b.validated_by = null; b.validated_at = null; }
    return b;
  }
  async transitionBrief(id: string, next: BriefStatus) {
    this.agencyOnly();
    const b = db().briefs.find((x) => x.id === id); if (!b) throw new StoreError("brief_not_found");
    if (next === "archived") { b.status = "archived"; await this.log("brief.status", `${b.title} → corbeille`, b.client_id, b.id); return b; }
    if (next === "redaction") { b.status = "redaction"; b.validated_by = null; b.validated_at = null; return b; }
    const expected = briefTransition("agency", b);
    if (expected !== next) throw new StoreError(`wrong_state:${b.status}`);
    if (next !== "attente_ibra") {
      db().validations.push({ id: uid("v"), client_id: b.client_id, item_kind: "script", brief_id: b.id, item_ref: `script-v${b.script_version}`, decision: "valide", comment: null, decided_by: this.session.user.id, created_at: now() });
      b.validated_by = this.session.user.id; b.validated_at = now();
    }
    b.status = next; b.updated_at = now();
    await this.log("brief.status", `${b.title} → ${BRIEF_STATUS[next]}`, b.client_id, b.id);
    return b;
  }
  async clientDecideScript(id: string, decision: "valide" | "correction", comment: string | null = null) {
    if (this.isAgency) throw new StoreError("not_a_client");
    const b = db().briefs.find((x) => x.id === id); if (!b) throw new StoreError("brief_not_found");
    if (b.client_id !== this.myClient) throw new StoreError("wrong_client");
    if (b.kind === "statique") throw new StoreError("static_brief_ibra_only");
    if (b.status !== "attente_client") throw new StoreError(`wrong_state:${b.status}`);
    const ref = `script-v${b.script_version}`;
    if (db().validations.some((v) => v.brief_id === b.id && v.item_ref === ref && v.decided_by === this.session.user.id)) throw new StoreError("already_decided");
    db().validations.push({ id: uid("v"), client_id: b.client_id, item_kind: "script", brief_id: b.id, item_ref: ref, decision, comment, decided_by: this.session.user.id, created_at: now() });
    if (decision === "valide") { b.status = "valide"; b.validated_by = this.session.user.id; b.validated_at = now(); }
    else { b.status = "redaction"; b.validated_by = null; b.validated_at = null; b.script_version += 1; }
    await this.log("validation", `${b.title} : ${decision === "valide" ? "validé par le client" : "correction demandée"}`, b.client_id, b.id);
    return b;
  }
  async reorderBriefs(ids: string[]) { this.agencyOnly(); ids.forEach((id, i) => { const b = db().briefs.find((x) => x.id === id); if (b) b.position = i + 1; }); }
  async deleteBrief(id: string): Promise<void> {
    this.agencyOnly();
    const b = db().briefs.find((x) => x.id === id); if (!b) throw new StoreError("brief_not_found");
    if (b.status !== "archived") throw new StoreError("delete_archived_only");
    db().concepts = db().concepts.filter((c) => c.brief_id !== id);
    db().briefs = db().briefs.filter((x) => x.id !== id);
    await this.log("note", `Brief « ${b.title} » supprimé définitivement`, b.client_id, null);
  }
  async publishBrief(id: string): Promise<Brief> {
    this.agencyOnly();
    const b = db().briefs.find((x) => x.id === id); if (!b) throw new StoreError("brief_not_found");
    if (!b.public_token) {
      b.public_token = `demo${id}${Math.random().toString(36).slice(2, 10)}`.replace(/[^a-z0-9]/gi, ""); b.published_at = now();
      db().shareLinks.unshift({ id: uid("sl"), client_id: b.client_id, kind: "brief", entity_id: b.id, token: b.public_token, label: b.title, created_at: now(), created_by: this.session.user.id, revoked_at: null, revoked_by: null });
    }
    return b;
  }
  async unpublishBrief(id: string): Promise<Brief> {
    this.agencyOnly();
    const b = db().briefs.find((x) => x.id === id); if (!b) throw new StoreError("brief_not_found");
    b.public_token = null; b.published_at = null;
    db().shareLinks.filter((s) => s.kind === "brief" && s.entity_id === id && !s.revoked_at).forEach((s) => { s.revoked_at = now(); s.revoked_by = this.session.user.id; });
    return b;
  }
  async shareLinks(clientId: string): Promise<ShareLink[]> {
    this.agencyOnly();
    return db().shareLinks.filter((s) => s.client_id === clientId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async publishCasting(clientId: string): Promise<ShareLink> {
    this.agencyOnly();
    const active = db().shareLinks.find((s) => s.client_id === clientId && s.kind === "casting" && !s.revoked_at);
    if (active) return active;
    const c = db().clients.find((x) => x.id === clientId); if (!c) throw new StoreError("Client introuvable.");
    const link: ShareLink = { id: uid("sl"), client_id: clientId, kind: "casting", entity_id: null, token: `democast${Math.random().toString(36).slice(2, 12)}`.replace(/[^a-z0-9]/gi, ""), label: c.name, created_at: now(), created_by: this.session.user.id, revoked_at: null, revoked_by: null };
    db().shareLinks.unshift(link); return link;
  }
  async revokeShareLink(id: string): Promise<void> {
    this.agencyOnly();
    const link = db().shareLinks.find((s) => s.id === id); if (!link) throw new StoreError("Lien de partage introuvable.");
    if (link.revoked_at) return;
    if (link.kind === "brief" && link.entity_id) { const b = db().briefs.find((x) => x.id === link.entity_id); if (b) { b.public_token = null; b.published_at = null; } }
    link.revoked_at = now(); link.revoked_by = this.session.user.id;
  }
  async iaPlans(clientId?: string): Promise<IaPlan[]> {
    this.agencyOnly();
    return db().iaPlans.filter((p) => !clientId || p.client_id === clientId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async iaPlan(id: string): Promise<IaPlan | null> { this.agencyOnly(); return db().iaPlans.find((p) => p.id === id) ?? null; }
  async createIaPlan(input: { client_id: string; title: string }): Promise<IaPlan> {
    this.agencyOnly();
    const p: IaPlan = { id: uid("ia"), client_id: input.client_id, title: input.title.trim() || "Dossier", data: emptyIaPlanData(), public_token: null, created_at: now(), updated_at: now() };
    db().iaPlans.unshift(p); return p;
  }
  async updateIaPlan(id: string, patch: { title?: string; data?: IaPlanData }): Promise<IaPlan> {
    this.agencyOnly();
    const p = db().iaPlans.find((x) => x.id === id); if (!p) throw new StoreError("Dossier introuvable.");
    if (patch.title !== undefined) p.title = patch.title;
    if (patch.data !== undefined) p.data = patch.data;
    p.updated_at = now(); return p;
  }
  async deleteIaPlan(id: string): Promise<void> { this.agencyOnly(); db().iaPlans = db().iaPlans.filter((p) => p.id !== id); }
  async publishIaPlan(id: string): Promise<IaPlan> {
    this.agencyOnly();
    const p = db().iaPlans.find((x) => x.id === id); if (!p) throw new StoreError("Dossier introuvable.");
    if (!p.public_token) p.public_token = `demoia${Math.random().toString(36).slice(2, 12)}`.replace(/[^a-z0-9]/gi, "");
    return p;
  }
  async unpublishIaPlan(id: string): Promise<IaPlan> {
    this.agencyOnly();
    const p = db().iaPlans.find((x) => x.id === id); if (!p) throw new StoreError("Dossier introuvable.");
    p.public_token = null; return p;
  }

  // Livrables
  async livrables(opts?: { clientId?: string; month?: string }) {
    let rows = this.visible(db().livrables, opts?.clientId);
    if (opts?.month) rows = rows.filter((l) => l.month.startsWith(opts.month!));
    return rows.sort(byDateDesc);
  }
  async livrable(id: string) { const l = db().livrables.find((x) => x.id === id); if (!l) return null; this.scope(l.client_id); return l; }
  async createLivrable(input: Parameters<DataStore["createLivrable"]>[0]) {
    this.agencyOnly();
    const l: Livrable = { id: uid("l"), client_id: input.client_id, month: input.month.length === 7 ? `${input.month}-01` : input.month, kind: input.kind, title: input.title.trim(), file_url: input.file_url ?? null, duration_sec: input.duration_sec ?? null, status: "en_controle", created_at: now(), brief_id: input.brief_id ?? null, thumbnail_url: null, storage_path: null, updated_at: now(), items: input.items ?? [] };
    db().livrables.unshift(l);
    await this.log("livrable.created", `Livrable ajouté : ${l.title}`, l.client_id, l.id);
    return l;
  }
  async updateLivrable(id: string, patch: Patch<Livrable>) { this.agencyOnly(); const l = db().livrables.find((x) => x.id === id); if (!l) throw new StoreError("livrable_not_found"); Object.assign(l, patch, { updated_at: now() }); return l; }
  async deleteLivrable(id: string): Promise<void> {
    this.agencyOnly();
    const l = db().livrables.find((x) => x.id === id); if (!l) throw new StoreError("livrable_not_found");
    db().comments = db().comments.filter((c) => c.livrable_id !== id);
    db().validations = db().validations.filter((v) => v.item_ref !== id);
    db().tasks.forEach((t) => { if (t.livrable_id === id) t.livrable_id = null; });
    db().files.forEach((f) => { if (f.livrable_id === id) f.livrable_id = null; });
    db().metrics.forEach((m) => { if (m.livrable_id === id) m.livrable_id = null; });
    db().livrables = db().livrables.filter((x) => x.id !== id);
    await this.log("note", `Batch « ${l.title} » supprimé définitivement`, l.client_id, null);
  }
  async transitionLivrable(id: string, next: LivrableStatus, comment: string | null = null) {
    const l = db().livrables.find((x) => x.id === id); if (!l) throw new StoreError("livrable_not_found");
    this.scope(l.client_id);
    if (!allowedLivrableTransition(this.session.profile.role, l, next)) throw new StoreError(`wrong_state:${l.status}`);
    if (!this.isAgency) db().validations.push({ id: uid("v"), client_id: l.client_id, item_kind: l.kind === "rush" ? "rushs" : "crea", brief_id: null, item_ref: l.id, decision: next, comment, decided_by: this.session.user.id, created_at: now() });
    if (comment) db().comments.push({ id: uid("lc"), livrable_id: l.id, author: this.session.user.id, body: comment, created_at: now() });
    l.status = next; l.updated_at = now();
    await this.log(this.isAgency ? "livrable.status" : "validation", `${l.title} → ${LIVRABLE_STATUS[next]}`, l.client_id, l.id);
    return l;
  }
  async livrableComments(livrableId: string) { const l = await this.livrable(livrableId); if (!l) return []; return db().comments.filter((c) => c.livrable_id === livrableId).sort((a, b) => a.created_at.localeCompare(b.created_at)); }
  async addLivrableComment(livrableId: string, body: string) {
    const l = await this.livrable(livrableId); if (!l) throw new StoreError("livrable_not_found");
    const c: LivrableComment = { id: uid("lc"), livrable_id: livrableId, author: this.session.user.id, body: body.trim(), created_at: now() };
    db().comments.push(c); return c;
  }
  async validations(clientId?: string) { return this.visible(db().validations, clientId).sort(byDateDesc); }

  // Avatars
  async avatars(clientId: string) {
    this.scope(clientId);
    const cutoff = Date.now() - AVATAR_ARCHIVE_DAYS * 86400000;
    db().avatars = db().avatars.filter((a) => !(a.archived_at && Date.parse(a.archived_at) < cutoff)); // purge des archivés expirés
    return db().avatars.filter((a) => a.client_id === clientId).map(demoAvatar);
  }
  async createAvatar(input: Parameters<DataStore["createAvatar"]>[0]) { this.agencyOnly(); const a: Avatar = { id: uid("a"), client_id: input.client_id, name: input.name, preview_url: input.preview_url ?? null, chosen: false, archived_at: null, created_at: now() }; db().avatars.push(a); return demoAvatar(a); }
  async toggleAvatar(id: string) { const a = db().avatars.find((x) => x.id === id); if (!a) throw new StoreError("Avatar introuvable."); this.scope(a.client_id); a.chosen = !a.chosen; return demoAvatar(a); }
  async chooseAvatar(id: string) { const a = db().avatars.find((x) => x.id === id); if (!a) throw new StoreError("Avatar introuvable."); this.scope(a.client_id); a.chosen = true; a.archived_at = null; return demoAvatar(a); }
  async archiveAvatar(id: string) { const a = db().avatars.find((x) => x.id === id); if (!a) throw new StoreError("Avatar introuvable."); this.scope(a.client_id); a.archived_at = now(); a.chosen = false; return demoAvatar(a); }
  async restoreAvatar(id: string) { const a = db().avatars.find((x) => x.id === id); if (!a) throw new StoreError("Avatar introuvable."); this.scope(a.client_id); a.archived_at = null; return demoAvatar(a); }
  async deleteAvatar(id: string) { this.agencyOnly(); db().avatars = db().avatars.filter((a) => a.id !== id); }

  // Brain client
  async brandDossier(clientId: string) { this.scope(clientId); return db().dossiers.find((d) => d.client_id === clientId) ?? null; }
  async saveBrandDossier(clientId: string, data: BrandDossierData) {
    this.scope(clientId);
    let d = db().dossiers.find((x) => x.client_id === clientId);
    if (!d) { d = { client_id: clientId, data, updated_at: now(), updated_by: this.session.user.id }; db().dossiers.push(d); }
    else Object.assign(d, { data, updated_at: now(), updated_by: this.session.user.id });
    return d;
  }
  async brainEntries(clientId: string) { this.agencyOnly(); return db().brainEntries.filter((e) => e.client_id === clientId).sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.created_at.localeCompare(b.created_at)); }
  async createBrainEntry(input: Parameters<DataStore["createBrainEntry"]>[0]) {
    this.agencyOnly();
    const e: BrainEntry = { id: uid("be"), client_id: input.client_id, section: input.section, kind: input.kind, title: input.title, content: input.content, source_url: input.source_url ?? null, origin: input.origin ?? "manuel", import_id: input.import_id ?? null, position: input.position ?? null, created_at: now(), created_by: this.session.user.id };
    db().brainEntries.push(e); return e;
  }
  async updateBrainEntry(id: string, patch: Patch<BrainEntry>) { this.agencyOnly(); const e = db().brainEntries.find((x) => x.id === id); if (!e) throw new StoreError("Fiche introuvable."); Object.assign(e, patch); return e; }
  async deleteBrainEntry(id: string) { this.agencyOnly(); db().brainEntries = db().brainEntries.filter((e) => e.id !== id); }

  // Brain agence
  async knowledge() { this.agencyOnly(); return [...db().knowledge].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at)); }
  async createKnowledge(input: Parameters<DataStore["createKnowledge"]>[0]) {
    this.agencyOnly();
    const k: Knowledge = { id: uid("k"), title: input.title, category: input.category, body: input.body, tags: input.tags ?? [], segment: input.segment ?? "tous", score: input.score ?? null, uses: 0, pinned: input.pinned ?? false, author_id: this.session.user.id, created_at: now(), updated_at: now() };
    db().knowledge.unshift(k); return k;
  }
  async updateKnowledge(id: string, patch: Patch<Knowledge>) { this.agencyOnly(); const k = db().knowledge.find((x) => x.id === id); if (!k) throw new StoreError("Fiche introuvable."); Object.assign(k, patch, { updated_at: now() }); return k; }
  async deleteKnowledge(id: string) { this.agencyOnly(); db().knowledge = db().knowledge.filter((k) => k.id !== id); }

  // Tâches
  async tasks(opts?: { clientId?: string; assigneeId?: string }) {
    this.agencyOnly();
    return db().tasks.filter((t) => (!opts?.clientId || t.client_id === opts.clientId) && (!opts?.assigneeId || t.assignee_id === opts.assigneeId)).sort((a, b) => a.position - b.position);
  }
  async createTask(input: Parameters<DataStore["createTask"]>[0]) {
    this.agencyOnly();
    const status = input.status ?? "a_faire";
    const t: Task = { id: uid("t"), title: input.title.trim(), description: input.description ?? null, status, priority: input.priority ?? "normale", assignee_id: input.assignee_id ?? null, client_id: input.client_id ?? null, brief_id: input.brief_id ?? null, livrable_id: input.livrable_id ?? null, due_date: input.due_date ?? null, position: db().tasks.filter((x) => x.status === status).length, labels: input.labels ?? [], created_by: this.session.user.id, created_at: now(), updated_at: now() };
    db().tasks.push(t); return t;
  }
  async updateTask(id: string, patch: Patch<Task>) {
    this.agencyOnly();
    const t = db().tasks.find((x) => x.id === id); if (!t) throw new StoreError("Tâche introuvable.");
    const done = patch.status === "termine" && t.status !== "termine";
    Object.assign(t, patch, { updated_at: now() });
    if (done) await this.log("task.done", `${t.title} terminée`, t.client_id, t.id);
    return t;
  }
  async moveTask(id: string, status: TaskStatus, position: number) {
    this.agencyOnly();
    const t = db().tasks.find((x) => x.id === id); if (!t) throw new StoreError("Tâche introuvable.");
    const done = status === "termine" && t.status !== "termine";
    const column = db().tasks.filter((x) => x.status === status && x.id !== id).sort((a, b) => a.position - b.position);
    column.splice(Math.max(0, Math.min(position, column.length)), 0, t);
    column.forEach((x, i) => { x.position = i; });
    t.status = status; t.updated_at = now();
    if (done) await this.log("task.done", `${t.title} terminée`, t.client_id, t.id);
    return t;
  }
  async deleteTask(id: string) { this.agencyOnly(); db().tasks = db().tasks.filter((t) => t.id !== id); }

  // Documents
  async documents(opts?: { clientId?: string | null; includeArchived?: boolean }) {
    let rows = this.isAgency ? db().documents : db().documents.filter((d) => d.client_id === this.myClient && d.shared_with_client);
    if (opts?.clientId !== undefined) rows = rows.filter((d) => d.client_id === opts.clientId);
    if (!opts?.includeArchived) rows = rows.filter((d) => !d.archived_at);
    return rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }
  async document(id: string) {
    const d = db().documents.find((x) => x.id === id); if (!d) return null;
    if (!this.isAgency && (d.client_id !== this.myClient || !d.shared_with_client || d.archived_at)) return null; return d;
  }
  async createDocument(input: Parameters<DataStore["createDocument"]>[0]) {
    this.agencyOnly();
    const d: Document = { id: uid("d"), title: input.title ?? "Sans titre", icon: input.icon ?? "📄", kind: input.kind ?? "doc", content: input.content ?? "", client_id: input.client_id ?? null, shared_with_client: input.shared_with_client ?? false, author_id: this.session.user.id, parent_id: input.parent_id ?? null, folder_id: input.folder_id ?? null, archived_at: null, created_at: now(), updated_at: now() };
    db().documents.unshift(d); return d;
  }
  async updateDocument(id: string, patch: Patch<Document>) {
    this.agencyOnly();
    const d = db().documents.find((x) => x.id === id); if (!d) throw new StoreError("Document introuvable.");
    const shared = patch.shared_with_client && !d.shared_with_client;
    Object.assign(d, patch, { updated_at: now() });
    if (shared && d.client_id) await this.log("doc.shared", `${d.title} partagé avec le client`, d.client_id, d.id);
    return d;
  }
  async archiveDocument(id: string, archived: boolean) { this.agencyOnly(); const d = db().documents.find((x) => x.id === id); if (!d) throw new StoreError("Document introuvable."); d.archived_at = archived ? now() : null; return d; }

  // Fichiers
  async files(opts?: { clientId?: string | null; folder?: string }) {
    let rows = this.isAgency ? db().files : db().files.filter((f) => f.client_id === this.myClient && f.shared_with_client);
    if (opts?.clientId !== undefined) rows = rows.filter((f) => f.client_id === opts.clientId);
    if (opts?.folder) rows = rows.filter((f) => f.folder === opts.folder);
    return rows.sort(byDateDesc);
  }
  async registerFile(input: Parameters<DataStore["registerFile"]>[0]) {
    if (!this.isAgency && (input.client_id !== this.myClient || input.folder !== "Dépôt client")) throw new StoreError("wrong_client");
    const f: FileAsset = { id: uid("f"), created_at: now(), uploaded_by: this.session.user.id, ...input, shared_with_client: this.isAgency ? input.shared_with_client : true };
    db().files.unshift(f);
    await this.log("file.uploaded", `${f.name} déposé`, f.client_id, f.id);
    return f;
  }
  async updateFile(id: string, patch: Patch<FileAsset>) { this.agencyOnly(); const f = db().files.find((x) => x.id === id); if (!f) throw new StoreError("Fichier introuvable."); Object.assign(f, patch); return f; }
  async deleteFile(id: string) { this.agencyOnly(); db().files = db().files.filter((f) => f.id !== id); }
  async fileUrl() { return null; }

  // Facturation
  private get books() { return readsAllPieces(this.session.profile); }
  async invoices(opts?: { clientId?: string }) {
    let rows = this.books ? db().invoices.filter((i) => !opts?.clientId || i.client_id === opts.clientId) : this.visible(db().invoices as Array<Invoice & { client_id: string }>, opts?.clientId);
    if (!this.books) rows = rows.filter((i) => i.status !== "brouillon");
    return rows.sort((a, b) => b.issue_date.localeCompare(a.issue_date));
  }
  async invoice(id: string) { const i = db().invoices.find((x) => x.id === id); if (!i || this.books) return i ?? null; return i.client_id === this.myClient && i.status !== "brouillon" ? i : null; }
  async createInvoice(input: Parameters<DataStore["createInvoice"]>[0]) {
    this.agencyOnly();
    const lines = input.lines ?? [], refused = input.status && input.status !== "brouillon" ? issueError({ ...input, status: "brouillon", number: "", lines }) : null;
    if (refused) throw new StoreError(refused);
    const base = { type: input.type, client_id: input.client_id, status: "brouillon" as const, notes: null, issue_date: now().slice(0, 10), due_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) };
    const i: Invoice = { id: uid("i"), number: "", ...base, ...studioFields(input), lines, paid_at: null, created_by: this.session.user.id, created_at: now(), updated_at: now() };
    db().invoices.unshift(i); return demoPatchInvoice(i, {});
  }
  async updateInvoice(id: string, patch: Patch<Invoice>) {
    this.agencyOnly();
    const i = db().invoices.find((x) => x.id === id); if (!i) throw new StoreError("invoice_not_found");
    const before = { ...i }, values = invoiceChange(i, patch, { payments: this.paid(id), credits: db().invoices.some((c) => c.type === "avoir" && c.origin_id === id && c.status !== "annulee") });
    if (!values) return i;
    demoPatchInvoice(i, values);
    const event = statusEvent(before, i);
    if (event) await this.log(event.kind, event.summary, i.client_id, i.id);
    return i;
  }
  async deleteInvoice(id: string) {
    this.agencyOnly();
    const i = db().invoices.find((x) => x.id === id); if (!i) throw new StoreError("invoice_not_found");
    const refused = deleteError(i, this.paid(id)) ?? holeError(i, db().invoices.map((x) => x.number)); if (refused) throw new StoreError(refused);
    db().invoices = db().invoices.filter((x) => x.id !== id);
  }
  private paid(id: string) { return db().payments.some((p) => p.invoice_id === id); }
  async invoicePayments(opts?: { invoiceIds?: string[] }): Promise<InvoicePayment[]> {
    const mine = new Set((await this.invoices()).map((i) => i.id)), ids = opts?.invoiceIds;
    return db().payments.filter((p) => mine.has(p.invoice_id) && (!ids || ids.includes(p.invoice_id))).map((p) => (this.books ? p : { invoice_id: p.invoice_id, amount: p.amount, paid_on: p.paid_on }));
  }

  // Étapes du pipeline
  async stages() { return [...db().stages].sort((a, b) => a.position - b.position); }
  async saveStage(input: Parameters<DataStore["saveStage"]>[0]) {
    this.agencyOnly();
    const label = input.label.trim(); if (!label) throw new StoreError("bad_stage");
    if (input.key) { const s = db().stages.find((x) => x.key === input.key); if (!s) throw new StoreError("bad_stage"); Object.assign(s, { label, color: input.color ?? s.color }); return s; }
    const key = stageKeyFromLabel(label); if (db().stages.some((s) => s.key === key)) throw new StoreError("23505");
    const s: PipelineStage = { key, label, color: input.color ?? "neutral", position: db().stages.length }; db().stages.push(s); return s;
  }
  async reorderStages(keys: string[]) { this.agencyOnly(); keys.forEach((k, i) => { const s = db().stages.find((x) => x.key === k); if (s) s.position = i; }); }
  async deleteStage(key: string, replacement: string) {
    this.agencyOnly();
    if (key === replacement || !db().stages.some((s) => s.key === replacement)) throw new StoreError("bad_stage");
    if (db().stages.length <= 1) throw new StoreError("last_stage");
    db().management.forEach((m) => { if (m.stage === key) Object.assign(m, { stage: replacement, revision: m.revision + 1, updated_at: now(), updated_by: this.session.user.id }); });
    db().stages = db().stages.filter((s) => s.key !== key);
  }
  private adminOnly() { this.agencyOnly(); if (this.session.profile.permissions !== null) throw new StoreError("admin_only"); }
  async deleteClient(id: string) {
    this.adminOnly();
    const d = db(); const c = d.clients.find((x) => x.id === id); if (!c) throw new StoreError("client_not_available");
    const briefIds = new Set(d.briefs.filter((b) => b.client_id === id).map((b) => b.id));
    const livIds = new Set(d.livrables.filter((l) => l.client_id === id).map((l) => l.id));
    d.comments = d.comments.filter((x) => !livIds.has(x.livrable_id));
    d.validations = d.validations.filter((x) => x.client_id !== id);
    d.metrics = d.metrics.filter((x) => x.client_id !== id);
    d.files = d.files.filter((x) => x.client_id !== id);
    d.tasks = d.tasks.filter((x) => x.client_id !== id);
    d.livrables = d.livrables.filter((x) => x.client_id !== id);
    d.concepts = d.concepts.filter((x) => !briefIds.has(x.brief_id));
    d.briefs = d.briefs.filter((x) => x.client_id !== id);
    d.avatars = d.avatars.filter((x) => x.client_id !== id);
    d.dossiers = d.dossiers.filter((x) => x.client_id !== id);
    d.brainEntries = d.brainEntries.filter((x) => x.client_id !== id);
    d.brainImports = d.brainImports.filter((x) => x.client_id !== id);
    d.management = d.management.filter((x) => x.client_id !== id);
    d.contacts = d.contacts.filter((x) => x.client_id !== id);
    d.documents = d.documents.filter((x) => x.client_id !== id);
    d.folders = d.folders.filter((x) => x.client_id !== id);
    // Comme en base (invoices_keep_number) : les numéros des pièces supprimées avec leur client ne resservent pas.
    for (const i of d.invoices) { const n = i.client_id === id ? numberParts(i.number) : null; if (n) { const years = (d.numbering[i.type] ??= {}); years[n.year] = Math.max(years[n.year] ?? 1, n.rank + 1); } }
    d.invoices = d.invoices.filter((x) => x.client_id !== id);
    d.payments = d.payments.filter((p) => d.invoices.some((i) => i.id === p.invoice_id));
    d.messages = d.messages.filter((x) => x.client_id !== id);
    d.events = d.events.filter((x) => x.client_id !== id);
    d.integrations = d.integrations.filter((x) => x.client_id !== id);
    d.activity.forEach((a) => { if (a.client_id === id) a.client_id = null; });
    d.profiles.forEach((p) => { if (p.client_id === id) { p.client_id = null; p.disabled_at = p.disabled_at ?? now(); } });
    d.clients = d.clients.filter((x) => x.id !== id);
    await this.log("note", `${c.name} supprimé définitivement`);
  }

  // Concepts d'un brief
  async concepts(briefId: string) { const b = await this.brief(briefId); if (!b) return []; return db().concepts.filter((c) => c.brief_id === briefId).sort((a, b) => a.position - b.position); }
  async conceptCounts(briefIds: string[]) {
    const wanted = new Set(briefIds); const counts: Record<string, number> = {};
    for (const c of db().concepts) if (wanted.has(c.brief_id)) counts[c.brief_id] = (counts[c.brief_id] ?? 0) + 1;
    return counts;
  }
  async createConcept(briefId: string, input?: { title?: string; content?: Record<string, unknown> }) {
    this.agencyOnly();
    const b = db().briefs.find((x) => x.id === briefId); if (!b) throw new StoreError("brief_not_found");
    const n = db().concepts.filter((c) => c.brief_id === briefId).length;
    const c: BriefConcept = { id: uid("bc"), brief_id: briefId, title: input?.title?.trim() || `Concept ${n + 1}`, position: n, content: input?.content ?? emptyBriefContent(b.kind), status: "a_valider", decided_by: null, decided_at: null, review_comment: null, history: [], created_at: now(), updated_at: now() };
    db().concepts.push(c); b.updated_at = now(); return c;
  }
  async updateConcept(id: string, patch: { title?: string; content?: Record<string, unknown> }) {
    this.agencyOnly();
    const c = db().concepts.find((x) => x.id === id); if (!c) throw new StoreError("Concept introuvable.");
    if (patch.title !== undefined) c.title = patch.title.trim() || c.title;
    if (patch.content !== undefined) {
      c.content = patch.content;
      // Contenu modifié → le concept repasse « à valider » (comme le trigger en base).
      c.status = "a_valider"; c.decided_by = null; c.decided_at = null;
      // Toute modification d'un brief soumis le remet en rédaction (règle legacy).
      const b = db().briefs.find((x) => x.id === c.brief_id);
      if (b && b.status !== "redaction" && b.status !== "archived") { b.status = "redaction"; b.validated_by = null; b.validated_at = null; }
      if (b) b.updated_at = now();
    }
    c.updated_at = now(); return c;
  }
  async clientDecideConcept(conceptId: string, decision: "valide" | "correction", comment: string | null = null): Promise<BriefConcept> {
    if (this.isAgency) throw new StoreError("not_a_client");
    const c = db().concepts.find((x) => x.id === conceptId); if (!c) throw new StoreError("concept_not_found");
    const b = db().briefs.find((x) => x.id === c.brief_id); if (!b) throw new StoreError("brief_not_found");
    if (b.client_id !== this.myClient) throw new StoreError("wrong_client");
    if (b.kind === "statique") throw new StoreError("static_brief_ibra_only");
    if (b.status !== "attente_client") throw new StoreError(`wrong_state:${b.status}`);
    c.status = decision; c.decided_by = this.session.user.id; c.decided_at = now(); c.review_comment = decision === "correction" ? comment : null; c.updated_at = now();
    const ref = `script-v${b.script_version} · ${c.title}`;
    db().validations.push({ id: uid("v"), client_id: b.client_id, item_kind: "script", brief_id: b.id, concept_id: c.id, item_ref: ref, decision, comment, decided_by: this.session.user.id, created_at: now() });
    const remaining = db().concepts.filter((x) => x.brief_id === b.id && x.status !== "valide").length;
    if (decision === "valide" && remaining === 0) { b.status = "valide"; b.validated_by = this.session.user.id; b.validated_at = now(); await this.log("validation", `${b.title} : tous les scripts validés`, b.client_id, b.id); }
    else await this.log("validation", `${c.title} : ${decision === "valide" ? "validé par le client" : "correction demandée"}`, b.client_id, b.id);
    return c;
  }
  async clientEditConcept(conceptId: string, input: { title?: string; content: Record<string, unknown> }): Promise<BriefConcept> {
    if (this.isAgency) throw new StoreError("not_a_client");
    const c = db().concepts.find((x) => x.id === conceptId); if (!c) throw new StoreError("concept_not_found");
    const b = db().briefs.find((x) => x.id === c.brief_id); if (!b) throw new StoreError("brief_not_found");
    if (b.client_id !== this.myClient) throw new StoreError("wrong_client");
    if (b.kind === "statique") throw new StoreError("static_brief_ibra_only");
    if (b.status !== "attente_client") throw new StoreError(`wrong_state:${b.status}`);
    c.history = [...(c.history ?? []), { at: now(), by: this.session.user.id, by_role: "client", title: c.title, content: c.content }];
    c.content = input.content; if (input.title?.trim()) c.title = input.title.trim();
    c.status = "a_valider"; c.decided_by = null; c.decided_at = null; c.updated_at = now();
    await this.log("note", `${c.title} : modifié par le client`, b.client_id, b.id);
    return c;
  }
  async reorderConcepts(briefId: string, ids: string[]) { this.agencyOnly(); ids.forEach((id, i) => { const c = db().concepts.find((x) => x.id === id && x.brief_id === briefId); if (c) c.position = i; }); }
  async deleteConcept(id: string) {
    this.agencyOnly();
    const c = db().concepts.find((x) => x.id === id); if (!c) return;
    if (db().concepts.filter((x) => x.brief_id === c.brief_id).length <= 1) throw new StoreError("last_concept");
    db().concepts = db().concepts.filter((x) => x.id !== id);
  }

  // Bibliothèque : dossiers
  async folders() { this.agencyOnly(); return [...db().folders].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)); }
  async createFolder(input: Parameters<DataStore["createFolder"]>[0]) {
    this.agencyOnly();
    const name = input.name.trim(); if (!name) throw new StoreError("Indique un nom de dossier.");
    const parent = input.parent_id ?? null;
    const f: DocumentFolder = { id: uid("fo"), name, parent_id: parent, client_id: input.client_id ?? null, position: db().folders.filter((x) => x.parent_id === parent).length, created_by: this.session.user.id, created_at: now() };
    db().folders.push(f); return f;
  }
  async updateFolder(id: string, patch: Parameters<DataStore["updateFolder"]>[1]) {
    this.agencyOnly();
    const f = db().folders.find((x) => x.id === id); if (!f) throw new StoreError("Dossier introuvable.");
    if (patch.parent_id !== undefined) {
      let p = patch.parent_id; const seen = new Set<string>();
      while (p) { if (p === id) throw new StoreError("Un dossier ne peut pas être déplacé dans lui-même."); if (seen.has(p)) break; seen.add(p); p = db().folders.find((x) => x.id === p)?.parent_id ?? null; }
    }
    if (patch.name !== undefined) { const name = patch.name.trim(); if (!name) throw new StoreError("Indique un nom de dossier."); f.name = name; }
    if (patch.parent_id !== undefined) f.parent_id = patch.parent_id;
    if (patch.position !== undefined) f.position = patch.position;
    return f;
  }
  async deleteFolder(id: string) {
    this.agencyOnly();
    const ids = new Set<string>(); const collect = (fid: string) => { ids.add(fid); db().folders.filter((x) => x.parent_id === fid).forEach((x) => collect(x.id)); }; collect(id);
    db().documents.forEach((d) => { if (d.folder_id && ids.has(d.folder_id)) d.folder_id = null; });
    db().folders = db().folders.filter((x) => !ids.has(x.id));
  }

  // Intégrations (administrateurs)
  async integrations(clientId?: string) { this.adminOnly(); return db().integrations.filter((i) => !clientId || i.client_id === clientId).map(publicIntegration); }
  async saveIntegration(input: Parameters<DataStore["saveIntegration"]>[0]) {
    this.adminOnly();
    const existing = db().integrations.find((i) => i.client_id === input.client_id && i.provider === input.provider);
    if (existing) { Object.assign(existing, { account_id: input.account_id, account_name: input.account_name ?? null, access_token: input.access_token, token_expires_at: input.token_expires_at ?? null, scopes: input.scopes ?? [], updated_at: now(), last_error: null }); return publicIntegration(existing); }
    const i: StoredIntegration = { id: uid("int"), client_id: input.client_id, provider: input.provider, account_id: input.account_id, account_name: input.account_name ?? null, access_token: input.access_token, token_expires_at: input.token_expires_at ?? null, scopes: input.scopes ?? [], connected_by: this.session.user.id, created_at: now(), updated_at: now(), last_sync_at: null, last_error: null };
    db().integrations.push(i); return publicIntegration(i);
  }
  async integrationToken(id: string) { this.adminOnly(); return db().integrations.find((i) => i.id === id)?.access_token ?? null; }
  async updateIntegration(id: string, patch: Parameters<DataStore["updateIntegration"]>[1]) { this.adminOnly(); const i = db().integrations.find((x) => x.id === id); if (!i) throw new StoreError("Intégration introuvable."); Object.assign(i, patch, { updated_at: now() }); return publicIntegration(i); }
  async deleteIntegration(id: string) { this.adminOnly(); db().integrations = db().integrations.filter((i) => i.id !== id); }

  // Imports Brain
  async brainImports(clientId: string) { this.agencyOnly(); return db().brainImports.filter((i) => i.client_id === clientId).sort(byDateDesc); }
  async createBrainImport(input: Parameters<DataStore["createBrainImport"]>[0]) {
    this.agencyOnly();
    const i: BrainImport = { id: uid("bi"), client_id: input.client_id, url: input.url, status: input.status, pages_lues: input.pages_lues ?? null, tokens_in: null, tokens_out: null, cost_usd: null, worst_case_usd: null, created_by: this.session.user.id, created_at: now() };
    db().brainImports.unshift(i); return i;
  }
  async updateBrainImport(id: string, patch: Parameters<DataStore["updateBrainImport"]>[1]) { this.agencyOnly(); const i = db().brainImports.find((x) => x.id === id); if (!i) throw new StoreError("Import introuvable."); Object.assign(i, patch); return i; }

  // Messages, activité, planning, métriques
  async messages(clientId: string, limit = 200) { this.scope(clientId); return db().messages.filter((m) => m.client_id === clientId).sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-limit); }
  async sendMessage(clientId: string, body: string) {
    this.scope(clientId);
    const m: Message = { id: uid("m"), client_id: clientId, author_id: this.session.user.id, body: body.trim(), created_at: now() };
    db().messages.push(m);
    await this.log("message", `Nouveau message de ${this.session.profile.display_name}`, clientId, m.id);
    return m;
  }
  async shellCounts(): Promise<ShellCounts> {
    const today = new Date().toISOString().slice(0, 10);
    if (!this.isAgency) {
      const briefs = db().briefs.filter((b) => b.client_id === this.myClient && b.status === "attente_client" && b.kind === "video").length;
      const livrables = db().livrables.filter((l) => l.client_id === this.myClient && l.status === "attente_client").length;
      return { briefs: 0, livrables: 0, taches: 0, factures: 0, validations: briefs + livrables };
    }
    return {
      briefs: db().briefs.filter((b) => b.status === "attente_ibra").length,
      livrables: db().livrables.filter((l) => l.status === "en_controle" || l.status === "correction").length,
      taches: db().tasks.filter((t) => t.status !== "termine" && !!t.due_date && t.due_date <= today).length,
      factures: lateInvoices(buildLedger(db().invoices, db().payments, dayOf(new Date()))).length,
      validations: 0,
    };
  }
  async activity(opts?: { clientId?: string; actorId?: string; limit?: number }) {
    let rows = this.visible(db().activity, opts?.clientId);
    if (!this.isAgency) rows = clientActivity(rows); // sans les événements internes à l'agence ni la mention du cockpit (API)
    if (opts?.actorId) rows = rows.filter((a) => a.actor_id === opts.actorId);
    return rows.sort(byDateDesc).slice(0, opts?.limit ?? 50);
  }
  async logActivity(input: Parameters<DataStore["logActivity"]>[0]) { await this.log(input.kind, input.summary, input.client_id ?? null, input.entity_id ?? null); }
  async events(opts?: { from?: string; to?: string; clientId?: string }) {
    let rows = this.isAgency ? db().events : db().events.filter((e) => e.client_id === this.myClient && e.kind !== "interne");
    if (opts?.clientId) rows = rows.filter((e) => e.client_id === opts.clientId);
    if (opts?.from) rows = rows.filter((e) => e.starts_at >= opts.from!);
    if (opts?.to) rows = rows.filter((e) => e.starts_at <= opts.to!);
    return rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  }
  async event(id: string) { return (await this.events()).find((e) => e.id === id) ?? null; }
  async createEvent(input: Parameters<DataStore["createEvent"]>[0]) { this.agencyOnly(); const e: CalendarEvent = { id: uid("e"), created_by: this.session.user.id, link: null, ...input }; db().events.push(e); return e; }
  async deleteEvent(id: string) { this.agencyOnly(); db().events = db().events.filter((e) => e.id !== id); }
  async metrics(opts?: { clientId?: string; from?: string; to?: string }) {
    let rows = this.visible(db().metrics, opts?.clientId);
    if (opts?.from) rows = rows.filter((m) => m.period_start >= opts.from!);
    if (opts?.to) rows = rows.filter((m) => m.period_start <= opts.to!);
    return rows.sort((a, b) => a.period_start.localeCompare(b.period_start));
  }
  async upsertMetric(input: Omit<Metric, "id">) {
    this.agencyOnly();
    const existing = db().metrics.find((m) => m.client_id === input.client_id && m.livrable_id === input.livrable_id && m.period_start === input.period_start);
    if (existing) { Object.assign(existing, input); return existing; }
    const m: Metric = { id: uid("mt"), ...input }; db().metrics.push(m); return m;
  }
}


/** Lecture publique d'un dossier IA par son jeton (mode démo, sans session). */
export function demoPublicIaPlan(token: string): { plan: IaPlan; client: { name: string; logo_url: string | null } | null } | null {
  if (!token) return null;
  const plan = db().iaPlans.find((p) => p.public_token === token);
  if (!plan) return null;
  const c = db().clients.find((x) => x.id === plan.client_id) ?? null;
  return { plan, client: c ? { name: c.name, logo_url: c.logo_url } : null };
}

export function demoPublicCasting(token: string): { client: { name: string; logo_url: string | null } | null; avatars: Avatar[] } | null {
  if (!token) return null;
  const link = db().shareLinks.find((s) => s.token === token && s.kind === "casting" && !s.revoked_at);
  if (!link) return null;
  const c = db().clients.find((x) => x.id === link.client_id) ?? null;
  const cutoff = Date.now() - AVATAR_ARCHIVE_DAYS * 86400000;
  db().avatars = db().avatars.filter((a) => !(a.archived_at && Date.parse(a.archived_at) < cutoff)); // purge des écartés expirés
  const avatars = db().avatars.filter((a) => a.client_id === link.client_id).sort((a, b) => a.created_at.localeCompare(b.created_at)).map(demoAvatar);
  return { client: c ? { name: c.name, logo_url: c.logo_url } : null, avatars };
}

/** Choix public d'un avatar (lien partagé, sans session, mode démo). */
export function demoPublicSetAvatar(token: string, avatarId: string, action: "choose" | "archive" | "restore"): { ok: true } | { ok: false; error: string } {
  const link = db().shareLinks.find((s) => s.token === token && s.kind === "casting" && !s.revoked_at);
  if (!link) return { ok: false, error: "Lien expiré ou révoqué." };
  const a = db().avatars.find((x) => x.id === avatarId && x.client_id === link.client_id);
  if (!a) return { ok: false, error: "Avatar introuvable." };
  if (action === "choose") { a.chosen = true; a.archived_at = null; }
  else if (action === "archive") { a.archived_at = now(); a.chosen = false; }
  else { a.archived_at = null; }
  return { ok: true };
}

export function demoPublicBrief(token: string): { brief: Brief; concepts: BriefConcept[]; client: { name: string; logo_url: string | null } | null } | null {
  if (!token) return null;
  const brief = db().briefs.find((b) => b.public_token === token && b.status !== "archived");
  if (!brief) return null;
  const concepts = db().concepts.filter((c) => c.brief_id === brief.id).sort((a, b) => a.position - b.position);
  const c = db().clients.find((x) => x.id === brief.client_id) ?? null;
  return { brief, concepts, client: c ? { name: c.name, logo_url: c.logo_url } : null };
}
