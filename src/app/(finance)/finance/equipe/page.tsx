import type { Metadata } from "next";
import { financeTeam } from "@/lib/finance/team";
import { fmt } from "@/lib/utils";
import { financeSession } from "@/lib/finance/session";
import { TeamView, type TeamRow } from "./_components/team-view";

export const metadata: Metadata = { title: "Équipe et accès" };

/** Dernière connexion, écrite ici (et non dans le navigateur) : même texte des deux côtés, à l'heure de Paris. */
const seen = (at: string | null | undefined): TeamRow["seen"] =>
  at === undefined ? { label: "—", title: "Information indisponible pour l'instant" }
    : at === null ? { label: "Jamais connecté" }
      : { label: fmt.relative(at), title: fmt.date(at, { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" }) };

/** Équipe et accès : les comptables et les pages qu'ils ouvrent. Réservé à l'administrateur à accès complet. */
export default async function EquipePage() {
  const session = await financeSession("finance_equipe");
  const { members, admins } = await financeTeam(session);
  return (
    <TeamView me={session.user.id} demo={session.demo} admins={admins}
      members={members.map((m) => ({ id: m.id, name: m.name, email: m.email, avatar: m.avatar, pages: m.pages, disabled: m.disabled, pending: m.last_sign_in === null, seen: seen(m.last_sign_in) }))} />
  );
}
