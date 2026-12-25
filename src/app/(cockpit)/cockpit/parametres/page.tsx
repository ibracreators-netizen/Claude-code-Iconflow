import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight, Cable, ChevronRight, Globe, LogOut, Target } from "lucide-react";
import { ProfilePhoto } from "@/components/marketing/profile-photo";
import { AppearanceRow, InstallRow, SettingsBackdrop } from "@/components/marketing/settings-rows";
import { MkSettingsGroup, MkSettingsRow } from "@/components/marketing/ui";
import { spaceLinks } from "@/lib/marketing/spaces";
import pkg from "../../../../../package.json";
import { requireCockpit } from "@/lib/cockpit/session";

export const metadata: Metadata = { title: "Paramètres" };

/** Paramètres de l'application (l'engrenage) : le profil, l'apparence sur cet appareil, l'application, la déconnexion. */
export default async function ParametresPage() {
  const { session: { profile, user } } = await requireCockpit();
  const name = profile.display_name?.trim() || user.email;
  const others = (spaceLinks(profile, "cockpit") ?? []).filter((s) => !s.active);
  return (
    // Ordinateur : sur le fond clair de l'app, les groupes blancs prennent un filet et une ombre légère.
    <div className="mx-auto w-full max-w-[640px] space-y-6 pb-4 lg:[&>section>div]:rounded-xl lg:[&>section>div]:border lg:[&>section>div]:border-mk-line lg:[&>section>div]:shadow-[var(--shadow-soft)]">
      <SettingsBackdrop />
      <h1 className="sr-only">Paramètres</h1>

      <MkSettingsGroup>
        <Link href="/cockpit/compte" className="flex min-h-[84px] w-full items-center gap-4 px-4 py-3.5 transition hover:bg-mk-chip/60 active:bg-mk-chip">
          <ProfilePhoto name={name} src={profile.avatar_url} size={56} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[18px] font-semibold text-mk-strong">{name}</span>
            <span className="block truncate text-[14px] text-mk-sub">{user.email}</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-mk-icon" aria-hidden />
          <span className="sr-only">Mon profil</span>
        </Link>
      </MkSettingsGroup>

      <MkSettingsGroup title="Préférences">
        <AppearanceRow />
        <MkSettingsRow icon={Globe} label="Langue" right={<span className="shrink-0 text-[15px] text-mk-sub">Français</span>} />
      </MkSettingsGroup>

      <MkSettingsGroup title="Application">
        <InstallRow app="IconFlow Cockpit" icon="/brand/cockpit-icon-192.png" />
        <MkSettingsRow icon={Target} label="Objectifs" sub="Ce que tu vises, ce qui compte dans ton score" href="/cockpit/objectifs" />
        <MkSettingsRow icon={Cable} label="Connexions" sub="Claude, Apple Santé, Instagram et la pub" href="/cockpit/connexions" />
        {/* Lien classique (et non navigation interne) : chaque application a son propre cadre, la page se recharge. */}
        {others.map((s) => <MkSettingsRow key={s.href} icon={ArrowLeftRight} label={`Aller dans ${s.label}`} href={s.href} external />)}
      </MkSettingsGroup>

      <MkSettingsGroup>
        <form action="/auth/signout" method="post">
          <button type="submit" className="flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left transition hover:bg-mk-chip/60 active:bg-mk-chip">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mk-icon-bg text-mk-logout"><LogOut className="size-5" strokeWidth={1.8} /></span>
            <span className="min-w-0 flex-1 truncate text-[17px] font-medium text-mk-logout">Se déconnecter</span>
          </button>
        </form>
      </MkSettingsGroup>

      <p className="pt-2 text-center text-[13px] leading-relaxed text-mk-sub">
        <span className="block font-medium text-mk-text">IconFlow Cockpit</span>
        Version {pkg.version}
      </p>
    </div>
  );
}
