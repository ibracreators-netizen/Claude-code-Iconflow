import "server-only";
import { redirect } from "next/navigation";
import { financeNav } from "@/components/layout/nav";
import { getSession } from "@/lib/auth/session";
import type { Session } from "@/lib/data/store";
import { canAccess, canAccessSpace, homeFor, type ModuleKey } from "@/lib/permissions";

/**
 * Qui entre dans Finance, et sur quelle page. Sans connexion : la page de connexion. Un client ou un commercial : chez lui.
 * Un membre de Studio à droits limités : le hub, qui dit pourquoi. `module` : le droit que demande la page ; s'il manque, on
 * ouvre la première page permise, jamais celle qui vient d'être refusée (pas de boucle).
 */
export async function financeSession(module?: ModuleKey): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login?next=/finance");
  const { profile } = session;
  if (profile.role === "client" || profile.role === "marketing") redirect(homeFor(profile));
  if (!canAccessSpace(profile, "finance")) redirect("/hub?refuse=finance");
  if (module && !canAccess(profile, module)) {
    const other = financeNav.flatMap((g) => g.items).find((i) => i.module && i.module !== module && canAccess(profile, i.module as ModuleKey));
    redirect(other?.href ?? "/hub?refuse=finance");
  }
  return session;
}
