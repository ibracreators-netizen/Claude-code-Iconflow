import "server-only";
import { authUser, createdNow, dropAccount, forgetPassword, redirectTo, serviceClient } from "@/lib/auth/accounts";
import { confirmLink, type ConfirmType } from "@/lib/auth/confirm-link";
import { demoFinanceTables } from "@/lib/data/demo-store";
import { StoreError, type Session } from "@/lib/data/store";
import type { Profile } from "@/lib/data/types";
import { isMailerConfigured, sendEmail } from "@/lib/email/mailer";
import { financeInviteEmail, magicLinkEmail, type EmailContent } from "@/lib/email/templates";
import { explainInviteError, redirectRefused, type InviteProblem } from "@/lib/marketing/invite-errors";
import { canAccess, sanitizeFinancePermissions } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { APP_URL } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { checkFinanceInvite, explainFinanceError, financeAccountProblem, financePages, MAX_NAME, NO_FINANCE_PAGE, type FinanceInviteOutcome } from "./team-errors";

/**
 * Accès à IconFlow Finance : les comptes « Comptable » (profiles.role = 'finance'), gérés par l'administrateur à accès
 * complet et par lui seul. Un tel compte n'ouvre que Finance, seulement les pages cochées, et n'est rattaché à aucun client.
 * Chaque fonction revérifie le droit : elles écrivent avec la clé service, que la base ne filtre pas.
 */
export interface FinanceMember {
  id: string; name: string; email: string | null; avatar: string | null; pages: string[]; disabled: boolean;
  /** Dernière connexion. null : jamais connecté (invitation en attente). undefined : on n'a pas pu le lire. */
  last_sign_in?: string | null;
}
/** Administrateur à accès complet : il ouvre Finance sans invitation. Affiché pour information. */
export interface FinanceAdmin { id: string; name: string; email: string | null; avatar: string | null }
export interface FinanceInvite { name: string; email: string; pages?: string[] | null; message?: string | null; /** Reprendre un compte inactif qui porte déjà cette adresse. */ reuse?: boolean }

type Row = Pick<Profile, "id" | "role" | "display_name" | "email" | "disabled_at" | "avatar_url" | "client_id"> & { permissions: unknown };
const FIELDS = "id, role, display_name, email, permissions, disabled_at, avatar_url, client_id, created_at";
const nameOf = (p: Pick<Row, "display_name" | "email">) => p.display_name?.trim() || p.email || "Sans nom";

function assertAdmin(s: Session): void {
  if (!canAccess(s.profile, "finance_equipe")) throw new Error("L'équipe de Finance est réservée à l'administrateur.");
}

/** Les comptables, et les administrateurs qui ouvrent aussi Finance. Une lecture ratée lève une erreur, jamais une liste vide. */
export async function financeTeam(session: Session): Promise<{ members: FinanceMember[]; admins: FinanceAdmin[] }> {
  assertAdmin(session);
  let rows: Row[];
  const a = session.demo ? null : createAdminClient();
  if (session.demo) rows = demoFinanceTables().profiles;
  else {
    const { data, error } = await (await createClient()).from("profiles").select(FIELDS).in("role", ["finance", "agency"]).order("created_at");
    if (error) throw new StoreError(error.message, error.code);
    rows = (data ?? []) as Row[];
  }
  const members = await Promise.all(rows.filter((p) => p.role === "finance").map(async (p): Promise<FinanceMember> => {
    const u = a ? await authUser(a, p.id) : undefined;
    return { id: p.id, name: nameOf(p), email: p.email, avatar: p.avatar_url, pages: sanitizeFinancePermissions(p.permissions), disabled: !!p.disabled_at, last_sign_in: u === undefined ? undefined : u?.last_sign_in_at ?? null };
  }));
  const admins = rows.filter((p) => p.role === "agency" && p.permissions == null && !p.disabled_at).map((p) => ({ id: p.id, name: nameOf(p), email: p.email, avatar: p.avatar_url }));
  return { members, admins };
}

/* ─── Invitation ───────────────────────────────────────────────────────── */

const failed = (problem: InviteProblem): FinanceInviteOutcome => ({ status: "erreur", problem });

/** Envoie l'e-mail si l'app sait envoyer ; sinon, ou si l'envoi échoue, remet le lien à l'administrateur. */
async function deliver(kind: "invitation" | "connexion", m: { id: string; name: string; email: string }, link: string, email: EmailContent): Promise<FinanceInviteOutcome> {
  const base = { kind, memberId: m.id, name: m.name, email: m.email };
  if (!isMailerConfigured()) return { status: "lien", ...base, link, reason: "pas_d_envoi" };
  try { await sendEmail({ to: m.email, ...email }); return { status: "envoye", ...base }; }
  catch (e) { return { status: "lien", ...base, link, reason: "envoi_echoue", detail: e instanceof Error ? e.message : null }; }
}

/** L'adresse de retour ne compte que si l'on a dû garder le lien brut de Supabase (sans empreinte de jeton). */
const badRedirect = (link: string, props: { action_link: string; redirect_to?: string | null }): InviteProblem | null =>
  link === props.action_link && redirectRefused(redirectTo(), props.redirect_to) ? { ...explainInviteError(new Error("redirect_to not allowed"), { redirect: redirectTo() }), technical: null } : null;

/**
 * Invite un comptable, par le même chemin que Marketing :
 *   0. la base connaît Finance, et l'adresse n'appartient à aucun autre compte (sinon refus clair, jamais de fusion) ;
 *   1. lien généré par Supabase, qui crée le compte de connexion sans envoyer d'e-mail ;
 *   2. fiche posée (rôle, pages cochées, aucun client) ; si elle échoue, le compte tout juste créé est supprimé ;
 *   3. e-mail envoyé par l'app, ou lien remis à l'administrateur.
 * Ne lève jamais : toute erreur devient un message simple, avec quoi faire.
 */
export async function inviteFinanceMember(inviter: Session, input: FinanceInvite): Promise<FinanceInviteOutcome> {
  const email = String(input.email ?? "").trim().toLowerCase(), name = String(input.name ?? "").trim(), message = String(input.message ?? "").trim();
  const ctx = { redirect: redirectTo() };
  try {
    assertAdmin(inviter);
    const bad = checkFinanceInvite({ name, email, pages: input.pages, message });
    if (bad) return failed(bad);
    const a = serviceClient();
    const ready = await a.from("finance_settings").select("key").limit(1);
    if (ready.error) throw ready.error;
    const found = await a.from("profiles").select(FIELDS).ilike("email", email.replace(/[\\%_]/g, "\\$&")).limit(1);
    if (found.error) throw found.error;
    const existing = (found.data?.[0] ?? null) as Row | null;
    let reused: string | null = null, confirmed = false;
    if (existing) {
      const u = await authUser(a, existing.id);
      const problem = financeAccountProblem({ ...existing, disabled: !!existing.disabled_at, signedIn: u === undefined ? null : !!u?.last_sign_in_at });
      if (!(input.reuse && problem.fix === "reprendre")) return failed(problem);
      reused = existing.id; confirmed = !!u?.email_confirmed_at;
    }
    const type: ConfirmType = confirmed ? "magiclink" : "invite";
    const newLink = () => (confirmed
      ? a.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo: ctx.redirect } })
      : a.auth.admin.generateLink({ type: "invite", email, options: { data: { full_name: name, invited_by: inviter.user.id }, redirectTo: ctx.redirect } }));
    let gen = await newLink();
    if (gen.error) return failed(explainFinanceError(gen.error, ctx));
    const user = gen.data.user, fresh = !reused && createdNow(user);
    if (reused && user.id !== reused) return failed(financeAccountProblem({ id: user.id, role: "client", client_id: null, permissions: null, disabled: false, signedIn: null }));
    if (!reused && !fresh) {
      // Compte de connexion antérieur, jamais confirmé : on ne touche à sa fiche que si elle n'ouvre rien.
      const prior = await a.from("profiles").select(FIELDS).eq("id", user.id).maybeSingle();
      if (prior.error) throw prior.error;
      const p = prior.data as Row | null;
      if (p && !(p.role === "client" && !p.client_id && !p.disabled_at)) return failed(financeAccountProblem({ ...p, disabled: !!p.disabled_at, signedIn: false }));
    }
    if (!fresh) {
      await forgetPassword(a, user.id);
      gen = await newLink();
      if (gen.error) return failed(explainFinanceError(gen.error, ctx));
    }
    const link = confirmLink(APP_URL, gen.data.properties, type, firstPage(confirmed)), refused = badRedirect(link, gen.data.properties);
    if (refused) { if (fresh) await dropAccount(a, user.id); return failed(refused); }
    // La fiche créée à l'inscription est un compte « client » sans espace : on la remplace par celle du comptable.
    const { error } = await a.from("profiles").upsert({ id: user.id, role: "finance", permissions: financePages(input.pages), client_id: null, title: "Comptable", display_name: name, email, invited_by: inviter.user.id });
    if (error) {
      const problem = explainFinanceError(error, ctx), dropped = fresh && (await dropAccount(a, user.id));
      return failed(fresh && !dropped ? { ...problem, help: `${problem.help.replace(" Aucun compte n'a été créé.", "")} Le compte de connexion créé n'a pas pu être supprimé : supprime-le dans Supabase (Authentication › Users) avant de réessayer.` } : problem);
    }
    return deliver("invitation", { id: user.id, name, email }, link, financeInviteEmail({ name, inviter: inviter.profile.display_name, message, link }));
  } catch (e) {
    return failed(explainFinanceError(e, ctx));
  }
}
/** Première page après le lien : choisir son mot de passe, puis Finance. Un lien d'invitation passe déjà par ce choix. */
const firstPage = (confirmed: boolean) => (confirmed ? "/bienvenue?next=/finance" : "/finance");

/**
 * Nouveau lien pour un comptable : son invitation s'il ne s'est jamais connecté (l'ancien lien ne sert plus), sinon un
 * lien de connexion, valable une heure. Rien ne change dans ses pages.
 */
export async function resendFinanceInvite(inviter: Session, id: string): Promise<FinanceInviteOutcome> {
  const ctx = { redirect: redirectTo() };
  try {
    assertAdmin(inviter);
    const a = serviceClient(), row = await financeRow(a, id), name = nameOf(row);
    if (row.disabled_at) return failed({ code: "deja_retire", memberId: id, fix: "retablir", title: "Son accès est coupé.", help: "Rétablis d'abord son accès, puis renvoie le lien." });
    const u = await authUser(a, id);
    if (u === undefined) throw new Error("Lecture du compte de connexion impossible.");
    if (!u) return failed({ code: "email_connexion", title: "Ce compte n'a plus de connexion.", help: "Supprime-le, puis invite la personne de nouveau." });
    // L'adresse du compte de connexion, jamais celle de la fiche : le lien ouvre toujours le compte visé, et lui seul.
    if (!u.email) return failed({ code: "email_invalide", title: "Ce compte n'a pas d'adresse e-mail.", help: "Supprime-le, puis invite la personne de nouveau." });
    const seen = !!u.last_sign_in_at, confirmed = !!u.email_confirmed_at, type: ConfirmType = confirmed ? "magiclink" : "invite";
    const gen = await a.auth.admin.generateLink({ type, email: u.email, options: { redirectTo: ctx.redirect } });
    if (gen.error) return failed(explainFinanceError(gen.error, ctx));
    if (gen.data.user.id !== id) return failed({ code: "email_connexion", title: "Cette adresse mène à un autre compte.", help: "Aucun lien n'a été envoyé. Supprime ce compte, puis invite la personne de nouveau." });
    const link = confirmLink(APP_URL, gen.data.properties, type, seen ? "/finance" : firstPage(confirmed));
    const refused = badRedirect(link, gen.data.properties);
    if (refused) return failed(refused);
    return deliver(seen ? "connexion" : "invitation", { id, name, email: u.email }, link,
      seen ? magicLinkEmail({ name: row.display_name, link, tone: "tu", app: "IconFlow Finance" }) : financeInviteEmail({ name: row.display_name, inviter: inviter.profile.display_name, link }));
  } catch (e) {
    return failed(explainFinanceError(e, ctx));
  }
}

/* ─── Modifier, couper, supprimer ──────────────────────────────────────── */

type Db = Pick<ReturnType<typeof serviceClient>, "from">;
/** La fiche visée, si c'est bien un comptable : aucune de ces actions ne touche un autre compte. */
async function financeRow(db: Db, id: string): Promise<Row> {
  const { data, error } = await db.from("profiles").select(FIELDS).eq("id", id).maybeSingle();
  if (error && error.code !== "22P02") throw new StoreError(error.message, error.code); // 22P02 : identifiant mal formé, donc aucun compte
  const row = data as Row | null;
  if (!row || row.role !== "finance") throw new Error("Ce compte n'est pas (ou plus) un compte Finance. Actualise la page.");
  return row;
}

export interface FinanceMemberPatch { name?: string; pages?: string[]; disabled?: boolean }
/** Vérifie la demande et la traduit en colonnes de la fiche. */
function patchValues(patch: FinanceMemberPatch): Partial<Pick<Profile, "display_name" | "permissions" | "disabled_at">> {
  const v: Partial<Pick<Profile, "display_name" | "permissions" | "disabled_at">> = {};
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    if (!name) throw new Error("Indique le nom du comptable.");
    if (name.length > MAX_NAME) throw new Error(`Ce nom est trop long : ${MAX_NAME} caractères au maximum.`);
    v.display_name = name;
  }
  if (patch.pages !== undefined) {
    const pages = sanitizeFinancePermissions(patch.pages);
    if (!pages.length) throw new Error(`${NO_FINANCE_PAGE.title} ${NO_FINANCE_PAGE.help}`);
    v.permissions = pages;
  }
  if (patch.disabled !== undefined) v.disabled_at = patch.disabled ? new Date().toISOString() : null;
  return v;
}

/** Change le nom ou les pages d'un comptable, coupe ou rétablit son accès. Effet immédiat, même s'il est connecté. */
export async function updateFinanceMember(admin: Session, id: string, patch: FinanceMemberPatch): Promise<void> {
  assertAdmin(admin);
  const values = patchValues(patch);
  if (!Object.keys(values).length) return;
  if (admin.demo) {
    const row = demoFinanceTables().profiles.find((p) => p.id === id && p.role === "finance");
    if (!row) throw new Error("Ce compte n'est pas (ou plus) un compte Finance. Actualise la page.");
    Object.assign(row, values);
    return;
  }
  // Sans la clé service, la base accepte aussi l'administrateur (règle profiles_finance_admin_only).
  const a = createAdminClient(), db: Db = a ?? (await createClient());
  const row = await financeRow(db, id);
  // Rétablir : on lève d'abord le blocage de connexion. S'il résiste, rien n'a changé et le bouton reste là.
  if (patch.disabled === false && row.disabled_at && a) {
    const { error } = await a.auth.admin.updateUserById(id, { ban_duration: "none" });
    if (error) throw new Error("Son accès n'a pas pu être rétabli. Réessaie dans un instant.");
  }
  const { data, error } = await db.from("profiles").update(values).eq("id", id).eq("role", "finance").select("id");
  if (error) throw new StoreError(error.message, error.code);
  if (!data?.length) throw new Error("Rien n'a été enregistré. Actualise la page, puis réessaie.");
  // Couper : la base refuse déjà tout (disabled_at) ; le blocage empêche en plus de se reconnecter.
  if (patch.disabled && a) await a.auth.admin.updateUserById(id, { ban_duration: "876000h" }).catch(() => undefined);
}

/** Supprime le compte pour de bon. Les factures, paiements et dépenses qu'il a saisis restent. */
export async function deleteFinanceMember(admin: Session, id: string): Promise<void> {
  assertAdmin(admin);
  if (admin.demo) throw new Error("En démonstration, le compte d'essai ne se supprime pas.");
  const a = serviceClient();
  await financeRow(a, id);
  // Même fonction que Studio › Équipe : elle détache le compte de tout ce qu'il a créé, puis supprime sa fiche.
  const { error } = await (await createClient()).rpc("agency_delete_member", { p_member_id: id });
  if (error) throw new StoreError(error.message, error.code);
  const { error: left } = await a.auth.admin.deleteUser(id);
  if (left && !/not.?found/i.test(left.message)) throw new Error("La fiche est supprimée, mais le compte de connexion est resté : supprime-le dans Supabase (Authentication › Users) pour pouvoir réutiliser cette adresse.");
}
