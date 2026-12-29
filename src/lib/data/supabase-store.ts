/**
 * SupabaseStore — implémentation production du DataStore.
 * La RLS Supabase reste l'autorité : chaque requête passe par la session utilisateur.
 * Les transitions métier passent par des RPC atomiques (legacy + v2).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient as createBareClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { monthRange } from "./month-range";
import { allPages } from "./pages";
import { APP_URL, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/env";
import { authUser, createdNow, forgetPassword } from "@/lib/auth/accounts";
import { confirmLink } from "@/lib/auth/confirm-link";
import { isMailerConfigured, sendEmail } from "@/lib/email/mailer";
import { clientInviteEmail, magicLinkEmail, teamInviteEmail } from "@/lib/email/templates";
import { accountApp, ONE_APP, takenIn } from "@/lib/marketing/invite-errors";
import { canManageAccount, hasFullAccess, isMarketingModule, sanitizePermissions, type ModuleKey } from "@/lib/permissions";
import { buildLedger, dayOf } from "@/lib/finance/calc";
import { deleteError, issueError } from "@/lib/finance/rules";
import { invoiceChange, lateInvoices, leavesIssued, statusEvent, studioFields } from "./invoices";
import { StoreError, type DataStore, type Patch, type Session, type ShellCounts } from "./store";
import type {
  Activity, Avatar, BrainEntry, BrainImport, BrandDossier, BrandDossierData, Brief, BriefConcept, BriefStatus, CalendarEvent, Client, ClientManagement, Contact,
  Document, DocumentFolder, FileAsset, IaPlan, IaPlanData, Integration, Invoice, InvoicePayment, Knowledge, Livrable, LivrableComment, LivrableStatus, ManagementStage, Message, Metric, PipelineStage, Profile, Role,
  ShareLink, Task, TaskStatus, Validation,
} from "./types";
import { AGENCY_ONLY_ACTIVITY, clientActivity, emptyBriefContent, emptyIaPlanData, stageKeyFromLabel } from "./types";
import { AVATAR_SIGN_SECONDS, isClientImagePath, isStoredImagePath } from "@/lib/avatar-image";
import { slugify } from "@/lib/utils";
import { signSharedClientImages } from "./avatar-images";

const INTEGRATION_COLUMNS = "id,client_id,provider,account_id,account_name,token_expires_at,scopes,connected_by,created_at,updated_at,last_sync_at,last_error";
const publicIntegration = (row: Row): Integration => { const copy = { ...row }; delete copy.access_token; return copy as Integration; };
const withLines = (i: Row): Invoice => ({ ...i, lines: i.lines ?? [] }) as Invoice;
/** Table ou fonction de la migration 0030 absente : pas encore de paiements saisis. Toute autre erreur reste une erreur. */
const NOT_YET = new Set(["42P01", "PGRST205", "PGRST202"]);
const orNone = async (q: PromiseLike<{ data: Row[] | null; error: { message: string; code?: string } | null }>) => { const r = await q; return r.error && NOT_YET.has(r.error.code ?? "") ? { data: [], error: null } : r; };
const withItems = (l: Row): Livrable => ({ ...l, items: Array.isArray(l.items) ? l.items : [] }) as Livrable;

type Row = Record<string, any>;
/** Jeton de partage public non devinable (URL-safe, ~26 caractères). */
function newShareToken(): string {
  const u = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/-/g, "");
  return `${u()}${u()}`.slice(0, 26);
}


function must<T>(res: { data: T | null; error: { message: string; code?: string } | null }, fallback = "Opération impossible."): T {
  if (res.error) throw new StoreError(res.error.message || fallback, res.error.code);
  if (res.data === null || res.data === undefined) throw new StoreError(fallback);
  return res.data;
}
function list<T>(res: { data: T[] | null; error: { message: string; code?: string } | null }): T[] {
  if (res.error) throw new StoreError(res.error.message, res.error.code);
  return res.data ?? [];
}

const clientDefaults = (c: Row): Client => {
  const base = {
    website: null, logo_url: null, segment: "ecommerce", monthly_budget: 0, retainer: 0, performance_fee_pct: 0, health: "bon", tags: [],
    city: null, owner_id: null, archived_at: null, updated_at: c.created_at, sector: null, contact_email: null, current_step: 1, dashboard_url: null, ...c,
  };
  return { ...base, monthly_budget: Number(base.monthly_budget ?? 0), retainer: Number(base.retainer ?? 0), performance_fee_pct: Number(base.performance_fee_pct ?? 0) } as unknown as Client;
};


/** Options d'un magasin : `via` est ajouté au journal d'activité (ex. « via le cockpit (API) »). */
export interface StoreOptions { via?: string }

export class SupabaseStore implements DataStore {
  constructor(protected sb: SupabaseClient, public readonly session: Session, protected readonly options: StoreOptions = {}) {}
  private get isAgency() { return this.session.profile.role === "agency"; }
  private get myClient() { return this.session.profile.client_id; }
  protected agencyOnly() { if (!this.isAgency) throw new StoreError("not_an_agency"); }
  protected t(name: string) { return this.sb.from(name) as any; }
  protected async log(kind: Activity["kind"], summary: string, client_id: string | null = null, entity_id: string | null = null) {
    const text = this.options.via ? `${summary} · ${this.options.via}` : summary;
    await this.t("activity_log").insert({ kind, summary: text, client_id, entity_id, actor_id: this.session.user.id });
  }

  // People
  private withDefaults(p: Row): Profile {
    const row: Row = { disabled_at: null, invited_by: null, email: null, avatar_url: null, title: null, ...p };
    return { ...row, permissions: row.role === "agency" ? sanitizePermissions(row.permissions) : null } as Profile;
  }
  async profiles(): Promise<Profile[]> { return (await allPages<Row>((from, to) => this.t("profiles").select("*").order("created_at").order("id").range(from, to))).map((p) => this.withDefaults(p)); }
  async profile(id: string): Promise<Profile | null> { const { data, error } = await this.t("profiles").select("*").eq("id", id).maybeSingle(); if (error) throw new StoreError(error.message, error.code); return data ? this.withDefaults(data) : null; }
  async inviteMember(input: Parameters<DataStore["inviteMember"]>[0]): Promise<Profile> {
    this.agencyOnly();
    const admin = createAdminClient(); if (!admin) throw new StoreError("service_key_missing");
    const email = input.email.trim().toLowerCase();
    if (input.role === "client" && !input.client_id) throw new StoreError("Choisis l'espace client à rattacher.");
    const metadata = { full_name: input.full_name.trim(), role: input.role, client_id: input.role === "client" ? input.client_id : null, invited_by: this.session.user.id };
    const redirectTo = `${APP_URL}/auth/callback`;
    const inviteError = (e: { message: string }) => new StoreError(/already|exists|registered/i.test(e.message) ? "email_taken" : e.message);
    // Avec Resend : Supabase crée le compte et le lien d'invitation sans envoyer d'email, le studio envoie le sien.
    // Sinon : email d'invitation envoyé par Supabase (service par défaut, limité, ou SMTP du projet).
    const invite = async () => {
      if (!isMailerConfigured()) { const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: metadata, redirectTo }); if (error) throw inviteError(error); return { user: data.user, link: null }; }
      const { data, error } = await admin.auth.admin.generateLink({ type: "invite", email, options: { data: metadata, redirectTo } });
      if (error) throw inviteError(error);
      return { user: data.user, link: confirmLink(APP_URL, data.properties, "invite") };
    };
    // Une adresse n'ouvre qu'une application. Lu avec la clé service : un membre limité ne voit pas tous les comptes.
    const held = async (by: "id" | "email", value: string): Promise<Row | null> => {
      const q = admin.from("profiles").select("id, role, client_id, permissions");
      const { data, error } = await (by === "id" ? q.eq("id", value) : q.ilike("email", value.replace(/[\\%_]/g, "\\$&"))).limit(1);
      if (error) throw new StoreError(error.message, error.code);
      return data?.[0] ?? null;
    };
    const refuse = (p: Row, signedIn: boolean | null) => {
      const app = accountApp(p as { role: string; permissions: unknown });
      if (app && app !== "Studio") throw new StoreError(`${takenIn(app, signedIn)} ${ONE_APP}`);
    };
    const prior = await held("email", email);
    if (prior) {
      const account = await authUser(admin, prior.id);
      refuse(prior, account === undefined ? null : !!account?.last_sign_in_at);
      if (account?.email_confirmed_at) throw new StoreError("email_taken");
      if (!canManageAccount(this.session.profile, prior as Profile)) throw new StoreError("admin_target");
      if (account === undefined) throw new StoreError("Ce compte n'a pas pu être vérifié. Réessaie dans un instant.");
      // Compte créé d'avance par quelqu'un d'autre avec cette adresse : son mot de passe ne doit plus rien ouvrir.
      if (account) await forgetPassword(admin, account.id);
    }
    let { user, link } = await invite();
    if (!prior && !createdNow(user)) {
      // Compte de connexion plus ancien, dont la fiche ne porte pas cette adresse (ou qui n'en a pas).
      const p = await held("id", user.id);
      if (p) refuse(p, false);
      await forgetPassword(admin, user.id);
      ({ user, link } = await invite());
    }
    const id = user.id;
    // Le trigger handle_new_user a créé le profil ; on complète droits, fonction et invitant.
    const patch: Row = { title: input.title ?? null, invited_by: this.session.user.id, display_name: metadata.full_name || email, email };
    // Une invitation de Studio ne donne que des pages de Studio : Marketing invite ses membres à part.
    if (input.role === "agency") { patch.role = "agency"; patch.permissions = input.permissions ? input.permissions.filter((k) => !isMarketingModule(k as ModuleKey)) : null; }
    const row = must<Row>(await (admin.from("profiles") as any).upsert({ id, role: input.role, client_id: input.role === "client" ? input.client_id : null, ...patch }).select("*").single());
    await this.log("note", `${row.display_name} invité${input.role === "client" ? " (compte client)" : " dans l'équipe"}`, row.client_id, row.id);
    if (link) await this.sendAccountEmail(admin, { email, role: input.role, display_name: row.display_name ?? null, client_id: row.client_id ?? null }, link, "invite", true);
    return this.withDefaults(row);
  }
  async updateMemberAccess(id: string, patch: Parameters<DataStore["updateMemberAccess"]>[1]): Promise<Profile> {
    this.agencyOnly();
    if (id === this.session.user.id && (patch.permissions !== undefined || patch.disabled !== undefined)) throw new StoreError("cannot_edit_self");
    const target = await this.profile(id); if (!target) throw new StoreError("target_not_found");
    // Un administrateur à accès complet n'est modifiable que par un autre administrateur à accès complet (la RLS l'impose aussi).
    if (target.role === "agency" && target.permissions === null && !hasFullAccess(this.session.profile)) throw new StoreError("admin_target");
    const values: Row = {};
    if (patch.permissions !== undefined) values.permissions = target.role === "agency" ? patch.permissions : null;
    if (patch.title !== undefined) values.title = patch.title;
    if (patch.client_id !== undefined && target.role === "client") values.client_id = patch.client_id;
    if (patch.disabled !== undefined) values.disabled_at = patch.disabled ? new Date().toISOString() : null;
    if (!Object.keys(values).length) return target;
    const admin = createAdminClient();
    // Avec la clé service : mise à jour directe (le trigger « dernier administrateur » s'applique quand même).
    // Sans : la RLS du compte connecté fait foi (module Équipe, pas d'administrateur touché par un membre limité).
    const db = (admin ?? this.sb).from("profiles") as any;
    const row = must<Row>(await db.update(values).eq("id", id).select("*").single());
    if (patch.disabled !== undefined) {
      // La RLS refuse déjà tout accès à un compte retiré (my_role() devient null) ; le bannissement Auth,
      // quand la clé service est disponible, empêche en plus tout rafraîchissement de session et toute reconnexion.
      if (admin) await admin.auth.admin.updateUserById(id, { ban_duration: patch.disabled ? "876000h" : "none" });
      await this.log("note", `${row.display_name} : accès ${patch.disabled ? "retiré" : "rétabli"}`, row.client_id, row.id);
    }
    if (patch.permissions !== undefined && target.role === "agency") await this.log("note", `${row.display_name} : droits modifiés`, null, row.id);
    return this.withDefaults(row);
  }
  async deleteMember(id: string): Promise<void> {
    this.agencyOnly();
    if (id === this.session.user.id) throw new StoreError("cannot_edit_self");
    if (!hasFullAccess(this.session.profile)) throw new StoreError("admin_only");
    // Cascade base : réattribue/annule les références au profil puis le supprime (fonction security definer).
    const { error } = await this.sb.rpc("agency_delete_member", { p_member_id: id });
    if (error) throw new StoreError(error.message, error.code);
    // Libère l'e-mail : suppression du compte d'authentification (clé service ; le profil est déjà retiré sinon).
    const admin = createAdminClient();
    if (admin) { const { error: delErr } = await admin.auth.admin.deleteUser(id); if (delErr && !/not.?found/i.test(delErr.message)) throw new StoreError(delErr.message); }
  }
  async resendInvite(id: string) {
    this.agencyOnly();
    const admin = createAdminClient(); if (!admin) throw new StoreError("service_key_missing");
    const target = await this.profile(id); if (!target?.email) throw new StoreError("target_not_found");
    if (target.disabled_at) throw new StoreError("account_disabled");
    const { data: found, error: lookupError } = await admin.auth.admin.getUserById(id);
    if (lookupError) throw new StoreError(lookupError.message);
    const redirectTo = `${APP_URL}/auth/callback`;
    const neverConfirmed = !!found.user && !found.user.email_confirmed_at; // invitation jamais acceptée
    // Aucun mot de passe n'est encore le sien (celui d'un compte créé d'avance avec son adresse tombe ici).
    if (neverConfirmed) await forgetPassword(admin, id);
    if (isMailerConfigured()) {
      // Supabase génère le lien (invitation si jamais acceptée, sinon lien magique) sans envoyer d'email ; le studio envoie le sien.
      const kind = neverConfirmed ? "invite" : "magiclink";
      const { data, error } = await admin.auth.admin.generateLink({ type: kind, email: target.email, options: { redirectTo } });
      if (error) throw new StoreError(error.message);
      await this.sendAccountEmail(admin, { email: target.email, role: target.role, display_name: target.display_name, client_id: target.client_id }, confirmLink(APP_URL, data.properties, kind), kind);
      await this.log("note", `${target.display_name ?? target.email} : ${neverConfirmed ? "invitation renvoyée" : "lien de connexion renvoyé"}`, target.client_id, target.id);
      return;
    }
    if (neverConfirmed) {
      // Invitation jamais acceptée : GoTrue renvoie l'email d'invitation.
      const { error } = await admin.auth.admin.inviteUserByEmail(target.email, { redirectTo });
      if (error) throw new StoreError(error.message);
      return;
    }
    // Compte déjà actif : lien magique envoyé par Supabase (generateLink ne fait que générer, il n'envoie rien).
    const anon = createBareClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await anon.auth.signInWithOtp({ email: target.email, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } });
    if (error) throw new StoreError(error.message);
    await this.log("note", `${target.display_name ?? target.email} : lien de connexion renvoyé`, target.client_id, target.id);
  }
  /**
   * Email d'invitation ou de connexion envoyé par le studio (Resend) avec le lien généré par Supabase.
   * Un échec d'envoi devient une consigne lisible : le compte, lui, existe déjà (« Renvoyer un lien » depuis sa fiche).
   */
  private async sendAccountEmail(admin: SupabaseClient, target: { email: string; role: Role; display_name: string | null; client_id: string | null }, link: string, kind: "invite" | "magiclink", justCreated = false) {
    const inviter = this.session.profile.display_name;
    const clientName = async () => (target.client_id ? ((await (admin.from("clients") as any).select("name").eq("id", target.client_id).maybeSingle()).data?.name ?? null) : null);
    const content = kind === "magiclink"
      ? magicLinkEmail({ name: target.display_name, link, tone: target.role === "agency" ? "tu" : "vous" })
      : target.role === "client"
        ? clientInviteEmail({ name: target.display_name, clientName: await clientName(), inviter, link })
        : teamInviteEmail({ name: target.display_name, inviter, link });
    try {
      await sendEmail({ to: target.email, ...content });
    } catch (err) {
      const reason = err instanceof Error && err.message ? err.message : "envoi impossible.";
      throw new StoreError(justCreated ? `Le compte est créé, mais l'email n'est pas parti : ${reason} Renvoie un lien de connexion depuis sa fiche.` : reason);
    }
  }
  async updateProfile(patch: Patch<Profile>): Promise<Profile> {
    const { display_name, title, avatar_url } = patch;
    const res = await this.t("profiles").update({ display_name, title, avatar_url }).eq("id", this.session.user.id).select("*").maybeSingle();
    if (res.error) throw new StoreError(res.error.message, res.error.code);
    // Aucune ligne modifiée : la base n'a pas (encore) la politique « profiles_update_own » (migration 0002 puis 0004).
    if (!res.data) throw new StoreError("Ton profil n'a pas pu être enregistré : la base n'autorise pas encore la modification des profils. Lance les migrations 0002_studio_v2.sql puis 0004_team.sql dans Supabase.", "PGRST116");
    return res.data as Profile;
  }

  // Clients
  async clients(opts?: { includeArchived?: boolean }): Promise<Client[]> {
    const query = () => {
      const q = this.t("clients").select("*").order("name").order("id");
      return opts?.includeArchived ? q : q.neq("status", "archived");
    };
    return (await allPages<Row>((from, to) => query().range(from, to))).map(clientDefaults);
  }
  async client(id: string): Promise<Client | null> {
    const { data, error } = await this.t("clients").select("*").eq("id", id).maybeSingle();
    if (error) throw new StoreError(error.message, error.code);
    return data ? clientDefaults(data) : null;
  }
  async createClient(input: Parameters<DataStore["createClient"]>[0]): Promise<Client> {
    this.agencyOnly();
    const slug = slugify(input.slug ?? input.name);
    if (!slug) throw new StoreError("Le nom doit contenir au moins une lettre ou un chiffre.");
    const row = must<Row>(await this.t("clients").insert({
      name: input.name.trim(), slug, status: "onboarding", current_step: 1, sector: input.sector ?? null, contact_email: input.contact_email ?? null,
      segment: input.segment ?? "ecommerce", website: input.website ?? null, monthly_budget: input.monthly_budget ?? 0, retainer: input.retainer ?? 0,
      performance_fee_pct: input.performance_fee_pct ?? 0, city: input.city ?? null, owner_id: this.session.user.id,
    }).select("*").single());
    await this.log("client.stage", `${row.name} créé · onboarding`, row.id);
    return clientDefaults(row);
  }
  async updateClient(id: string, patch: Patch<Client>): Promise<Client> {
    this.agencyOnly();
    return clientDefaults(must(await this.t("clients").update(patch).eq("id", id).select("*").single()));
  }
  async archiveClient(id: string, archived: boolean): Promise<Client> {
    this.agencyOnly();
    const row = must<Row>(await this.t("clients").update({ status: archived ? "archived" : "active", archived_at: archived ? new Date().toISOString() : null }).eq("id", id).select("*").single());
    await this.log("client.stage", `${row.name} ${archived ? "archivé" : "restauré"}`, row.id);
    return clientDefaults(row);
  }
  async management(): Promise<ClientManagement[]> { this.agencyOnly(); return allPages<ClientManagement>((from, to) => this.t("agency_client_management").select("*").order("client_id").range(from, to)); }
  async saveManagement(clientId: string, stage: ManagementStage, notes: string, revision: number): Promise<ClientManagement> {
    this.agencyOnly();
    const { data, error } = await this.sb.rpc("agency_save_client_management", { p_client_id: clientId, p_stage: stage, p_notes: notes, p_expected_revision: revision });
    if (error) throw new StoreError(error.message, error.code);
    return (Array.isArray(data) ? data[0] : data) as ClientManagement;
  }
  async deleteClient(id: string) {
    this.adminOnly();
    const { data, error } = await this.sb.rpc("agency_delete_client", { p_client_id: id });
    if (error) throw new StoreError(error.message, error.code);
    const paths = (Array.isArray(data) ? data : []) as string[];
    if (paths.length) await this.sb.storage.from("studio").remove(paths);
  }
  private adminOnly() { this.agencyOnly(); if (!hasFullAccess(this.session.profile)) throw new StoreError("admin_only"); }

  // Étapes du pipeline
  async stages(): Promise<PipelineStage[]> { return list(await this.t("pipeline_stages").select("*").order("position")); }
  async saveStage(input: Parameters<DataStore["saveStage"]>[0]): Promise<PipelineStage> {
    this.agencyOnly();
    const label = input.label.trim(); if (!label) throw new StoreError("bad_stage");
    if (input.key) return must(await this.t("pipeline_stages").update({ label, ...(input.color ? { color: input.color } : {}) }).eq("key", input.key).select("*").single());
    const { count } = await this.t("pipeline_stages").select("key", { count: "exact", head: true });
    return must(await this.t("pipeline_stages").insert({ key: stageKeyFromLabel(label), label, color: input.color ?? "neutral", position: count ?? 0 }).select("*").single());
  }
  async reorderStages(keys: string[]) { this.agencyOnly(); await Promise.all(keys.map((k, i) => this.t("pipeline_stages").update({ position: i }).eq("key", k))); }
  async deleteStage(key: string, replacement: string) {
    this.agencyOnly();
    const { error } = await this.sb.rpc("agency_delete_stage", { p_key: key, p_replacement: replacement });
    if (error) throw new StoreError(error.message, error.code);
  }
  async contacts(clientId: string): Promise<Contact[]> { return list(await this.t("contacts").select("*").eq("client_id", clientId).order("is_primary", { ascending: false })); }
  async contactEmails(): Promise<Array<{ client_id: string; email: string }>> {
    this.agencyOnly();
    return allPages<{ client_id: string; email: string }>((from, to) => this.t("contacts").select("client_id,email").not("email", "is", null).order("id").range(from, to));
  }
  async upsertContact(input: Parameters<DataStore["upsertContact"]>[0]): Promise<Contact> {
    this.agencyOnly();
    return must(await this.t("contacts").upsert(input).select("*").single());
  }
  async deleteContact(id: string) { this.agencyOnly(); must(await this.t("contacts").delete().eq("id", id).select("id")); }

  // Briefs
  async briefs(opts?: { clientId?: string; month?: string; includeArchived?: boolean }): Promise<Brief[]> {
    const query = () => {
      let q = this.t("briefs").select("*").order("position", { ascending: true, nullsFirst: false }).order("created_at").order("id");
      if (opts?.clientId) q = q.eq("client_id", opts.clientId);
      if (opts?.month) { const { start, nextStart } = monthRange(opts.month); q = q.gte("month", start).lt("month", nextStart); }
      if (!opts?.includeArchived) q = q.neq("status", "archived");
      return q;
    };
    return allPages<Brief>((from, to) => query().range(from, to));
  }
  async brief(id: string): Promise<Brief | null> { const { data, error } = await this.t("briefs").select("*").eq("id", id).maybeSingle(); if (error) throw new StoreError(error.message, error.code); return data; }
  async createBrief(input: Parameters<DataStore["createBrief"]>[0]): Promise<Brief> {
    this.agencyOnly();
    const content = emptyBriefContent(input.kind);
    const row = must<Brief>(await this.t("briefs").insert({ client_id: input.client_id, month: input.month.length === 7 ? `${input.month}-01` : input.month, kind: input.kind, title: input.title.trim(), status: "redaction", source: "agence", content, assignee_id: this.session.user.id }).select("*").single());
    await this.t("brief_concepts").insert({ brief_id: row.id, title: "Concept 1", position: 0, content });
    await this.log("brief.created", `Nouveau brief : ${row.title}`, row.client_id, row.id);
    return row;
  }
  async updateBrief(id: string, patch: Patch<Brief>): Promise<Brief> {
    this.agencyOnly();
    const current = await this.brief(id); if (!current) throw new StoreError("brief_not_found");
    const values: Row = { ...patch };
    if (patch.content !== undefined && JSON.stringify(patch.content) !== JSON.stringify(current.content) && !["redaction", "archived"].includes(current.status)) {
      Object.assign(values, { status: "redaction", validated_by: null, validated_at: null });
    }
    return must(await this.t("briefs").update(values).eq("id", id).select("*").single());
  }
  async transitionBrief(id: string, next: BriefStatus): Promise<Brief> {
    this.agencyOnly();
    if (next === "archived") {
      const row = must<Brief>(await this.t("briefs").update({ status: "archived" }).eq("id", id).select("*").single());
      await this.log("brief.status", `${row.title} → corbeille`, row.client_id, row.id); return row;
    }
    const { data, error } = await this.sb.rpc("agency_transition_brief", { p_brief_id: id, p_next: next });
    if (error) throw new StoreError(error.message, error.code);
    return (Array.isArray(data) ? data[0] : data) as Brief;
  }
  async clientDecideScript(id: string, decision: "valide" | "correction", comment: string | null = null): Promise<Brief> {
    const { error } = await this.sb.rpc("client_decide_script", { p_brief_id: id, p_decision: decision, p_comment: comment });
    if (error) throw new StoreError(error.message, error.code);
    const fresh = await this.brief(id); if (!fresh) throw new StoreError("brief_not_found");
    return fresh;
  }
  async reorderBriefs(ids: string[]) {
    this.agencyOnly();
    await Promise.all(ids.map((id, i) => this.t("briefs").update({ position: i + 1 }).eq("id", id)));
  }
  async deleteBrief(id: string): Promise<void> {
    this.agencyOnly();
    const current = await this.brief(id); if (!current) throw new StoreError("brief_not_found");
    if (current.status !== "archived") throw new StoreError("delete_archived_only");
    must(await this.t("briefs").delete().eq("id", id).select("id")); // brief_concepts : suppression en cascade (FK 0006)
    await this.log("note", `Brief « ${current.title} » supprimé définitivement`, current.client_id, null);
  }
  async publishBrief(id: string): Promise<Brief> {
    this.agencyOnly();
    const current = await this.brief(id); if (!current) throw new StoreError("brief_not_found");
    if (current.public_token) return current; // déjà publié : on garde le même lien
    const token = newShareToken();
    const brief = must<Brief>(await this.t("briefs").update({ public_token: token, published_at: new Date().toISOString() }).eq("id", id).select("*").single());
    // Registre des partages (historique + gestion). N'échoue pas le partage si l'insert friche.
    await this.t("share_links").insert({ client_id: brief.client_id, kind: "brief", entity_id: brief.id, token, label: brief.title, created_by: this.session.user.id });
    return brief;
  }
  async unpublishBrief(id: string): Promise<Brief> {
    this.agencyOnly();
    const brief = must<Brief>(await this.t("briefs").update({ public_token: null, published_at: null }).eq("id", id).select("*").single());
    await this.t("share_links").update({ revoked_at: new Date().toISOString(), revoked_by: this.session.user.id }).eq("kind", "brief").eq("entity_id", id).is("revoked_at", null);
    return brief;
  }
  async shareLinks(clientId: string): Promise<ShareLink[]> {
    this.agencyOnly();
    const { data, error } = await this.t("share_links").select("*").eq("client_id", clientId).order("created_at", { ascending: false });
    // Table absente (migration 0009 non encore appliquée) : on dégrade proprement au lieu de casser la fiche client.
    if (error) { if (/42P01|does not exist|share_links/i.test(error.message || "")) return []; throw new StoreError(error.message, error.code); }
    return (data ?? []) as ShareLink[];
  }
  async publishCasting(clientId: string): Promise<ShareLink> {
    this.agencyOnly();
    const { data: existing } = await this.t("share_links").select("*").eq("client_id", clientId).eq("kind", "casting").is("revoked_at", null).order("created_at", { ascending: false }).limit(1);
    if (existing?.[0]) return existing[0] as ShareLink;
    const client = await this.client(clientId); if (!client) throw new StoreError("Client introuvable.");
    return must<ShareLink>(await this.t("share_links").insert({ client_id: clientId, kind: "casting", entity_id: null, token: newShareToken(), label: client.name, created_by: this.session.user.id }).select("*").single());
  }
  async revokeShareLink(id: string): Promise<void> {
    this.agencyOnly();
    const { data: link } = await this.t("share_links").select("*").eq("id", id).maybeSingle();
    if (!link) throw new StoreError("Lien de partage introuvable.");
    if (link.revoked_at) return;
    if (link.kind === "brief" && link.entity_id) await this.t("briefs").update({ public_token: null, published_at: null }).eq("id", link.entity_id);
    must(await this.t("share_links").update({ revoked_at: new Date().toISOString(), revoked_by: this.session.user.id }).eq("id", id).select("id"));
  }

  // IA Process
  private iaPlanRow(row: Row): IaPlan {
    const d = (row.data && typeof row.data === "object" ? row.data : {}) as Partial<IaPlanData>;
    const concepts = (Array.isArray(d.concepts) ? d.concepts : []) as IaPlanData["concepts"];
    return { ...(row as object), data: { concepts } } as IaPlan;
  }
  async iaPlans(clientId?: string): Promise<IaPlan[]> {
    this.agencyOnly();
    let q = this.t("ia_plans").select("*").order("created_at", { ascending: false });
    if (clientId) q = q.eq("client_id", clientId);
    const { data, error } = await q;
    if (error) { if (/42P01|does not exist|ia_plans/i.test(error.message || "")) return []; throw new StoreError(error.message, error.code); }
    return (data ?? []).map((r: Row) => this.iaPlanRow(r));
  }
  async iaPlan(id: string): Promise<IaPlan | null> {
    this.agencyOnly();
    const { data, error } = await this.t("ia_plans").select("*").eq("id", id).maybeSingle();
    if (error) { if (/42P01|does not exist|ia_plans/i.test(error.message || "")) return null; throw new StoreError(error.message, error.code); }
    return data ? this.iaPlanRow(data) : null;
  }
  async createIaPlan(input: Parameters<DataStore["createIaPlan"]>[0]): Promise<IaPlan> {
    this.agencyOnly();
    const row = must<Row>(await this.t("ia_plans").insert({ client_id: input.client_id, title: input.title.trim() || "Dossier", data: emptyIaPlanData(), created_by: this.session.user.id }).select("*").single());
    await this.log("note", `Dossier IA créé : ${row.title}`, row.client_id, row.id);
    return this.iaPlanRow(row);
  }
  async updateIaPlan(id: string, patch: Parameters<DataStore["updateIaPlan"]>[1]): Promise<IaPlan> {
    this.agencyOnly();
    const values: Row = { updated_at: new Date().toISOString() };
    if (patch.title !== undefined) values.title = patch.title;
    if (patch.data !== undefined) values.data = patch.data;
    return this.iaPlanRow(must<Row>(await this.t("ia_plans").update(values).eq("id", id).select("*").single()));
  }
  async deleteIaPlan(id: string): Promise<void> { this.agencyOnly(); must(await this.t("ia_plans").delete().eq("id", id).select("id")); }
  async publishIaPlan(id: string): Promise<IaPlan> {
    this.agencyOnly();
    const cur = await this.iaPlan(id); if (!cur) throw new StoreError("Dossier introuvable.");
    if (cur.public_token) return cur;
    return this.iaPlanRow(must<Row>(await this.t("ia_plans").update({ public_token: newShareToken() }).eq("id", id).select("*").single()));
  }
  async unpublishIaPlan(id: string): Promise<IaPlan> {
    this.agencyOnly();
    return this.iaPlanRow(must<Row>(await this.t("ia_plans").update({ public_token: null }).eq("id", id).select("*").single()));
  }

  // Concepts d'un brief
  // Valeurs par défaut des colonnes de revue (deploy-safe : absentes avant la migration 0012).
  private conceptRow(r: Row): BriefConcept {
    return { ...(r as object), status: (r.status as BriefConcept["status"]) ?? "a_valider", decided_by: r.decided_by ?? null, decided_at: r.decided_at ?? null, review_comment: r.review_comment ?? null, history: Array.isArray(r.history) ? r.history : [] } as BriefConcept;
  }
  async concepts(briefId: string): Promise<BriefConcept[]> { return list<Row>(await this.t("brief_concepts").select("*").eq("brief_id", briefId).order("position")).map((r) => this.conceptRow(r)); }
  async conceptCounts(briefIds: string[]): Promise<Record<string, number>> {
    if (!briefIds.length) return {};
    const rows = await allPages<{ brief_id: string }>((from, to) => this.t("brief_concepts").select("brief_id").in("brief_id", briefIds).order("id").range(from, to));
    const counts: Record<string, number> = {};
    for (const r of rows) counts[r.brief_id] = (counts[r.brief_id] ?? 0) + 1;
    return counts;
  }
  async createConcept(briefId: string, input?: { title?: string; content?: Record<string, unknown> }): Promise<BriefConcept> {
    this.agencyOnly();
    const b = await this.brief(briefId); if (!b) throw new StoreError("brief_not_found");
    const { count } = await this.t("brief_concepts").select("id", { count: "exact", head: true }).eq("brief_id", briefId);
    const n = count ?? 0;
    return this.conceptRow(must<Row>(await this.t("brief_concepts").insert({ brief_id: briefId, title: input?.title?.trim() || `Concept ${n + 1}`, position: n, content: input?.content ?? emptyBriefContent(b.kind) }).select("*").single()));
  }
  async updateConcept(id: string, patch: { title?: string; content?: Record<string, unknown> }): Promise<BriefConcept> {
    this.agencyOnly();
    const values: Row = {};
    if (patch.title !== undefined && patch.title.trim()) values.title = patch.title.trim();
    if (patch.content !== undefined) values.content = patch.content;
    const row = this.conceptRow(must<Row>(await this.t("brief_concepts").update(values).eq("id", id).select("*").single()));
    if (patch.content !== undefined) {
      // Toute modification d'un brief soumis le remet en rédaction (règle legacy).
      const b = await this.brief(row.brief_id);
      if (b && b.status !== "redaction" && b.status !== "archived") await this.t("briefs").update({ status: "redaction", validated_by: null, validated_at: null }).eq("id", b.id);
    }
    return row;
  }
  async clientDecideConcept(conceptId: string, decision: "valide" | "correction", comment: string | null = null): Promise<BriefConcept> {
    const { error } = await this.sb.rpc("client_decide_concept", { p_concept_id: conceptId, p_decision: decision, p_comment: comment });
    if (error) { if (/client_decide_concept|function .* does not exist|PGRST202|42883/i.test(`${error.message} ${error.code ?? ""}`)) throw new StoreError("La validation par script n'est pas encore activée (migration 0012).", "not_ready"); throw new StoreError(error.message, error.code); }
    const { data } = await this.t("brief_concepts").select("*").eq("id", conceptId).maybeSingle();
    if (!data) throw new StoreError("concept_not_found");
    return this.conceptRow(data);
  }
  async clientEditConcept(conceptId: string, input: { title?: string; content: Record<string, unknown> }): Promise<BriefConcept> {
    const { error } = await this.sb.rpc("client_edit_concept", { p_concept_id: conceptId, p_title: input.title ?? null, p_content: input.content });
    if (error) { if (/client_edit_concept|function .* does not exist|PGRST202|42883/i.test(`${error.message} ${error.code ?? ""}`)) throw new StoreError("La modification du script n'est pas encore activée (migration 0012).", "not_ready"); throw new StoreError(error.message, error.code); }
    const { data } = await this.t("brief_concepts").select("*").eq("id", conceptId).maybeSingle();
    if (!data) throw new StoreError("concept_not_found");
    return this.conceptRow(data);
  }
  async reorderConcepts(briefId: string, ids: string[]) { this.agencyOnly(); await Promise.all(ids.map((id, i) => this.t("brief_concepts").update({ position: i }).eq("id", id).eq("brief_id", briefId))); }
  async deleteConcept(id: string) {
    this.agencyOnly();
    const { data: c } = await this.t("brief_concepts").select("brief_id").eq("id", id).maybeSingle();
    if (!c) return;
    const { count } = await this.t("brief_concepts").select("id", { count: "exact", head: true }).eq("brief_id", c.brief_id);
    if ((count ?? 0) <= 1) throw new StoreError("last_concept");
    must(await this.t("brief_concepts").delete().eq("id", id).select("id"));
  }

  // Livrables
  async livrables(opts?: { clientId?: string; month?: string }): Promise<Livrable[]> {
    const query = () => {
      let q = this.t("livrables").select("*").order("created_at", { ascending: false }).order("id");
      if (opts?.clientId) q = q.eq("client_id", opts.clientId);
      if (opts?.month) { const { start, nextStart } = monthRange(opts.month); q = q.gte("month", start).lt("month", nextStart); }
      return q;
    };
    return (await allPages<Row>((from, to) => query().range(from, to))).map(withItems);
  }
  async livrable(id: string): Promise<Livrable | null> { const { data, error } = await this.t("livrables").select("*").eq("id", id).maybeSingle(); if (error) throw new StoreError(error.message, error.code); return data ? withItems(data) : null; }
  async createLivrable(input: Parameters<DataStore["createLivrable"]>[0]): Promise<Livrable> {
    this.agencyOnly();
    const row = must<Row>(await this.t("livrables").insert({ client_id: input.client_id, month: input.month.length === 7 ? `${input.month}-01` : input.month, kind: input.kind, title: input.title.trim(), file_url: input.file_url ?? null, duration_sec: input.duration_sec ?? null, brief_id: input.brief_id ?? null, status: "en_controle", items: input.items ?? [] }).select("*").single());
    await this.log("livrable.created", `Batch ajouté : ${row.title}`, row.client_id, row.id);
    return withItems(row);
  }
  async updateLivrable(id: string, patch: Patch<Livrable>): Promise<Livrable> { this.agencyOnly(); return withItems(must<Row>(await this.t("livrables").update(patch).eq("id", id).select("*").single())); }
  async deleteLivrable(id: string): Promise<void> {
    this.agencyOnly();
    const current = await this.livrable(id); if (!current) throw new StoreError("livrable_not_found");
    // Dépendances sans cascade : commentaires (FK) puis l'historique de validations (item_ref = id du batch, pas de FK).
    const c = await this.t("livrable_comments").delete().eq("livrable_id", id); if (c.error) throw new StoreError(c.error.message, c.error.code);
    const v = await this.t("validations").delete().eq("item_ref", id); if (v.error) throw new StoreError(v.error.message, v.error.code);
    // La ligne elle-même : tâches, fichiers et métriques ont livrable_id → null (ON DELETE SET NULL) ; les éléments sont une colonne jsonb.
    must(await this.t("livrables").delete().eq("id", id).select("id"));
    await this.log("note", `Batch « ${current.title} » supprimé définitivement`, current.client_id, null);
  }
  async transitionLivrable(id: string, next: LivrableStatus, comment: string | null = null): Promise<Livrable> {
    const { data, error } = await this.sb.rpc("transition_livrable", { p_livrable_id: id, p_next: next, p_comment: comment });
    if (error) throw new StoreError(error.message, error.code);
    const row = withItems((Array.isArray(data) ? data[0] : data) as Row);
    if (comment) await this.addLivrableComment(id, comment);
    return row;
  }
  async livrableComments(livrableId: string): Promise<LivrableComment[]> { return list(await this.t("livrable_comments").select("*").eq("livrable_id", livrableId).order("created_at")); }
  async addLivrableComment(livrableId: string, body: string): Promise<LivrableComment> {
    return must(await this.t("livrable_comments").insert({ livrable_id: livrableId, body: body.trim(), author: this.session.user.id }).select("*").single());
  }
  async validations(clientId?: string): Promise<Validation[]> {
    let q = this.t("validations").select("*").order("created_at", { ascending: false }).limit(500);
    if (clientId) q = q.eq("client_id", clientId);
    return list(await q);
  }

  // Avatars
  /**
   * Image prise dans les Fichiers (bucket privé « studio ») : signée à l'affichage (1 h) avec les droits du compte connecté
   * (un membre de l'agence sans accès aux fichiers n'a donc pas d'aperçu). Pour un compte client seulement, ce que la session
   * ne signe pas (politique de lecture du stockage avant la migration 0013) est signé par la clé service, avec les garde-fous
   * de signSharedClientImages. Les avatars eux-mêmes ont été lus sous RLS.
   */
  private async withAvatarImages(rows: Avatar[]): Promise<Avatar[]> {
    const own = (a: Avatar) => isClientImagePath(a.client_id, a.preview_url);
    const paths = [...new Set(rows.filter(own).map((a) => a.preview_url as string))];
    const urls = new Map<string, string>();
    if (paths.length) {
      const { data } = await this.sb.storage.from("studio").createSignedUrls(paths, AVATAR_SIGN_SECONDS);
      for (const d of data ?? []) if (d.path && d.signedUrl && !d.error) urls.set(d.path, d.signedUrl);
      const missing = this.isAgency ? [] : rows.filter((a) => own(a) && a.client_id === this.myClient && !urls.has(a.preview_url as string));
      const admin = missing.length ? createAdminClient() : null;
      if (admin) for (const [p, u] of await signSharedClientImages(admin, missing.map((a) => ({ clientId: a.client_id, path: a.preview_url as string })))) urls.set(p, u);
    }
    return rows.map((a) => (isStoredImagePath(a.preview_url)
      ? { ...a, image_path: a.preview_url, preview_url: own(a) ? urls.get(a.preview_url) ?? null : null }
      : { ...a, image_path: null }));
  }
  async avatars(clientId: string): Promise<Avatar[]> {
    // Purge des avatars archivés dépassant le délai (best-effort : ignoré tant que la migration 0014 n'est pas appliquée).
    try { await this.sb.rpc("avatars_purge_expired", { p_client: clientId }); } catch { /* no-op */ }
    return this.withAvatarImages(list(await this.t("avatars").select("*").eq("client_id", clientId).order("created_at")));
  }
  async createAvatar(input: Parameters<DataStore["createAvatar"]>[0]): Promise<Avatar> {
    this.agencyOnly();
    const [a] = await this.withAvatarImages([must<Avatar>(await this.t("avatars").insert({ ...input, chosen: false }).select("*").single())]);
    return a;
  }
  async toggleAvatar(id: string): Promise<Avatar> {
    const { data: a } = await this.t("avatars").select("*").eq("id", id).single();
    if (!a) throw new StoreError("Avatar introuvable.");
    const [row] = await this.withAvatarImages([must<Avatar>(await this.t("avatars").update({ chosen: !a.chosen }).eq("id", id).eq("chosen", a.chosen).select("*").single())]);
    return row;
  }
  // Colonne archived_at absente tant que la migration 0014 n'est pas appliquée : on dégrade proprement.
  private missingArchivedCol(e: unknown): boolean { const m = e instanceof Error ? e.message : String(e); return /archived_at|42703|PGRST204|does not exist/i.test(m); }
  private async avatarUpd(id: string, patch: Row): Promise<Avatar> {
    const [row] = await this.withAvatarImages([must<Avatar>(await this.t("avatars").update(patch).eq("id", id).select("*").single())]);
    return row;
  }
  async chooseAvatar(id: string): Promise<Avatar> {
    try { return await this.avatarUpd(id, { chosen: true, archived_at: null }); }
    catch (e) { if (this.missingArchivedCol(e)) return this.avatarUpd(id, { chosen: true }); throw e; }
  }
  async archiveAvatar(id: string): Promise<Avatar> {
    try { return await this.avatarUpd(id, { archived_at: new Date().toISOString(), chosen: false }); }
    catch (e) { if (this.missingArchivedCol(e)) throw new StoreError("L'archivage des avatars n'est pas encore activé (migration 0014)."); throw e; }
  }
  async restoreAvatar(id: string): Promise<Avatar> {
    try { return await this.avatarUpd(id, { archived_at: null }); }
    catch (e) { if (this.missingArchivedCol(e)) throw new StoreError("L'archivage des avatars n'est pas encore activé (migration 0014)."); throw e; }
  }
  async deleteAvatar(id: string) { this.agencyOnly(); must(await this.t("avatars").delete().eq("id", id).select("id")); }

  // Brain client
  async brandDossier(clientId: string): Promise<BrandDossier | null> { const { data, error } = await this.t("brand_dossiers").select("*").eq("client_id", clientId).maybeSingle(); if (error) throw new StoreError(error.message, error.code); return data ? { ...data, data: data.data && typeof data.data === "object" ? data.data : {} } : null; }
  async saveBrandDossier(clientId: string, data: BrandDossierData): Promise<BrandDossier> {
    return must(await this.t("brand_dossiers").upsert({ client_id: clientId, data, updated_at: new Date().toISOString(), updated_by: this.session.user.id }).select("*").single());
  }
  async brainEntries(clientId: string): Promise<BrainEntry[]> {
    this.agencyOnly();
    return list(await this.t("brain_entries").select("*").eq("client_id", clientId).order("position", { ascending: true, nullsFirst: false }).order("created_at").limit(1000));
  }
  async createBrainEntry(input: Parameters<DataStore["createBrainEntry"]>[0]): Promise<BrainEntry> {
    this.agencyOnly();
    const { origin, import_id, position, ...rest } = input;
    return must(await this.t("brain_entries").insert({ ...rest, source_url: input.source_url ?? null, origin: origin ?? "manuel", import_id: import_id ?? null, position: position ?? null, created_by: this.session.user.id }).select("*").single());
  }
  async updateBrainEntry(id: string, patch: Patch<BrainEntry>): Promise<BrainEntry> {
    this.agencyOnly();
    const { section, title, content, source_url, kind, position } = patch;
    return must(await this.t("brain_entries").update({ section, title, content, source_url, kind, position }).eq("id", id).select("*").single());
  }
  async deleteBrainEntry(id: string) { this.agencyOnly(); must(await this.t("brain_entries").delete().eq("id", id).select("id")); }

  // Brain agence
  async knowledge(): Promise<Knowledge[]> { this.agencyOnly(); return allPages<Knowledge>((from, to) => this.t("knowledge").select("*").order("pinned", { ascending: false }).order("updated_at", { ascending: false }).order("id").range(from, to)); }
  async createKnowledge(input: Parameters<DataStore["createKnowledge"]>[0]): Promise<Knowledge> { this.agencyOnly(); return must(await this.t("knowledge").insert({ ...input, author_id: this.session.user.id }).select("*").single()); }
  async updateKnowledge(id: string, patch: Patch<Knowledge>): Promise<Knowledge> { this.agencyOnly(); return must(await this.t("knowledge").update(patch).eq("id", id).select("*").single()); }
  async deleteKnowledge(id: string) { this.agencyOnly(); must(await this.t("knowledge").delete().eq("id", id).select("id")); }

  // Tâches
  async tasks(opts?: { clientId?: string; assigneeId?: string }): Promise<Task[]> {
    this.agencyOnly();
    const query = () => {
      let q = this.t("tasks").select("*").order("position").order("id");
      if (opts?.clientId) q = q.eq("client_id", opts.clientId);
      if (opts?.assigneeId) q = q.eq("assignee_id", opts.assigneeId);
      return q;
    };
    return allPages<Task>((from, to) => query().range(from, to));
  }
  async createTask(input: Parameters<DataStore["createTask"]>[0]): Promise<Task> {
    this.agencyOnly();
    const { count } = await this.t("tasks").select("id", { count: "exact", head: true }).eq("status", input.status ?? "a_faire");
    return must(await this.t("tasks").insert({ ...input, status: input.status ?? "a_faire", position: count ?? 0, created_by: this.session.user.id }).select("*").single());
  }
  async updateTask(id: string, patch: Patch<Task>): Promise<Task> {
    this.agencyOnly();
    const row = must<Task>(await this.t("tasks").update(patch).eq("id", id).select("*").single());
    if (patch.status === "termine") await this.log("task.done", `${row.title} terminée`, row.client_id, row.id);
    return row;
  }
  async moveTask(id: string, status: TaskStatus, position: number): Promise<Task> {
    this.agencyOnly();
    const column = list<Task>(await this.t("tasks").select("*").eq("status", status).neq("id", id).order("position"));
    const moving = must<Task>(await this.t("tasks").select("*").eq("id", id).single());
    column.splice(Math.max(0, Math.min(position, column.length)), 0, { ...moving, status });
    await Promise.all(column.map((t, i) => this.t("tasks").update({ position: i, status }).eq("id", t.id)));
    if (status === "termine" && moving.status !== "termine") await this.log("task.done", `${moving.title} terminée`, moving.client_id, moving.id);
    return { ...moving, status, position };
  }
  async deleteTask(id: string) { this.agencyOnly(); must(await this.t("tasks").delete().eq("id", id).select("id")); }

  // Documents
  async documents(opts?: { clientId?: string | null; includeArchived?: boolean }): Promise<Document[]> {
    const query = () => {
      let q = this.t("documents").select("*").order("updated_at", { ascending: false }).order("id");
      if (opts?.clientId === null) q = q.is("client_id", null); else if (opts?.clientId) q = q.eq("client_id", opts.clientId);
      if (!opts?.includeArchived) q = q.is("archived_at", null);
      return q;
    };
    // Les documents de l'espace Marketing (SOPs, ressources des commerciaux) ne font pas partie de Studio.
    return (await allPages<Document & { space?: string }>((from, to) => query().range(from, to))).filter((d) => (d.space ?? "studio") === "studio");
  }
  async document(id: string): Promise<Document | null> { const { data, error } = await this.t("documents").select("*").eq("id", id).maybeSingle(); if (error) throw new StoreError(error.message, error.code); return data; }
  async createDocument(input: Parameters<DataStore["createDocument"]>[0]): Promise<Document> { this.agencyOnly(); return must(await this.t("documents").insert({ ...input, author_id: this.session.user.id }).select("*").single()); }
  async updateDocument(id: string, patch: Patch<Document>): Promise<Document> {
    this.agencyOnly();
    const row = must<Document>(await this.t("documents").update(patch).eq("id", id).select("*").single());
    if (patch.shared_with_client && row.client_id) await this.log("doc.shared", `${row.title} partagé avec le client`, row.client_id, row.id);
    return row;
  }
  async archiveDocument(id: string, archived: boolean): Promise<Document> { this.agencyOnly(); return must(await this.t("documents").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).select("*").single()); }

  // Bibliothèque : dossiers
  async folders(): Promise<DocumentFolder[]> { this.agencyOnly(); return list<DocumentFolder & { space?: string }>(await this.t("document_folders").select("*").order("position").order("name")).filter((f) => (f.space ?? "studio") === "studio"); }
  async createFolder(input: Parameters<DataStore["createFolder"]>[0]): Promise<DocumentFolder> {
    this.agencyOnly();
    const name = input.name.trim(); if (!name) throw new StoreError("Indique un nom de dossier.");
    const parent = input.parent_id ?? null;
    let q = this.t("document_folders").select("id", { count: "exact", head: true });
    q = parent ? q.eq("parent_id", parent) : q.is("parent_id", null);
    const { count } = await q;
    return must(await this.t("document_folders").insert({ name, parent_id: parent, client_id: input.client_id ?? null, position: count ?? 0, created_by: this.session.user.id }).select("*").single());
  }
  async updateFolder(id: string, patch: Parameters<DataStore["updateFolder"]>[1]): Promise<DocumentFolder> {
    this.agencyOnly();
    if (patch.parent_id) {
      let p: string | null = patch.parent_id; const seen = new Set<string>();
      while (p) {
        if (p === id) throw new StoreError("Un dossier ne peut pas être déplacé dans lui-même.");
        if (seen.has(p)) break; seen.add(p);
        const res: { data: { parent_id: string | null } | null } = await this.t("document_folders").select("parent_id").eq("id", p).maybeSingle();
        p = res.data?.parent_id ?? null;
      }
    }
    const values: Row = {};
    if (patch.name !== undefined) { const name = patch.name.trim(); if (!name) throw new StoreError("Indique un nom de dossier."); values.name = name; }
    if (patch.parent_id !== undefined) values.parent_id = patch.parent_id;
    if (patch.position !== undefined) values.position = patch.position;
    return must(await this.t("document_folders").update(values).eq("id", id).select("*").single());
  }
  async deleteFolder(id: string) { this.agencyOnly(); must(await this.t("document_folders").delete().eq("id", id).select("id")); }

  // Fichiers
  async files(opts?: { clientId?: string | null; folder?: string }): Promise<FileAsset[]> {
    let q = this.t("files").select("*").order("created_at", { ascending: false });
    if (opts?.clientId === null) q = q.is("client_id", null); else if (opts?.clientId) q = q.eq("client_id", opts.clientId);
    if (opts?.folder) q = q.eq("folder", opts.folder);
    return list(await q);
  }
  async registerFile(input: Parameters<DataStore["registerFile"]>[0]): Promise<FileAsset> {
    const row = must<FileAsset>(await this.t("files").insert({ ...input, uploaded_by: this.session.user.id }).select("*").single());
    await this.log("file.uploaded", `${row.name} déposé`, row.client_id, row.id);
    return row;
  }
  async updateFile(id: string, patch: Patch<FileAsset>): Promise<FileAsset> { this.agencyOnly(); return must(await this.t("files").update(patch).eq("id", id).select("*").single()); }
  async deleteFile(id: string) {
    this.agencyOnly();
    const { data } = await this.t("files").select("path").eq("id", id).maybeSingle();
    if (data?.path) await this.sb.storage.from("studio").remove([data.path]);
    must(await this.t("files").delete().eq("id", id).select("id"));
  }
  async fileUrl(path: string): Promise<string | null> {
    const { data } = await this.sb.storage.from("studio").createSignedUrl(path, 60 * 60);
    return data?.signedUrl ?? null;
  }

  // Facturation
  async invoices(opts?: { clientId?: string }): Promise<Invoice[]> {
    const query = () => {
      let q = this.t("invoices").select("*").order("issue_date", { ascending: false }).order("id");
      if (opts?.clientId) q = q.eq("client_id", opts.clientId);
      return q;
    };
    return (await allPages<Row>((from, to) => query().range(from, to))).map(withLines);
  }
  async invoice(id: string): Promise<Invoice | null> { const { data, error } = await this.t("invoices").select("*").eq("id", id).maybeSingle(); if (error) throw new StoreError(error.message, error.code); return data ? withLines(data) : null; }
  async createInvoice(input: Parameters<DataStore["createInvoice"]>[0]): Promise<Invoice> {
    this.agencyOnly();
    const lines = input.lines ?? [], refused = input.status && input.status !== "brouillon" ? issueError({ ...input, status: "brouillon", number: "", lines }) : null;
    if (refused) throw new StoreError(refused);
    const { data: number, error } = await this.sb.rpc("next_invoice_number", { p_type: input.type });
    if (error) throw new StoreError(error.message, error.code);
    return withLines(must<Row>(await this.t("invoices").insert({ ...studioFields(input), number, lines, created_by: this.session.user.id }).select("*").single()));
  }
  async updateInvoice(id: string, patch: Patch<Invoice>): Promise<Invoice> {
    this.agencyOnly();
    // L'écriture ne passe que si la pièce est encore celle qu'on vient de vérifier ; sinon on relit et on vérifie à nouveau.
    for (let attempt = 0; attempt < 3; attempt++) {
      const cur = await this.invoice(id); if (!cur) throw new StoreError("invoice_not_found");
      const leaves = leavesIssued(cur, patch), values = invoiceChange(cur, patch, leaves ? await this.invoiceLinks(id) : { payments: false, credits: false });
      if (!values) return cur;
      const { data, error } = await this.t("invoices").update(values).eq("id", id).eq("status", cur.status).eq("updated_at", cur.updated_at).select("*").maybeSingle();
      if (error) throw new StoreError(error.message, error.code);
      if (!data) continue;
      // Un paiement saisi dans Finance au même instant : la pièce redevient ce qu'elle était.
      if (leaves && (await this.invoicePayments({ invoiceIds: [id] })).length) {
        await this.t("invoices").update({ status: cur.status, paid_at: cur.paid_at }).eq("id", id).eq("status", data.status);
        throw new StoreError("invoice_has_payments");
      }
      const row = withLines(data), event = statusEvent(cur, row);
      if (event) await this.log(event.kind, event.summary, row.client_id, row.id);
      return row;
    }
    throw new StoreError("stale_revision");
  }
  async deleteInvoice(id: string) {
    this.agencyOnly();
    const cur = await this.invoice(id); if (!cur) throw new StoreError("invoice_not_found");
    const refused = deleteError(cur, cur.status === "brouillon" && (await this.invoicePayments({ invoiceIds: [id] })).length > 0);
    if (refused) throw new StoreError(refused);
    // La base refuse en plus un brouillon numéroté qui n'est pas le dernier de sa série (0030, invoices_guard : invoice_number_kept).
    if (!must<Row[]>(await this.t("invoices").delete().eq("id", id).eq("status", "brouillon").select("id")).length) throw new StoreError("stale_revision");
  }
  async invoicePayments(opts?: { invoiceIds?: string[] }): Promise<InvoicePayment[]> {
    const ids = opts?.invoiceIds;
    if (ids && !ids.length) return [];
    // Un compte client passe par une fonction qui ne rend que la date et le montant de ses propres factures. L'agence et un comptable lisent la table, selon leurs droits.
    if (this.session.profile.role === "client") {
      const mine = await allPages<Row>((from, to) => orNone(this.sb.rpc("my_invoice_payments").order("paid_on").order("amount").order("invoice_id").range(from, to)));
      return mine.filter((p) => !ids || ids.includes(p.invoice_id)).map((p) => ({ invoice_id: p.invoice_id, amount: Number(p.amount), paid_on: p.paid_on }));
    }
    // Les identifiants voyagent dans l'adresse de la requête : par paquets, pour rester sous la longueur permise.
    const packs = ids ? Array.from({ length: Math.ceil(ids.length / 100) }, (_, n) => ids.slice(n * 100, n * 100 + 100)) : [null];
    const query = (pack: string[] | null) => {
      const q = this.t("finance_payments").select("*").order("paid_on").order("id");
      return pack ? q.in("invoice_id", pack) : q;
    };
    return (await Promise.all(packs.map((pack) => allPages<Row>((from, to) => orNone(query(pack).range(from, to)))))).flat().map((p) => ({ ...p, amount: Number(p.amount) }) as InvoicePayment);
  }
  /** Avoirs, toutes factures confondues (il y en a peu) : la colonne origin_id peut manquer, elle se lit donc sur la ligne. */
  private async credits(): Promise<Invoice[]> {
    return (await allPages<Row>((from, to) => this.t("invoices").select("*").eq("type", "avoir").order("id").range(from, to))).map(withLines);
  }
  private async invoiceLinks(id: string) {
    const [payments, credits] = await Promise.all([this.invoicePayments({ invoiceIds: [id] }), this.credits()]);
    return { payments: payments.length > 0, credits: credits.some((c) => c.origin_id === id && c.status !== "annulee") };
  }

  // Messages, activité, planning, métriques
  async messages(clientId: string, limit = 200): Promise<Message[]> {
    const rows = list<Message>(await this.t("messages").select("*").eq("client_id", clientId).order("created_at", { ascending: false }).limit(limit));
    return rows.reverse();
  }
  async sendMessage(clientId: string, body: string): Promise<Message> {
    const row = must<Message>(await this.t("messages").insert({ client_id: clientId, body: body.trim(), author_id: this.session.user.id }).select("*").single());
    await this.log("message", `Nouveau message de ${this.session.profile.display_name ?? "un utilisateur"}`, clientId, row.id);
    return row;
  }
  async shellCounts(): Promise<ShellCounts> {
    const today = new Date().toISOString().slice(0, 10);
    // Une requête HEAD sur une table absente revient sans corps ni erreur (count null) : dans ce cas
    // on relit en GET pour obtenir le vrai code (table manquante → écran d'installation).
    const count = async (name: string, q: PromiseLike<{ count: number | null; error: { message: string; code?: string } | null }>) => {
      const { count: n, error } = await q;
      if (error) throw new StoreError(error.message, error.code);
      if (n === null) {
        const probe = await this.t(name).select("id").limit(1);
        if (probe.error) throw new StoreError(probe.error.message, probe.error.code);
        return 0;
      }
      return n;
    };
    const head = (name: string) => this.t(name).select("id", { count: "exact", head: true });
    // Factures en retard : échéance dépassée et reste dû, comme la page Facturation. On ne lit les lignes que s'il y a des candidates.
    const late = async (day = dayOf(new Date())) => {
      const open = (q: any) => q.eq("type", "facture").in("status", ["envoyee", "en_retard"]).lt("due_date", day);
      if (!(await count("invoices", open(head("invoices"))))) return 0;
      const rows = (await allPages<Row>((from, to) => open(this.t("invoices").select("*")).order("id").range(from, to))).map(withLines);
      const [payments, credits] = await Promise.all([this.invoicePayments({ invoiceIds: rows.map((i) => i.id) }), this.credits()]);
      return lateInvoices(buildLedger([...rows, ...credits], payments, day)).length;
    };
    if (!this.isAgency) {
      const [briefs, livrables] = await Promise.all([
        count("briefs", head("briefs").eq("status", "attente_client").eq("kind", "video")),
        count("livrables", head("livrables").eq("status", "attente_client")),
      ]);
      return { briefs: 0, livrables: 0, taches: 0, factures: 0, validations: briefs + livrables };
    }
    const [briefs, livrables, taches, factures] = await Promise.all([
      count("briefs", head("briefs").eq("status", "attente_ibra")),
      count("livrables", head("livrables").in("status", ["en_controle", "correction"])),
      count("tasks", head("tasks").neq("status", "termine").lte("due_date", today)),
      late(),
    ]);
    return { briefs, livrables, taches, factures, validations: 0 };
  }
  async activity(opts?: { clientId?: string; actorId?: string; limit?: number }): Promise<Activity[]> {
    let q = this.t("activity_log").select("*").order("created_at", { ascending: false }).limit(opts?.limit ?? 50);
    // Événements internes à l'agence : filtrés ici et par la RLS (0006) pour un compte client.
    if (this.session.profile.role !== "agency") q = q.not("kind", "in", `(${AGENCY_ONLY_ACTIVITY.join(",")})`);
    if (opts?.clientId) q = q.eq("client_id", opts.clientId);
    if (opts?.actorId) q = q.eq("actor_id", opts.actorId);
    const rows = list<Activity>(await q);
    // Un compte client ne voit pas la mention interne « via le cockpit (API) ».
    return this.isAgency ? rows : clientActivity(rows);
  }
  async logActivity(input: Parameters<DataStore["logActivity"]>[0]) { await this.log(input.kind, input.summary, input.client_id ?? null, input.entity_id ?? null); }
  async events(opts?: { from?: string; to?: string; clientId?: string }): Promise<CalendarEvent[]> {
    const query = () => {
      let q = this.t("calendar_events").select("*").order("starts_at").order("id");
      if (opts?.clientId) q = q.eq("client_id", opts.clientId);
      if (opts?.from) q = q.gte("starts_at", opts.from);
      if (opts?.to) q = q.lte("starts_at", opts.to);
      return q;
    };
    return allPages<CalendarEvent>((from, to) => query().range(from, to));
  }
  async event(id: string): Promise<CalendarEvent | null> {
    const { data, error } = await this.t("calendar_events").select("*").eq("id", id).maybeSingle();
    if (error) throw new StoreError(error.message, error.code);
    return data ?? null;
  }
  async createEvent(input: Parameters<DataStore["createEvent"]>[0]): Promise<CalendarEvent> { this.agencyOnly(); return must(await this.t("calendar_events").insert({ ...input, created_by: this.session.user.id }).select("*").single()); }
  async deleteEvent(id: string) { this.agencyOnly(); must(await this.t("calendar_events").delete().eq("id", id).select("id")); }
  async metrics(opts?: { clientId?: string; from?: string; to?: string }): Promise<Metric[]> {
    let q = this.t("metrics").select("*").order("period_start");
    if (opts?.clientId) q = q.eq("client_id", opts.clientId);
    if (opts?.from) q = q.gte("period_start", opts.from);
    if (opts?.to) q = q.lte("period_start", opts.to);
    return list<Row>(await q).map((m) => ({ ...m, spend: Number(m.spend), revenue: Number(m.revenue), impressions: Number(m.impressions), clicks: Number(m.clicks), thruplays_3s: Number(m.thruplays_3s), purchases: Number(m.purchases) })) as Metric[];
  }
  async upsertMetric(input: Omit<Metric, "id">): Promise<Metric> {
    this.agencyOnly();
    if (input.livrable_id === null) {
      // Deux NULL sont distincts pour la contrainte unique : la ligne « compte entier » de la semaine est retrouvée à la main,
      // sinon chaque saisie ou synchronisation Meta ajouterait un doublon au lieu de remplacer.
      const found = await this.t("metrics").select("id").eq("client_id", input.client_id).eq("period_start", input.period_start).is("livrable_id", null).limit(1).maybeSingle();
      if (found.error) throw new StoreError(found.error.message, found.error.code); // ne jamais retomber sur insert et créer un doublon
      if (found.data?.id) return must(await this.t("metrics").update(input).eq("id", found.data.id).select("*").single());
      return must(await this.t("metrics").insert(input).select("*").single());
    }
    return must(await this.t("metrics").upsert(input, { onConflict: "client_id,livrable_id,period_start" }).select("*").single());
  }

  // Intégrations (administrateurs) — la RLS n'ouvre la table qu'à l'accès complet ; le jeton ne sort jamais d'ici.
  async integrations(clientId?: string): Promise<Integration[]> {
    this.adminOnly();
    let q = this.t("integrations").select(INTEGRATION_COLUMNS).order("created_at");
    if (clientId) q = q.eq("client_id", clientId);
    return list<Row>(await q).map(publicIntegration);
  }
  async saveIntegration(input: Parameters<DataStore["saveIntegration"]>[0]): Promise<Integration> {
    this.adminOnly();
    const row = must<Row>(await this.t("integrations").upsert({ client_id: input.client_id, provider: input.provider, account_id: input.account_id, account_name: input.account_name ?? null, access_token: input.access_token, token_expires_at: input.token_expires_at ?? null, scopes: input.scopes ?? [], connected_by: this.session.user.id, last_error: null }, { onConflict: "client_id,provider" }).select("*").single());
    return publicIntegration(row);
  }
  async integrationToken(id: string): Promise<string | null> { this.adminOnly(); const { data } = await this.t("integrations").select("access_token").eq("id", id).maybeSingle(); return data?.access_token ?? null; }
  async updateIntegration(id: string, patch: Parameters<DataStore["updateIntegration"]>[1]): Promise<Integration> { this.adminOnly(); return publicIntegration(must<Row>(await this.t("integrations").update(patch).eq("id", id).select("*").single())); }
  async deleteIntegration(id: string) { this.adminOnly(); must(await this.t("integrations").delete().eq("id", id).select("id")); }

  // Imports Brain
  async brainImports(clientId: string): Promise<BrainImport[]> { return list(await this.t("brain_imports").select("*").eq("client_id", clientId).order("created_at", { ascending: false })); }
  async createBrainImport(input: Parameters<DataStore["createBrainImport"]>[0]): Promise<BrainImport> { this.agencyOnly(); return must(await this.t("brain_imports").insert({ ...input, pages_lues: input.pages_lues ?? null, created_by: this.session.user.id }).select("*").single()); }
  async updateBrainImport(id: string, patch: Parameters<DataStore["updateBrainImport"]>[1]): Promise<BrainImport> { this.agencyOnly(); return must(await this.t("brain_imports").update(patch).eq("id", id).select("*").single()); }
}
