import type { Metadata, Viewport } from "next";
import "@/components/cockpit/cockpit.css";
import { SetupRequired } from "@/components/layout/setup-required";
import { MarketingShell } from "@/components/marketing/shell";
import type { Session } from "@/lib/data/store";
import { COCKPIT_MIGRATION } from "@/lib/cockpit/types";
import { spaceLinks } from "@/lib/marketing/spaces";
import { allowedModules } from "@/lib/permissions";
import { isInfraError, setupChecks } from "@/lib/supabase/diagnostics";
import { requireCockpit } from "@/lib/cockpit/session";
import { cockpitOutdated, cockpitSetup } from "@/lib/cockpit/load";
import { Elsewhere } from "@/components/cockpit/connect";
import type { CockpitSharing } from "@/lib/cockpit/store";

/* Le Cockpit est une application à part : son nom, son icône et son fichier d'installation (téléphone). */
export const metadata: Metadata = {
  title: { default: "IconFlow Cockpit", template: "%s · IconFlow Cockpit" },
  applicationName: "IconFlow Cockpit",
  manifest: "/cockpit.webmanifest",
  appleWebApp: { capable: true, title: "Cockpit", statusBarStyle: "default" },
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: dark)", color: "#000000" }, { media: "(prefers-color-scheme: light)", color: "#ffffff" }],
};

/**
 * IconFlow Cockpit : l'agence, la santé et l'argent personnel sur une seule page. Personnel : administrateur à accès complet
 * seulement. Même cadre et même thème que Marketing et Finance (`MarketingShell`).
 */
export default async function CockpitLayout({ children }: { children: React.ReactNode }) {
  let session: Session, outdated = false, host: CockpitSharing["from"] = null;
  try {
    ({ session } = await requireCockpit());
    outdated = await cockpitOutdated().catch(() => false);
    host = await cockpitSetup().then((s) => (s.ok && s.data.sharing.from?.accepted ? s.data.sharing.from : null), () => null);
  } catch (e) {
    if (isInfraError(e)) return <SetupRequired digest={e.digest} checks={await setupChecks()} retryHref="/cockpit" />;
    throw e; // une redirection passe aussi par ici
  }
  const { profile, user, demo } = session;
  return (
    <MarketingShell app="cockpit" user={{ name: profile.display_name ?? user.email, email: user.email, avatar: profile.avatar_url }} accountHref="/cockpit/parametres"
      spaces={spaceLinks(profile, "cockpit")} allowedModules={allowedModules(profile)} badges={{}} alerts={null} demo={demo} roleLabel="Cockpit">
      {outdated ? (
        <p role="alert" data-zone="rouge" className="mb-4 rounded-2xl bg-(--z-soft) px-4 py-3 text-[14px] leading-relaxed text-mk-strong">
          <b className="font-semibold">La base n&apos;est pas à jour.</b> Tes chiffres d&apos;agence s&apos;affichent, mais ta santé et ton argent attendent la migration <span className="font-medium">{COCKPIT_MIGRATION}</span>.
        </p>
      ) : null}
      {host ? <Elsewhere id={host.id} name={host.name} email={host.email} /> : null}
      {children}
    </MarketingShell>
  );
}
