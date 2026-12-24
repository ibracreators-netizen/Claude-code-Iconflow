import type { Metadata } from "next";
import { PasswordForm } from "@/components/account/password-form";
import { ProfileForm } from "@/components/marketing/profile-form";
import { allowedModulesIn, hasFullAccess, moduleLabel } from "@/lib/permissions";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { financeSession } from "@/lib/finance/session";

export const metadata: Metadata = { title: "Mon profil" };

/** « Mon profil » (depuis Paramètres) : photo, nom et fonction, mot de passe ; l'e-mail et le rôle ne se changent pas ici. */
export default async function ComptePage() {
  const { profile, user } = await financeSession();
  const accountant = profile.role === "finance";
  const pages = hasFullAccess(profile) ? "toutes (accès complet)" : allowedModulesIn(profile, "finance").map(moduleLabel).join(", ");
  return (
    <div className="mx-auto w-full max-w-[560px]">
      <h1 className="sr-only">Mon profil</h1>
      <ProfileForm userId={user.id} email={user.email} displayName={profile.display_name ?? ""} title={profile.title ?? ""} avatarUrl={profile.avatar_url}
        role={accountant ? "Comptable" : null} roleLabel="Rôle" titleHint={accountant ? "Ex. Comptable, Assistante de gestion" : "Ex. Fondateur"} />
      <section className="mt-8 border-t border-mk-line pt-6 lg:mt-5 lg:rounded-xl lg:border lg:bg-surface lg:p-8 lg:shadow-[var(--shadow-soft)]">
        <h2 className="text-[17px] font-semibold text-mk-strong">Mot de passe</h2>
        {isSupabaseConfigured() ? (
          // Téléphone : champs de 48 px et texte de 16 px (iOS ne zoome pas), comme le reste de la page.
          <div className="mt-4 max-lg:[&_button]:h-12 max-lg:[&_button]:w-full max-lg:[&_input]:h-12 max-lg:[&_input]:text-[16px]"><PasswordForm /></div>
        ) : <p className="mt-1.5 text-[14px] text-mk-sub">En démonstration, il n&apos;y a pas de mot de passe à changer.</p>}
      </section>
      <div className="mt-8 space-y-1.5 border-t border-mk-line pt-5 text-[13px] leading-relaxed text-mk-sub lg:mt-6 lg:border-0 lg:px-1 lg:pt-0">
        <p><span className="font-medium text-mk-text">Pages ouvertes&nbsp;:</span> {pages}.</p>
        {accountant ? null : <p>Ton nom et ta photo sont aussi ceux de ton compte Studio.</p>}
      </div>
    </div>
  );
}
