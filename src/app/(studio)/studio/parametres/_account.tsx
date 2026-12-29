import { AccountSettings } from "@/components/settings/account";
import { studioSettings } from "./_sections";

export async function Account() {
  const { store: { session: { profile, user } }, live } = await studioSettings();
  return <AccountSettings back="/studio/parametres" userId={user.id} email={user.email} name={profile.display_name ?? ""} title={profile.title ?? ""} avatar={profile.avatar_url} password={live} />;
}
