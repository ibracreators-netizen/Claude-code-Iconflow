import { redirect } from "next/navigation";
import { SettingsPage } from "@/components/settings/kit";
import { CockpitApiCard } from "../_cockpit-api";
import { studioSettings } from "../_sections";

export const metadata = { title: "Accès API" };

/** Accès API, pour un administrateur à accès complet. */
export default async function ApiPage() {
  const { admin, card } = await studioSettings();
  if (!admin || !card) redirect("/studio/parametres");
  return <SettingsPage title="Accès API" back="/studio/parametres"><CockpitApiCard card={card} appUrl={process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "") || null} /></SettingsPage>;
}
