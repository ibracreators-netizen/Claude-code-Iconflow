import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getSession } from "@/lib/auth/session";
import { demoFinanceTables } from "@/lib/data/demo-store";
import { StoreError, type Session } from "@/lib/data/store";
import { canAccessSpace, hasFullAccess, homeFor } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { DemoCockpit } from "./demo-store";
import type { CockpitStore } from "./store";
import { SupabaseCockpit, sessionOwner } from "./supabase-store";

export interface Cockpit { session: Session; store: CockpitStore }

const cockpitFor = cache(async (): Promise<Cockpit | null> => {
  const session = await getSession();
  if (!session) return null;
  const me = session.user.id;
  if (session.demo || !isSupabaseConfigured()) return { session, store: new DemoCockpit(me, () => demoFinanceTables().profiles.filter((p) => hasFullAccess(p) && !p.disabled_at).map((p) => ({ id: p.id, name: p.display_name?.trim() || "Administrateur", email: p.email ?? null }))) };
  const sb = await createClient();
  // Le propriétaire vient de my_cockpit() : le compte connecté, ou celui dont il a accepté le cockpit.
  return { session, store: new SupabaseCockpit(sb, me, () => sessionOwner(sb), createAdminClient) };
});

/**
 * Page du Cockpit : un administrateur à accès complet, et lui seul. Un client, un commercial ou un comptable est renvoyé chez
 * lui ; un membre de Studio à droits limités, au hub, qui dit pourquoi.
 */
export async function requireCockpit(): Promise<Cockpit> {
  const c = await cockpitFor();
  if (!c) redirect("/login?next=/cockpit");
  if (canAccessSpace(c.session.profile, "cockpit")) return c;
  redirect(c.session.profile.role === "agency" ? "/hub?refuse=cockpit" : homeFor(c.session.profile));
}
/** Le même droit, pour une server action : refuse au lieu de rediriger. */
export async function getCockpitStore(): Promise<CockpitStore> {
  const c = await cockpitFor();
  if (!c) throw new StoreError("not_authenticated");
  if (!canAccessSpace(c.session.profile, "cockpit")) throw new StoreError("admin_only");
  return c.store;
}
