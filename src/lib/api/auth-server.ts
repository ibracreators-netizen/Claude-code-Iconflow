import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { APP_URL, isSupabaseConfigured } from "@/lib/supabase/env";
import { DemoStore, demoProfileById } from "@/lib/data/demo-store";
import type { Session } from "@/lib/data/store";
import type { Profile } from "@/lib/data/types";
import { hasFullAccess, sanitizePermissions } from "@/lib/permissions";
import { MemoryDb, type Db } from "@/lib/marketing/db";
import { SupabaseDb } from "@/lib/marketing/db-supabase";
import { demoBag, demoTables } from "@/lib/marketing/demo-store";
import { systemDb } from "@/lib/marketing/crm-server";
import { upcomingCalls } from "@/lib/marketing/dashboard-server";
import { publicMarketingSettings } from "@/lib/marketing/public";
import type { MarketingRole, Member } from "@/lib/marketing/types";
import { DemoCockpit, demoAgency } from "@/lib/cockpit/demo-store";
import { financeFacts, gatherFacts, marketingFromTables, salesFromTables } from "@/lib/cockpit/load-core";
import { SupabaseCockpit, ownerFor } from "@/lib/cockpit/supabase-store";
import { SupabaseFinance } from "@/lib/finance/supabase-store";
import type { CockpitPort } from "./cockpit";
import { CockpitStore } from "./cockpit-store";
import { VIA, marketingTeam, withVia, type ApiContext, type CallView } from "./resources";
import { SettingUnavailable, UNAVAILABLE, appSettingsSource, unavailableReason, type UnavailableReason } from "./setting-source";
import * as tk from "./token";

/*
 * Jeton du cockpit, côté serveur : le secret, le réglage (version, nombre aléatoire, actif, créateur) gardé dans
 * app_settings (que seule la clé service peut écrire : setting-source.ts), le contexte d'un appel (Studio et Marketing
 * au nom du compte du jeton) et ce dont la carte de Studio › Paramètres a besoin. La logique pure (format, signature,
 * vérification, écriture conditionnelle du réglage) est dans token.ts.
 */

/** Secret serveur : la clé service de Supabase en ligne ; un secret fixe de démo sans base. null : clé absente chez l'hébergeur. */
function secret(): string | null {
  if (!isSupabaseConfigured()) return tk.DEMO_SECRET;
  const k = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  return k.length >= 20 ? k : null;
}
let keyCache: { secret: string; key: Buffer } | null = null;
function serverKey(): Buffer | null {
  const s = secret();
  if (!s) return null;
  if (keyCache?.secret !== s) keyCache = { secret: s, key: tk.deriveKey(s) };
  return keyCache.key;
}
/** Signature du jeton juste (calcul local, aucune lecture en base) : la garde des routes l'appelle avant tout le reste. */
export const cockpitSignatureOk = (token: string): boolean => tk.signatureOk(serverKey(), token);

/**
 * Réglage de la démo (sans base) : en mémoire, dans un emplacement à part. Jamais dans les réglages Marketing de la démo,
 * qu'un membre « Réglages marketing » peut écrire.
 */
function demoSettingBag(): Record<string, unknown> {
  const g = globalThis as { __iconflowCockpitDemoSetting?: Record<string, unknown> };
  return (g.__iconflowCockpitDemoSetting ??= {});
}
const logLine = (line: string) => console.error(tk.redactTokens(line));
/** Le réglage : app_settings avec la clé service en production (setting-source.ts), la mémoire en démo. null : clé service absente. */
function settingSource(): tk.SettingSource | null {
  if (!isSupabaseConfigured()) return tk.memorySettingSource(demoSettingBag());
  const admin = createAdminClient();
  return admin ? appSettingsSource(admin, logLine) : null;
}

/** Le compte, relu à chaque requête (clé service en production, base démo vivante sans base). */
async function accountById(id: string): Promise<Profile | null> {
  if (!isSupabaseConfigured()) { const p = demoProfileById(id); return p ? { ...p } : null; }
  const admin = createAdminClient();
  if (!admin) return null;
  const { data, error } = await admin.from("profiles").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const p = data as Profile;
  return { ...p, permissions: p.role === "agency" ? sanitizePermissions(p.permissions) : p.permissions ?? null, disabled_at: p.disabled_at ?? null, invited_by: p.invited_by ?? null };
}

const TRIAL: Record<MarketingRole, string> = { setter: "Setter", closer: "Closer", media_buyer: "Media buyer" };
/** Sans base : le compte du jeton et les identités d'essai des trois rôles, comme l'équipe de la démo. */
function demoMembers(p: Profile): Member[] {
  const me: Member = { id: p.id, name: p.display_name?.trim() || p.email || "Membre", email: p.email, marketing_role: p.marketing_role ?? null, admin: hasFullAccess(p), sales: false };
  const trial = (["setter", "closer", "media_buyer"] as const).map((r): Member => ({ id: `demo-${r}`, name: `${TRIAL[r]} (essai)`, email: `${r}@demo.invalid`, marketing_role: r, admin: false, sales: true }));
  return [me, ...trial];
}
const once = <T,>(fn: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= fn()); };
/**
 * Équipe de l'espace Marketing, comme la fonction marketing_members de l'app (0022) : comptes commerciaux, et membres
 * de l'agence à accès complet ou avec au moins un module Marketing. Lue avec la clé service (la fonction de la base,
 * elle, ne rend rien sans session).
 */
async function teamOf(admin: NonNullable<ReturnType<typeof createAdminClient>>): Promise<Member[]> {
  const { data, error } = await admin.from("profiles").select("*").in("role", ["agency", "marketing"]).is("disabled_at", null);
  if (error) throw new Error(error.message);
  return marketingTeam((data ?? []) as Parameters<typeof marketingTeam>[0]);
}

/**
 * IconFlow Cockpit du compte du jeton, sans session. La clé service passe outre les règles de la base : le propriétaire est
 * donc trouvé ici (celui du jeton, ou le cockpit qu'il a accepté, même règle que my_cockpit()), et SupabaseCockpit le met dans
 * chaque requête. Marketing et Finance sont lus par les tables : leurs fonctions de lecture demandent une session.
 */
export function cockpitPortFor(session: Session, admin: NonNullable<ReturnType<typeof createAdminClient>>): CockpitPort {
  const me = session.profile.id, db = new SupabaseDb(admin, me), store = new SupabaseCockpit(admin, me, () => ownerFor(admin, me), () => null);
  return { store, facts: (window) => gatherFacts({ store, marketing: () => marketingFromTables(db), finance: (today) => financeFacts(new SupabaseFinance(admin, session), today, () => salesFromTables(db)) }, { window }) };
}
function demoCockpitPort(me: string): CockpitPort {
  const store = new DemoCockpit(me);
  return { store, facts: (window) => gatherFacts({ store, marketing: async () => demoAgency().marketing, finance: async () => demoAgency().finance }, { window }) };
}

/** Contexte d'un appel, au nom du compte du jeton. */
function contextFor(p: Profile, sys: Db, origin: string | null): ApiContext {
  const demo = !isSupabaseConfigured();
  const session: Session = { user: { id: p.id, email: p.email ?? "" }, profile: p, demo };
  const admin = demo ? null : createAdminClient();
  if (!demo && !admin) throw new Error("SUPABASE_SERVICE_ROLE_KEY manquante.");
  const base: Db = demo ? new MemoryDb(demoTables(), p.id, demoBag()) : new SupabaseDb(admin!, p.id);
  const studioStore = (via: string) => (demo ? new DemoStore(session, { via }) : new CockpitStore(admin!, session, via));
  const members = once(async () => (demo ? demoMembers(p) : teamOf(admin!)));
  const timezone = once(async () => (await publicMarketingSettings().catch(() => null))?.timezone || "Europe/Paris");
  return {
    account: { id: p.id, name: p.display_name?.trim() || p.email || "Administrateur" },
    // Liens vers l'app : l'adresse publique configurée (NEXT_PUBLIC_APP_URL), sinon celle de la requête.
    demo, appUrl: process.env.NEXT_PUBLIC_APP_URL?.trim() ? APP_URL.replace(/\/+$/, "") : origin ?? APP_URL, now: () => new Date(),
    store: studioStore(VIA), studioStore,
    db: withVia(base), systemDb: sys, members, timezone,
    cockpit: demo ? demoCockpitPort(p.id) : cockpitPortFor(session, admin!),
    logError: (line) => console.error(tk.redactTokens(line)),
    upcomingCalls: async (from, until): Promise<CallView[]> => {
      const r = await upcomingCalls({ db: base, session }, { now: from, until, team: await members() });
      return r.calls.map((c) => ({ debut: c.startsAt, fin: c.endsAt, titre: c.title, detail: c.detail, membre: c.memberName, source: c.source, origine: c.sourceDetail, lien_visio: c.joinUrl }));
    },
  };
}

/** Contexte de l'appel si le jeton est bon (signature, réglage actif, version, nombre aléatoire, créateur, compte toujours administrateur), sinon null. */
export async function cockpitContext(token: string, origin: string | null = null): Promise<ApiContext | null> {
  const key = serverKey(), sys = systemDb(), src = settingSource();
  if (!key || !sys || !src) return null;
  return tk.authenticate(token, {
    key,
    setting: () => tk.readSettingFrom(src),
    account: accountById,
    build: async (p) => contextFor(p, sys, origin),
  });
}

/* ─────────────────────────── Carte de Studio › Paramètres ─────────────────────────── */

/**
 * État de la carte. Le jeton n'y figure que masqué : il n'est envoyé en clair que sur « Afficher » ou « Copier »
 * (revealCockpitToken), et seulement à l'administrateur qui l'a créé (`mine`). Les autres administrateurs voient la
 * carte, peuvent couper l'accès ou remplacer le jeton (qui passe alors à leur nom), mais jamais le lire ni rallumer
 * un accès coupé. Indisponible : la raison est dite (clé service absente, table absente → migration 0002, base muette).
 */
export type CockpitCard =
  | { state: "unavailable"; reason: UnavailableReason; message: string }
  | { state: "none" }
  | { state: "ok"; masked: string; enabled: boolean; createdAt: string | null; createdBy: string | null; ownerOk: boolean; mine: boolean };
const unavailable = (reason: UnavailableReason): CockpitCard => ({ state: "unavailable", reason, message: UNAVAILABLE[reason] });
/** Erreur lue comme une indisponibilité (déjà expliquée, ou erreur brute de la base : jamais son texte). */
const reasonOf = (e: unknown): UnavailableReason => (e instanceof SettingUnavailable ? e.reason : unavailableReason({ message: e instanceof Error ? e.message : String(e), code: (e as { code?: string })?.code }));

const nameOf = (p: Profile | null) => (p ? p.display_name?.trim() || p.email || null : null);
const ownerName = async (id: string) => nameOf(await accountById(id).catch(() => null));
async function cardOf(setting: tk.CockpitSetting | null, key: Buffer, viewerId: string): Promise<CockpitCard> {
  if (!setting) return { state: "none" };
  const owner = setting.created_by ? await accountById(setting.created_by).catch(() => null) : null;
  return {
    state: "ok", masked: tk.maskedFor(key, setting, viewerId), enabled: setting.enabled, createdAt: setting.created_at,
    createdBy: nameOf(owner), ownerOk: tk.accountAllowed(owner), mine: setting.created_by === viewerId,
  };
}
function parts(): { key: Buffer; src: tk.SettingSource } {
  const key = serverKey(), src = settingSource();
  if (!key || !src) throw new SettingUnavailable("cle");
  return { key, src };
}
/** État de la carte pour cet administrateur. À n'appeler que pour un administrateur à accès complet (vérifié par l'appelant). */
export async function cockpitCard(viewerId: string): Promise<CockpitCard> {
  try { const p = parts(); return await cardOf(await tk.readSettingFrom(p.src), p.key, viewerId); }
  catch (e) {
    if (!(e instanceof SettingUnavailable)) logLine(`[api cockpit] réglage illisible : ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
    return unavailable(reasonOf(e));
  }
}
/** Une erreur inattendue (ni refus expliqué, ni conflit) ne sort jamais telle quelle : elle est journalisée et expliquée. */
async function safely<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch (e) {
    if (e instanceof SettingUnavailable || e instanceof tk.SettingConflict || (e instanceof Error && e.name === "Error" && !("code" in e))) throw e;
    logLine(`[api cockpit] réglage : ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`.slice(0, 300));
    throw new SettingUnavailable(reasonOf(e));
  }
}
/**
 * « Créer le jeton » puis « Remplacer le jeton » : version suivante et nouveau nombre aléatoire, au nom de cet
 * administrateur. L'ancien jeton cesse aussitôt de marcher. Refusé si le réglage a changé entre la lecture et l'écriture.
 */
export async function issueCockpitToken(adminId: string): Promise<{ card: CockpitCard; token: string }> {
  return safely(async () => {
    const p = parts();
    const next = await tk.issueSetting(p.src, adminId);
    return { card: await cardOf(next, p.key, adminId), token: tk.tokenFor(p.key, next) };
  });
}
/**
 * Le jeton en clair (« Afficher », « Copier »), seulement pour l'administrateur qui l'a créé : un co-administrateur qui
 * le copierait garderait l'accès après avoir été désactivé ou rétrogradé, sous le nom du créateur.
 */
export async function revealCockpitToken(viewerId: string): Promise<string> {
  return safely(async () => {
    const p = parts();
    const cur = await tk.readSettingFrom(p.src);
    const owner = cur?.created_by && cur.created_by !== viewerId ? await ownerName(cur.created_by) : null;
    return tk.revealToken(p.key, cur, viewerId, owner);
  });
}
/**
 * « Accès actif » : coupé, aucun jeton ne passe ; rallumé, le même jeton remarche. Couper : tout administrateur à accès
 * complet ; rallumer : seulement le créateur du jeton. Refusé si le jeton a changé entre-temps.
 */
export async function setCockpitEnabled(enabled: boolean, viewerId: string): Promise<CockpitCard> {
  return safely(async () => {
    const p = parts();
    return cardOf(await tk.toggleSetting(p.src, enabled === true, viewerId, ownerName), p.key, viewerId);
  });
}

/**
 * Le créateur du jeton perd l'accès complet, est désactivé ou supprimé : l'accès est coupé pour de bon. Sans cela, le
 * jeton (refusé tant que le compte n'est plus administrateur) remarcherait tout seul si le compte retrouvait ses droits.
 * Sans effet si ce compte n'est pas le créateur. Ne lève jamais : la gestion de l'équipe ne doit pas échouer pour ça.
 */
export async function cutCockpitIfCreator(memberId: string): Promise<void> {
  try {
    const p = parts();
    const cur = await tk.readSettingFrom(p.src);
    if (cur && cur.enabled && cur.created_by === memberId) await tk.toggleSetting(p.src, false, memberId, ownerName);
  } catch { /* réglage illisible ou changé entre-temps : le jeton reste refusé tant que le compte n'est pas administrateur */ }
}
