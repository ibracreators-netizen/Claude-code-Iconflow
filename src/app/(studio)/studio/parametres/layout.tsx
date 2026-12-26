import { SettingsFrame } from "@/components/settings/frame";
import { studioSettings } from "./_sections";

/** Réglages de Studio : le même modèle que dans les autres applications. */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { groups, user } = await studioSettings();
  return <SettingsFrame groups={groups} user={user} first={user.href}>{children}</SettingsFrame>;
}
