import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { CockpitStore } from "@/lib/api/cockpit-store";
import { DemoStore, demoSession } from "@/lib/data/demo-store";
import { humanError, type DataStore, type Session } from "@/lib/data/store";
import { SupabaseStore } from "@/lib/data/supabase-store";
import type { Profile } from "@/lib/data/types";
import { canAccess, hasFullAccess } from "@/lib/permissions";
import { automationSettings } from "./automations";
import { isAdmin, systemDb, type Crm } from "./crm-server";
import { isLost, isSigned } from "./crm";
import type { Db } from "./db";
import { requireMarketingSpace } from "./session";
import { studioClientNow, studioPort, studioSnapshot } from "./studio-port";
import { clientContacts, clientOrigins, dismissStudioClient, ensureStudioClient, linkOf, planOf, proposalOf, studioCard, studioCatchUp, studioRuns, viaMarketing, waitingSales, type CatchUpItem, type EnsureOptions, type StudioCard, type StudioResult, type StudioRun, type WaitingSale } from "./studio-client";
import { teamForSystem } from "./team-system";
import type { Contact, Member, Prospect, Stage } from "./types";

/*
 * Un prospect closé devient un client de Studio : partie serveur (qui agit, avec quelle clé, et qui voit quoi).
 * La règle elle-même est dans studio-client.ts.
 *
 * Studio et Marketing restent deux applications séparées : un setter ou un closer qui signe ne reçoit aucun droit sur
 * Studio. C'est le serveur qui écrit, avec la clé service, au nom d'un administrateur ; et ce que l'équipe commerciale
 * voit du client est réduit ici, avant d'être envoyé au navigateur.
 */

const sessionOf = (p: Profile): Session => ({ user: { id: p.id, email: p.email ?? "" }, profile: { ...p, permissions: null, disabled_at: null, invited_by: p.invited_by ?? null }, demo: false });
/** Compte qui agit quand personne n'est connecté comme administrateur : celui de MCP_AGENCY_USER_ID s'il a l'accès complet, sinon le premier administrateur actif. */
async function actingAdmin(admin: NonNullable<ReturnType<typeof createAdminClient>>): Promise<Session> {
  const { data, error } = await admin.from("profiles").select("*").eq("role", "agency").is("permissions", null).is("disabled_at", null).order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Profile[], wanted = process.env.MCP_AGENCY_USER_ID?.trim();
  const who = rows.find((p) => p.id === wanted) ?? rows[0];
  if (!who) throw new Error("Aucun administrateur à accès complet n'est actif dans Studio.");
  return sessionOf(who);
}
/** Le magasin de Studio, au nom de l'administrateur connecté s'il est à l'origine du geste, sinon du premier administrateur. */
async function openStudio(opts: { session?: Session | null; via?: string } = {}): Promise<DataStore> {
  const via = opts.via ?? viaMarketing();
  if (!isSupabaseConfigured()) return new DemoStore(opts.session && hasFullAccess(opts.session.profile) ? opts.session : demoSession("agency")!, { via });
  const admin = createAdminClient(), me = opts.session && hasFullAccess(opts.session.profile) ? opts.session : null;
  if (admin) return new CockpitStore(admin, me ?? await actingAdmin(admin), via);
  // Sans clé service, un administrateur connecté garde ses propres droits ; personne d'autre n'écrit dans Studio.
  if (me) return new SupabaseStore(await createClient(), me, { via });
  throw new Error("La clé SUPABASE_SERVICE_ROLE_KEY n'est pas configurée sur l'hébergeur.");
}

/* ─────────────────────────── Écrire : créer ou relier ─────────────────────────── */

export interface SendOptions extends Pick<EnsureOptions, "by" | "choice" | "resigned"> { session?: Session | null; members?: Member[] }
/** Crée ou relie le client de ce prospect. Un échec est noté et rendu, jamais levé. */
export async function sendToStudio(db: Db, prospect: Pick<Prospect, "id" | "closer_id">, opts: SendOptions): Promise<StudioResult> {
  const team = opts.members ?? await teamForSystem(), closer = team.find((m) => m.id === prospect.closer_id)?.name ?? null;
  // Ouvert tout de suite, pendant que la règle relit le prospect : la personne qui signe attend moins. S'il ne s'ouvre pas, c'est la règle qui le note.
  const studio = openStudio({ session: opts.session, via: viaMarketing(closer) }); studio.catch(() => undefined);
  const port = studioPort(() => studio);
  const res = await ensureStudioClient(db, port, prospect.id, { by: opts.by, choice: opts.choice, resigned: opts.resigned, author: opts.by === "admin" ? opts.session?.user.id : null });
  if (res.status === "erreur") { console.error("[studio] création du client :", res.reason); return { ...res, reason: humanError(res.reason) }; }
  return res;
}

/** « Ignorer » : cette vente n'a pas besoin de client. Studio n'est interrogé que si elle en a déjà eu un (supprimé depuis ?). */
export const dismissFromStudio = (crm: Crm, db: Db, prospectId: string): Promise<void> =>
  dismissStudioClient(db, prospectId, { author: crm.session.user.id, exists: async (id) => !!(await (await openStudio({ session: crm.session })).client(id)) });

/* ─────────────────────────── Lire : fiche prospect, contacts, réglages, fiche client ─────────────────────────── */

/** Le lien se lit avec la clé service : la base le réserve à l'administrateur, et l'équipe commerciale n'en reçoit qu'un état réduit. */
const linkDb = (crm: Pick<Crm, "db" | "session">): Db | null => systemDb() ?? (isAdmin(crm.session) ? crm.db : null);

/** Carte « Client dans Studio » de la fiche prospect. null : rien à montrer. L'étape est lue en direct dans Studio. */
export async function studioCardFor(crm: Crm, prospect: Prospect, contact: Contact | null, stages: Stage[]): Promise<StudioCard | null> {
  const db = linkDb(crm), admin = isAdmin(crm.session), signed = isSigned(prospect, stages), lost = isLost(prospect, stages);
  if (!db) return null;
  try {
    const row = await proposalOf(db, prospect.id);
    if (!row && !signed) return studioCard({ admin, signed, lost, link: { kind: "aucun" }, plan: null, stages: [] });
    const studio = await openStudio({ session: crm.session });
    if (row?.status === "cree" && row.client_id) {
      const now = await studioClientNow(studio, row.client_id);
      if (now.client) return studioCard({ admin, signed, lost, link: linkOf(row, [now.client]), plan: null, stages: now.stages });
    }
    const snap = await studioSnapshot(studio), [last] = admin ? await studioRuns(db, { prospectId: prospect.id }) : [];
    return studioCard({ admin, signed, lost, link: linkOf(row, snap.clients), plan: await planOf(db, prospect, contact, snap), stages: snap.stages, lastError: last && !last.ok && last.detail && row?.status === "en_attente" ? humanError(last.detail) : null });
  } catch (e) {
    // La fiche s'ouvre toujours : sans réponse de Studio, l'administrateur le voit, les autres ne voient rien.
    console.error("[studio] lecture du client :", e instanceof Error ? e.message : e);
    return admin ? { tone: "alerte", title: "Studio ne répond pas", note: `${humanError(e)}`, href: null, completeContact: false, early: false, actions: [] } : null;
  }
}

/** Contacts qui sont aussi clients dans Studio (pastille « Client »). Best-effort : sans réponse, aucune pastille. */
export const studioContacts = cache(async (): Promise<Set<string>> => {
  const db = systemDb();
  if (!db) return new Set();
  try { return await clientContacts(db, async () => (await (await openStudio()).clients({ includeArchived: true })).map((c) => c.id)); }
  catch (e) { console.error("[studio] contacts clients :", e instanceof Error ? e.message : e); return new Set(); }
});

/** Ventes signées dont le client attend l'administrateur (accueil, cloche). Personne d'autre n'en voit rien. Best-effort. */
export const studioWaiting = cache(async (): Promise<WaitingSale[]> => {
  const { session } = await requireMarketingSpace(), db = isAdmin(session) ? systemDb() : null;
  try { return db ? await waitingSales(db) : []; }
  catch (e) { console.error("[studio] ventes en attente :", e instanceof Error ? e.message : e); return []; }
});

/** Carte « IconFlow Studio » des Réglages (administrateur seulement). */
export interface StudioSettings { create: boolean; last: (StudioRun & { name: string | null }) | null; todo: CatchUpItem[]; error: string | null }
export async function studioSettings(crm: Crm): Promise<StudioSettings> {
  const db = linkDb(crm)!, { signed } = await automationSettings(db), out: StudioSettings = { create: signed.enabled && signed.create_client, last: null, todo: [], error: null };
  try {
    const [run] = await studioRuns(db);
    if (run) {
      const p = run.prospect_id ? await db.get<Prospect>("marketing_prospects", run.prospect_id) : null;
      out.last = { ...run, detail: run.ok || !run.detail ? null : humanError(run.detail), name: p ? p.title ?? p.name ?? p.email ?? null : null };
    }
    out.todo = await studioCatchUp(db, await studioSnapshot(await openStudio({ session: crm.session })));
  } catch (e) { out.error = humanError(e); }
  return out;
}

/** Carte « Vient de Marketing » de la fiche client de Studio, réduite aux droits du lecteur. */
export interface MarketingOrigin { name: string; signed: boolean; signedAt: string | null; closer: string | null; setter: string | null; amount: number | null; showAmount: boolean; href: string | null; /** La vente, pour le lien vers Finance (la page vérifie le droit). null : pas signée. */ saleId: string | null }
export async function marketingOrigins(session: Session, clientId: string): Promise<MarketingOrigin[]> {
  const me = session.profile;
  // Lecture par la clé service : le droit d'ouvrir cette fiche est vérifié ici aussi, pas seulement par la page.
  if (!canAccess(me, "clients")) return [];
  const db = systemDb();
  if (!db) return [];
  try {
    const rows = await clientOrigins(db, clientId);
    if (!rows.length) return [];
    const team = await studioTeam(), name = (id: string | null) => (id ? team.get(id) ?? null : null);
    const showAmount = canAccess(me, "factures"), open = canAccess(me, "marketing_prospects");
    return rows.map((r) => ({ name: r.name, signed: r.signed, signedAt: r.signedAt, closer: name(r.closerId), setter: name(r.setterId), amount: showAmount ? r.amount : null, showAmount, href: open ? `/marketing/crm/${r.prospectId}` : null, saleId: r.signed ? r.prospectId : null }));
  } catch (e) { console.error("[studio] origine Marketing :", e instanceof Error ? e.message : e); return []; }
}
/** Noms de l'équipe, comptes désactivés compris (un closer parti reste celui qui a signé). */
async function studioTeam(): Promise<Map<string, string>> {
  if (!isSupabaseConfigured()) return new Map([...(await new DemoStore(demoSession("agency")!).profiles()).map((p): [string, string] => [p.id, p.display_name ?? p.email ?? "Membre"]), ["demo-setter", "Setter (essai)"], ["demo-closer", "Closer (essai)"], ["demo-media_buyer", "Media buyer (essai)"]]);
  const admin = createAdminClient();
  if (!admin) return new Map();
  const { data, error } = await admin.from("profiles").select("id,display_name,email").in("role", ["agency", "marketing"]);
  if (error) throw new Error(error.message);
  return new Map(((data ?? []) as Array<{ id: string; display_name: string | null; email: string | null }>).map((p) => [p.id, p.display_name?.trim() || p.email || "Membre"]));
}
