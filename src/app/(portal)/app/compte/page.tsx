import { AccountSettings } from "@/components/settings/account";
import { SettingsCard, SettingsRow } from "@/components/settings/kit";
import { updateProfile } from "@/lib/actions/portal";
import { updateAvatar } from "@/lib/actions/profile";
import { requireClient } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata = { title: "Mon compte" };

/** « Mon compte » du client : le même modèle que dans les applications de l'agence, plus la fiche de son entreprise (en lecture). */
export default async function AccountPage() {
  const store = await requireClient(), { profile, user } = store.session;
  const [client, contacts] = await Promise.all([store.client(store.clientId), store.contacts(store.clientId)]);
  const primary = contacts.find((c) => c.is_primary) ?? contacts[0], site = client?.website;
  return (
    <div className="mx-auto max-w-[760px]">
      <AccountSettings userId={profile.id} email={user.email} name={profile.display_name ?? ""} title={profile.title ?? ""} avatar={profile.avatar_url} password={isSupabaseConfigured()} save={updateProfile} savePhoto={updateAvatar}
        more={
          <SettingsCard title="Votre entreprise">
            <SettingsRow label="Marque">{client?.name ?? "—"}</SettingsRow>
            <SettingsRow label="Secteur">{client?.sector ?? "—"}</SettingsRow>
            <SettingsRow label="Contact">{primary ? [primary.full_name, primary.email].filter(Boolean).join(" · ") : client?.contact_email ?? "—"}</SettingsRow>
            <SettingsRow label="Site">{site ? <a href={site} target="_blank" rel="noopener noreferrer" className="text-accent-2 underline-offset-4 hover:underline">{site.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a> : "—"}</SettingsRow>
          </SettingsCard>
        } />
    </div>
  );
}
