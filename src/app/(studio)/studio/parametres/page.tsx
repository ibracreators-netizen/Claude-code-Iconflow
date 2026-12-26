import { SettingsIndex } from "@/components/settings/frame";
import { Account } from "./_account";
import { studioSettings } from "./_sections";

export const metadata = { title: "Réglages" };

/** Téléphone : la liste des rubriques. Ordinateur : « Mon compte », à côté du menu. */
export default async function SettingsHome() {
  const { groups, user } = await studioSettings();
  return <SettingsIndex groups={groups} user={user} desktop={<Account />} />;
}
