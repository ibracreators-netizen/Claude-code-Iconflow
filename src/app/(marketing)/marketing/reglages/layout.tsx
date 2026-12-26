import { SettingsFrame } from "@/components/settings/frame";
import { marketingSettings } from "./_lib/sections";

/** Réglages de Marketing : le menu des rubriques à gauche sur ordinateur ; chaque rubrique a sa page, qui vérifie elle-même son droit. */
export default async function ReglagesLayout({ children }: { children: React.ReactNode }) {
  const { groups, user } = await marketingSettings();
  return <SettingsFrame groups={groups} user={user} first={groups[0]?.items[0]?.href ?? user.href}>{children}</SettingsFrame>;
}
