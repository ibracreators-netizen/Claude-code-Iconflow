import type { Metadata, Viewport } from "next";
import { SetupRequired } from "@/components/layout/setup-required";
import { MarketingShell } from "@/components/marketing/shell";
import type { Session } from "@/lib/data/store";
import { FINANCE_MIGRATION } from "@/lib/finance/types";
import { spaceLinks } from "@/lib/marketing/spaces";
import { allowedModules } from "@/lib/permissions";
import { isInfraError, setupChecks } from "@/lib/supabase/diagnostics";
import { financeSession } from "@/lib/finance/session";
import { financeOutdated } from "./_lib/schema";

/* Finance est une application à part : son nom, son icône et son fichier d'installation (téléphone). */
export const metadata: Metadata = {
  title: { default: "IconFlow Finance", template: "%s · IconFlow Finance" },
  applicationName: "IconFlow Finance",
  manifest: "/finance.webmanifest",
  appleWebApp: { capable: true, title: "Finance", statusBarStyle: "default" },
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: dark)", color: "#000000" }, { media: "(prefers-color-scheme: light)", color: "#ffffff" }],
};

/**
 * IconFlow Finance : la comptabilité de l'agence, pour l'administrateur et le comptable. Même cadre et même thème que
 * Marketing (`MarketingShell`), avec ses pages à elle (shell-config.ts). Chaque page vérifie en plus son propre droit.
 */
export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  let session: Session, outdated = false;
  try {
    session = await financeSession();
    outdated = await financeOutdated(session).catch(() => false);
  } catch (e) {
    if (isInfraError(e)) return <SetupRequired digest={e.digest} checks={await setupChecks()} retryHref="/finance" />;
    throw e; // une redirection passe aussi par ici
  }
  const { profile, user, demo } = session;
  const accountant = profile.role === "finance";

  return (
    <MarketingShell app="finance" user={{ name: profile.display_name ?? user.email, email: user.email, avatar: profile.avatar_url }} accountHref="/finance/reglages/compte"
      spaces={spaceLinks(profile, "finance")} allowedModules={allowedModules(profile)} badges={{}} alerts={null} demo={demo} roleLabel={accountant ? "Finance · Comptable" : "Finance"}>
      {outdated ? (
        <p role="alert" className="mb-4 rounded-xl border border-mk-danger/30 bg-mk-danger/10 px-3.5 py-2.5 text-[13px] text-mk-danger">
          <b className="font-semibold">La base n&apos;est pas à jour.</b> {accountant
            ? "Certaines pages peuvent afficher une erreur : préviens l'administrateur de l'agence."
            : <>Finance attend une migration qui n&apos;est pas appliquée&nbsp;: <span className="font-mono">{FINANCE_MIGRATION}</span>. Certaines pages peuvent afficher une erreur tant que ce n&apos;est pas fait.</>}
        </p>
      ) : null}
      {children}
    </MarketingShell>
  );
}
