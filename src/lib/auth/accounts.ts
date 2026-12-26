import "server-only";
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { APP_URL } from "@/lib/supabase/env";

/**
 * Comptes de connexion (Supabase Auth), lus et créés avec la clé service : ce que partagent les invitations de Marketing
 * et de Finance. Le droit d'inviter est vérifié par l'appelant, avant.
 */
export type AdminClient = SupabaseClient;

export function serviceClient(): AdminClient {
  const a = createAdminClient();
  if (!a) throw new Error("La variable SUPABASE_SERVICE_ROLE_KEY n'est pas lue sur l'hébergeur.");
  return a;
}
/** Adresse de retour donnée à Supabase (elle ne sert que si l'on doit garder son lien brut). */
export const redirectTo = () => `${APP_URL}/auth/callback`;

/** Compte de connexion d'un profil. null : il n'existe plus. undefined : lecture impossible. */
export async function authUser(a: AdminClient, id: string) {
  try { const { data, error } = await a.auth.admin.getUserById(id); return error ? undefined : data.user ?? null; } catch { return undefined; }
}

/** Compte créé par cet appel (et jamais utilisé) : seul cas où l'on peut le supprimer en cas d'échec. */
export const createdNow = (u: { created_at?: string; last_sign_in_at?: string | null }) => !u.last_sign_in_at && Date.now() - Date.parse(u.created_at ?? "") < 10 * 60_000;
export async function dropAccount(a: AdminClient, id: string): Promise<boolean> {
  try { const { error } = await a.auth.admin.deleteUser(id); return !error; } catch { return false; }
}

/**
 * Compte repris : quelqu'un a pu s'inscrire avant, avec cette adresse et un mot de passe à lui. Ce mot de passe marcherait dès
 * que la vraie personne ouvre son lien. On le remplace donc par un autre, que personne ne connaît (les anciens liens et
 * sessions tombent aussi). À faire avant de créer le lien : ce changement l'annulerait.
 */
export async function forgetPassword(a: AdminClient, id: string): Promise<void> {
  const { error } = await a.auth.admin.updateUserById(id, { password: `${randomBytes(30).toString("base64url")}aA1!` });
  if (error) throw error;
}
