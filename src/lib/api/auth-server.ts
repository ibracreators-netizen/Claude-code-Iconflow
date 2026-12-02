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
import { teamForSystem } from "@/lib/marketing/team-system";
import { upcomingCalls } from "@/lib/marketing/dashboard-server";
import { publicMarketingSettings } from "@/lib/marketing/public";
import type { MarketingRole, Member } from "@/lib/marketing/types";
import { CockpitStore } from "./cockpit-store";
import { VIA, withVia, type ApiContext, type CallView } from "./resources";
import * as tk from "./token";

/*
 * Jeton du cockpit, côté serveur : le secret, le réglage (version, actif, créateur) gardé dans marketing_settings avec la
 * clé service, le contexte d'un appel (Studio et Marketing au nom du compte du jeton) et ce dont la carte de Studio ›
 * Paramètres a besoin. La logique pure (format, signature, vérification) est dans token.ts.
 */

/** Secret serveur : la clé service de Supabase en ligne ; un secret fixe de démo sans base. null : clé absente chez l'hébergeur. */
function secret(): string | null {
  if (!isSupabaseConfigured()) return tk.DEMO_SECRET;
  const k = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  return k.length >= 20 ? k : null;
}
async function readSetting(db: Db): Promise<tk.CockpitSetting | null> { return tk.parseSetting(await db.setting(tk.SETTING_KEY)); }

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

/** Contexte d'un appel, au nom du compte du jeton. */
function contextFor(p: Profile, sys: Db, origin: string | null): ApiContext {
  const demo = !isSupabaseConfigured();
  const session: Session = { user: { id: p.id, email: p.email ?? "" }, profile: p, demo };
  const admin = demo ? null : createAdminClient();
  if (!demo && !admin) throw new Error("SUPABASE_SERVICE_ROLE_KEY manquante.");
  const base: Db = demo ? new MemoryDb(demoTables(), p.id, demoBag()) : new SupabaseDb(admin!, p.id);
  const members = once(async () => (demo ? demoMembers(p) : teamForSystem()));
  const timezone = once(async () => (await publicMarketingSettings().catch(() => null))?.timezone || "Europe/Paris");
  return {
    account: { id: p.id, name: p.display_name?.trim() || p.email || "Administrateur" },
    // Liens vers l'app : l'adresse publique configurée (NEXT_PUBLIC_APP_URL), sinon celle de la requête.
    demo, appUrl: process.env.NEXT_PUBLIC_APP_URL?.trim() ? APP_URL.replace(/\/+$/, "") : origin ?? APP_URL, now: () => new Date(),
    store: demo ? new DemoStore(session, { via: VIA }) : new CockpitStore(admin!, session, VIA),
    db: withVia(base), systemDb: sys, members, timezone,
    logError: (line) => console.error(tk.redactTokens(line)),
    upcomingCalls: async (from, until): Promise<CallView[]> => {
      const r = await upcomingCalls({ db: base, session }, { now: from, until, team: await members() });
      return r.calls.map((c) => ({ debut: c.startsAt, fin: c.endsAt, titre: c.title, detail: c.detail, membre: c.memberName, source: c.source, origine: c.sourceDetail, lien_visio: c.joinUrl }));
    },
  };
}

/** Contexte de l'appel si le jeton est bon (signature, réglage actif, version, créateur, compte toujours administrateur), sinon null. */
export async function cockpitContext(token: string, origin: string | null = null): Promise<ApiContext | null> {
  const s = secret(), sys = systemDb();
  if (!s || !sys) return null;
  return tk.authenticate(token, {
    key: tk.deriveKey(s),
    setting: () => readSetting(sys),
    account: accountById,
    build: async (p) => contextFor(p, sys, origin),
  });
}

/* ─────────────────────────── Carte de Studio › Paramètres ─────────────────────────── */

/** État de la carte. Le jeton n'y figure que masqué : il n'est envoyé en clair que sur « Afficher » ou « Copier » (revealCockpitToken). */
export type CockpitCard =
  | { state: "unavailable" }
  | { state: "none" }
  | { state: "ok"; masked: string; enabled: boolean; createdAt: string | null; createdBy: string | null; ownerOk: boolean };
export const UNAVAILABLE = "L'accès API n'est pas disponible : la clé service de Supabase (SUPABASE_SERVICE_ROLE_KEY) manque chez l'hébergeur, ou la base ne répond pas.";

async function cardOf(setting: tk.CockpitSetting | null, key: Buffer): Promise<CockpitCard> {
  if (!setting) return { state: "none" };
  const owner = setting.created_by ? await accountById(setting.created_by).catch(() => null) : null;
  return {
    state: "ok", masked: tk.maskToken(tk.tokenFor(key, setting)), enabled: setting.enabled, createdAt: setting.created_at,
    createdBy: owner ? owner.display_name?.trim() || owner.email || null : null, ownerOk: tk.accountAllowed(owner),
  };
}
async function parts(): Promise<{ key: Buffer; db: Db } | null> {
  const s = secret(), db = systemDb();
  return s && db ? { key: tk.deriveKey(s), db } : null;
}
/** État de la carte. À n'appeler que pour un administrateur à accès complet (vérifié par l'appelant). */
export async function cockpitCard(): Promise<CockpitCard> {
  const p = await parts();
  if (!p) return { state: "unavailable" };
  try { return await cardOf(await readSetting(p.db), p.key); }
  catch (e) { console.error("[api cockpit] réglage illisible :", tk.redactTokens(e instanceof Error ? e.message : String(e))); return { state: "unavailable" }; }
}
/** « Créer le jeton » puis « Remplacer le jeton » : version suivante, au nom de cet administrateur. L'ancien jeton cesse aussitôt de marcher. */
export async function issueCockpitToken(adminId: string): Promise<{ card: CockpitCard; token: string }> {
  const p = await parts();
  if (!p) throw new Error(UNAVAILABLE);
  const next = tk.nextSetting(await readSetting(p.db), adminId);
  await p.db.saveSetting(tk.SETTING_KEY, next);
  return { card: await cardOf(next, p.key), token: tk.tokenFor(p.key, next) };
}
/** Le jeton en clair (« Afficher », « Copier »). À n'appeler que pour un administrateur à accès complet (vérifié par l'appelant). */
export async function revealCockpitToken(): Promise<string> {
  const p = await parts();
  if (!p) throw new Error(UNAVAILABLE);
  const cur = await readSetting(p.db);
  if (!cur) throw new Error("Crée d'abord le jeton.");
  return tk.tokenFor(p.key, cur);
}
/** « Accès actif » : coupé, aucun jeton ne passe ; rallumé, le même jeton remarche. */
export async function setCockpitEnabled(enabled: boolean): Promise<CockpitCard> {
  const p = await parts();
  if (!p) throw new Error(UNAVAILABLE);
  const cur = await readSetting(p.db);
  if (!cur) throw new Error("Crée d'abord le jeton.");
  const next = { ...cur, enabled: enabled === true };
  await p.db.saveSetting(tk.SETTING_KEY, next);
  return cardOf(next, p.key);
}
