/**
 * Où vit le réglage du jeton du cockpit en production : la table app_settings (clé « cockpit_api »), lue et écrite avec
 * la clé service de Supabase seulement.
 *
 * Pourquoi cette table (supabase/migrations/0002_studio_v2.sql, et aucune migration suivante n'y touche) : la RLS y est
 * activée avec une seule politique, en LECTURE pour les membres de l'agence. Aucune politique d'écriture : un membre,
 * quel que soit son module (« Réglages marketing » compris), ne peut ni la modifier ni l'effacer ; seule la clé service
 * (hors RLS) l'écrit. Ce qu'un membre peut y lire (version, nombre aléatoire, créateur) ne suffit pas à fabriquer le
 * jeton : il faut la clé du serveur (voir token.ts). La table marketing_settings, elle, est écrivable par le module
 * « Réglages marketing » : elle n'est jamais lue ici, un ancien réglage qui y serait resté est ignoré.
 *
 * Chaque écriture est conditionnelle sur la ligne lue (updated_at, et le nombre aléatoire du jeton s'il est lisible) :
 * un clic concurrent ne remet jamais une ancienne version. Table absente (migration 0002 pas passée) : message clair.
 *
 * Sans dépendance serveur (le client Supabase est injecté) : vérifiable hors ligne (scripts/cockpit-api-selfcheck.ts).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { MIGRATION_FILES, classifyInfra, migrationFor } from "@/lib/infra-errors";
import { SETTING_KEY, parseSetting, redactTokens, type SettingSource } from "./token";

export const SETTINGS_TABLE = "app_settings";

/** Pourquoi l'accès API n'est pas disponible : clé service absente, table absente, écriture refusée, base injoignable. */
export type UnavailableReason = "cle" | "table" | "refus" | "base";
const MIGRATION = MIGRATION_FILES[migrationFor("table", SETTINGS_TABLE) ?? "0002"];
export const UNAVAILABLE: Record<UnavailableReason, string> = {
  cle: "L'accès API n'est pas disponible : la clé service de Supabase (SUPABASE_SERVICE_ROLE_KEY) manque chez l'hébergeur.",
  table: `L'accès API n'est pas disponible : la table « ${SETTINGS_TABLE} » manque dans ta base. Dans Supabase → SQL Editor, exécute supabase/migrations/${MIGRATION} (puis les migrations suivantes, dans l'ordre), et recharge la page.`,
  refus: "L'accès API n'est pas disponible : la base a refusé l'opération. Vérifie que SUPABASE_SERVICE_ROLE_KEY est bien la clé « service_role » de ton projet Supabase.",
  base: "L'accès API n'est pas disponible : la base ne répond pas. Recharge la page dans un instant.",
};
export class SettingUnavailable extends Error {
  constructor(public readonly reason: UnavailableReason) { super(UNAVAILABLE[reason]); this.name = "SettingUnavailable"; }
}
/** Raison d'une erreur de la base, pour l'expliquer (jamais son texte brut). */
export function unavailableReason(error: { message?: string; code?: string }): UnavailableReason {
  const infra = classifyInfra(error.code, error.message ?? "");
  return infra?.kind === "table" || infra?.kind === "column" ? "table" : infra?.kind === "permission" || infra?.kind === "policy" ? "refus" : "base";
}

export function appSettingsSource(admin: Pick<SupabaseClient, "from">, log: (line: string) => void = () => undefined): SettingSource {
  const fail = (what: string, error: { message?: string; code?: string }): never => {
    log(`[api cockpit] réglage ${what} : ${redactTokens(`${error.code ?? ""} ${error.message ?? ""}`.trim()).slice(0, 300)}`);
    throw new SettingUnavailable(unavailableReason(error));
  };
  return {
    async read() {
      const { data, error } = await admin.from(SETTINGS_TABLE).select("value, updated_at").eq("key", SETTING_KEY).maybeSingle();
      if (error) return fail("illisible", error);
      return data ? { raw: (data as { value: unknown }).value, stamp: String((data as { updated_at: unknown }).updated_at) } : null;
    },
    async write(seen, next) {
      const updated_at = new Date().toISOString();
      if (!seen) {
        // Création : échoue si la ligne existe déjà (clé primaire), jamais d'écrasement.
        const { error } = await admin.from(SETTINGS_TABLE).insert({ key: SETTING_KEY, value: next, updated_at });
        if (error) return error.code === "23505" ? false : fail("non enregistré", error);
        return true;
      }
      // Mise à jour : seulement la ligne lue (même instant d'écriture, même nombre aléatoire). Sinon aucune ligne touchée.
      let q = admin.from(SETTINGS_TABLE).update({ value: next, updated_at }).eq("key", SETTING_KEY).eq("updated_at", seen.stamp);
      const cur = parseSetting(seen.raw);
      if (cur) q = q.eq("value->>nonce", cur.nonce);
      const { data, error } = await q.select("key").maybeSingle();
      if (error) return fail("non enregistré", error);
      return !!data;
    },
  };
}
