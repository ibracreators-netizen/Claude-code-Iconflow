"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { run } from "@/lib/actions/result";
import { getSession } from "@/lib/auth/session";
import type { Session } from "@/lib/data/store";
import { deleteFinanceMember, inviteFinanceMember, resendFinanceInvite, updateFinanceMember, type FinanceInvite, type FinanceMemberPatch } from "@/lib/finance/team";
import { checkFinanceInvite, type FinanceInviteOutcome } from "@/lib/finance/team-errors";
import { canAccess } from "@/lib/permissions";

/**
 * Équipe et accès de Finance. Réservé à l'administrateur à accès complet : ni un comptable, ni un membre de Studio qui a
 * « Équipe ». Le droit est vérifié ici et une seconde fois dans src/lib/finance/team.ts.
 */
async function adminSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login?next=/finance/reglages/equipe");
  if (!canAccess(session.profile, "finance_equipe")) throw new Error("L'équipe de Finance est réservée à l'administrateur.");
  return session;
}
const rev = () => revalidatePath("/finance", "layout");

/** Le résultat dit toujours ce qui s'est passé (e-mail parti, lien à transmettre, ou pourquoi pas). En démonstration, rien n'est créé. */
export async function inviteFinanceMemberAction(input: FinanceInvite) {
  return run(async (): Promise<FinanceInviteOutcome> => {
    const session = await adminSession();
    const i = { name: String(input?.name ?? ""), email: String(input?.email ?? ""), pages: input?.pages, message: String(input?.message ?? "") };
    if (session.demo) {
      const bad = checkFinanceInvite(i);
      return bad ? { status: "erreur", problem: bad } : { status: "demo", kind: "invitation", name: i.name.trim(), email: i.email.trim() };
    }
    const res = await inviteFinanceMember(session, { ...i, reuse: input?.reuse === true });
    if (res.status !== "erreur") rev();
    return res;
  });
}
/** Renvoie l'invitation (jamais connecté) ou un lien de connexion. */
export async function resendFinanceInviteAction(id: string) {
  return run(async (): Promise<FinanceInviteOutcome> => {
    const session = await adminSession();
    return session.demo ? { status: "demo", kind: "connexion", name: "", email: "" } : resendFinanceInvite(session, String(id ?? ""));
  });
}
export async function updateFinanceMemberAction(id: string, patch: FinanceMemberPatch) {
  return run(async () => {
    await updateFinanceMember(await adminSession(), String(id ?? ""), { name: patch?.name, pages: patch?.pages, disabled: patch?.disabled });
    rev();
  });
}
export async function deleteFinanceMemberAction(id: string) {
  return run(async () => { await deleteFinanceMember(await adminSession(), String(id ?? "")); rev(); });
}
