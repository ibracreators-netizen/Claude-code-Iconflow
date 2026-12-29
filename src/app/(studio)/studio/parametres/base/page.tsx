import { redirect } from "next/navigation";
import { SettingsCard, SettingsPage, SettingsRow } from "@/components/settings/kit";
import { studioSettings } from "../_sections";

export const metadata = { title: "Base de données" };

/** Seulement quand une mise à jour manque : lesquelles. */
export default async function BasePage() {
  const { lacks } = await studioSettings();
  if (!lacks.length) redirect("/studio/parametres");
  return (
    <SettingsPage title="Base de données" back="/studio/parametres">
      <SettingsCard title="Mises à jour à appliquer">{lacks.map((c) => <SettingsRow key={c.id} label={c.label}>{c.detail}</SettingsRow>)}</SettingsCard>
    </SettingsPage>
  );
}
