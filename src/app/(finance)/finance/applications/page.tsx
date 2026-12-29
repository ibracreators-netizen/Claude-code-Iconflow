import type { Metadata } from "next";
import { allowedModules } from "@/lib/permissions";
import { financeSession } from "@/lib/finance/session";
import { FinanceApps } from "./apps-view";

export const metadata: Metadata = { title: "Applications" };

/** « Applications » (dernier onglet du téléphone) : toutes les pages que ce compte peut ouvrir, avec une recherche. */
export default async function ApplicationsPage() {
  const { profile } = await financeSession();
  return (
    <>
      <h1 className="sr-only">Applications</h1>
      <FinanceApps allowed={allowedModules(profile)} />
    </>
  );
}
