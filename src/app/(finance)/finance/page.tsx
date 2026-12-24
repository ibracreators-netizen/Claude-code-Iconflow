import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { allowedModules } from "@/lib/permissions";
import { Shortcuts } from "./_components/shortcuts";
import { financeSession } from "@/lib/finance/session";

// Titre complet : le modèle « … · IconFlow Finance » du cadre ne vaut que pour les pages en dessous.
export const metadata: Metadata = { title: { absolute: "Tableau de bord · IconFlow Finance" } };

/**
 * Accueil de Finance, provisoire : le titre et les raccourcis du compte, aucun chiffre. Le vrai tableau de bord (encaissé,
 * à encaisser, dépenses, TVA) prend la place du contenu ; le droit demandé et le titre ne changent pas.
 */
export default async function FinanceHome() {
  const { profile } = await financeSession("finance_accueil");
  return (
    <>
      <PageHeader title="Tableau de bord" className="mk-keep-title" />
      <Shortcuts allowed={allowedModules(profile)} />
      <p className="mt-4 text-[15px] text-mk-sub">Finance est en cours d&apos;installation : les chiffres et les écrans arrivent ici au fur et à mesure.</p>
    </>
  );
}
