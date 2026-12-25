import type { Metadata } from "next";
import { PasswordForm } from "@/components/account/password-form";
import { ProfileForm } from "@/components/marketing/profile-form";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireCockpit } from "@/lib/cockpit/session";

export const metadata: Metadata = { title: "Mon profil" };

/** « Mon profil » (depuis Paramètres) : le même que dans les autres applications. */
export default async function ComptePage() {
  const { session: { profile, user } } = await requireCockpit();
  return (
    <div className="mx-auto w-full max-w-[560px]">
      <h1 className="sr-only">Mon profil</h1>
      <ProfileForm userId={user.id} email={user.email} displayName={profile.display_name ?? ""} title={profile.title ?? ""} avatarUrl={profile.avatar_url} role={null} roleLabel="Rôle" titleHint="Ex. Fondateur" />
      <section className="mt-8 border-t border-mk-line pt-6 lg:mt-5 lg:rounded-xl lg:border lg:bg-surface lg:p-8 lg:shadow-[var(--shadow-soft)]">
        <h2 className="text-[17px] font-semibold text-mk-strong">Mot de passe</h2>
        {isSupabaseConfigured() ? <div className="mt-4 max-lg:[&_button]:h-12 max-lg:[&_button]:w-full max-lg:[&_input]:h-12 max-lg:[&_input]:text-[16px]"><PasswordForm /></div>
          : <p className="mt-1.5 text-[14px] text-mk-sub">En démonstration, il n&apos;y a pas de mot de passe à changer.</p>}
      </section>
      <p className="mt-6 px-1 text-[13px] leading-relaxed text-mk-sub">Ton nom et ta photo sont aussi ceux de tes autres applications.</p>
    </div>
  );
}
