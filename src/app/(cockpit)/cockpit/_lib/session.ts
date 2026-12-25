import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getSession } from "@/lib/auth/session";
import type { Session } from "@/lib/data/store";
import { canAccessSpace, homeFor } from "@/lib/permissions";

/** Entrer dans le Cockpit : administrateur à accès complet. Les autres sont renvoyés chez eux, un membre limité au hub, qui dit pourquoi. */
export const cockpitSession = cache(async (): Promise<Session> => {
  const session = await getSession();
  if (!session) redirect("/login?next=/cockpit");
  if (session.profile.role !== "agency") redirect(homeFor(session.profile));
  if (!canAccessSpace(session.profile, "cockpit")) redirect("/hub?refuse=cockpit");
  return session;
});
