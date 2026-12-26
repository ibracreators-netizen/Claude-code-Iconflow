import { AccountSettings } from "@/components/settings/account";
import { SettingsLink } from "@/components/settings/kit";
import { myGoogleAccount } from "@/lib/marketing/google/sync";
import { requireMarketingSpace } from "@/lib/marketing/session";
import { MARKETING_ROLE } from "@/lib/marketing/types";
import { canAccess } from "@/lib/permissions";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/** « Mon compte », pour tout membre de l'espace Marketing, agence comme commercial. */
export async function Account() {
  const { session: { profile, user } } = await requireMarketingSpace(), calendar = canAccess(profile, "marketing_calendrier");
  const google = calendar ? await myGoogleAccount(user.id).catch(() => null) : null;
  return (
    <AccountSettings userId={user.id} email={user.email} name={profile.display_name ?? ""} title={profile.title ?? ""} avatar={profile.avatar_url} role={profile.role === "marketing" && profile.marketing_role ? MARKETING_ROLE[profile.marketing_role] : null}
      password={isSupabaseConfigured()} install={{ app: "IconFlow Marketing", icon: "/brand/marketing-icon-192.png" }}>
      {calendar ? <SettingsLink label="Agenda Google" value={!google?.connected ? "Non relié" : google.status === "invalide" ? "À reconnecter" : google.email ?? "Relié"} href="/marketing/calendrier" /> : null}
    </AccountSettings>
  );
}
