import "server-only";
import { hasFullAccess, sanitizePermissions } from "@/lib/permissions";
import { StoreError } from "@/lib/data/store";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DemoCockpit, demoHealthMark, demoHealthOwner } from "./demo-store";
import { HEALTH_KEYS } from "./health";
import { healthLimits, type HealthDeps } from "./health-http";
import type { CockpitStore } from "./store";
import { SupabaseCockpit } from "./supabase-store";

const check = <T,>({ data, error }: { data: T; error: { message: string; code?: string } | null }): T => { if (error) throw new StoreError(error.message, error.code || "DB"); return data; };

/**
 * Accès du lien santé. Pas de session ici : la clé service écrit, pour le seul propriétaire de la clé, et seulement des
 * mesures de santé. Le compte est relu à chaque envoi : un administrateur retiré n'a plus de lien santé.
 */
export function healthAccess(admin: SupabaseClient | null, demo: boolean): Pick<HealthDeps, "find" | "hashes" | "write" | "mark"> {
  const store = (owner: string): CockpitStore => (demo ? new DemoCockpit(owner) : new SupabaseCockpit(admin!, owner, async () => owner, () => null));
  const service = () => { if (!admin) throw new StoreError("service_key_missing"); return admin; };
  return {
    async find(hash) {
      if (demo) { const owner = demoHealthOwner(hash); return owner ? { owner, hash } : null; }
      const row = check(await service().from("cockpit_connections").select("owner_id,secret").eq("provider", "sante").eq("secret", hash).maybeSingle());
      if (!row) return null;
      const p = check(await service().from("profiles").select("role,permissions,disabled_at").eq("id", row.owner_id).maybeSingle());
      if (!p || p.disabled_at || !hasFullAccess({ role: p.role, permissions: sanitizePermissions(p.permissions) })) return null;
      return { owner: row.owner_id as string, hash: row.secret as string };
    },
    async hashes() {
      if (demo) return [];
      return (check(await service().from("cockpit_connections").select("secret").eq("provider", "sante").limit(200)) ?? []).map((r) => String(r.secret));
    },
    async write(owner, rows) {
      const health = rows.filter((r) => HEALTH_KEYS.includes(r.key));
      await store(owner).putMeasures(health.map(({ key, day, value, max, fill }) => ({ key, account: "", day, value, source: "sante" as const, max, fill })));
    },
    async mark(owner, hash, error, got) {
      const account = got?.slice(0, 160) || null;
      if (demo) return demoHealthMark(owner, hash, error, account);
      // `secret` dans le filtre : une clé remplacée pendant l'envoi ne marque pas la nouvelle connexion.
      check(await service().from("cockpit_connections").update(error ? { last_error: error } : { last_error: null, last_sync_at: new Date().toISOString(), account }).eq("owner_id", owner).eq("provider", "sante").eq("secret", hash).select("provider"));
    },
  };
}
export const healthDeps = (): HealthDeps => ({ ...healthAccess(createAdminClient(), !isSupabaseConfigured()), limits: healthLimits(), now: () => new Date(), logError: (line) => console.error(line) });
