import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { crmPage, isAdmin } from "@/lib/marketing/crm-server";
import { teamForPages } from "@/lib/marketing/team-view";
import { TeamTable } from "./equipe-client";

export const metadata: Metadata = { title: "Équipe et accès" };

export default async function EquipeAccesPage() {
  const crm = await crmPage("marketing_reglages");
  if (!isAdmin(crm.session)) redirect("/marketing/reglages");
  const team = await teamForPages();
  return <TeamTable team={team} me={crm.session.user.id} demo={crm.demo} />;
}
