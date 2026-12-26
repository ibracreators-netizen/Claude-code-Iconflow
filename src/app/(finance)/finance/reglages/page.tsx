import type { Metadata } from "next";
import { SettingsIndex } from "@/components/settings/frame";
import { Account, Company } from "./_components/sections";
import { financeSettings } from "./_lib/sections";

export const metadata: Metadata = { title: "Réglages" };

/** Téléphone : la liste des rubriques. Ordinateur : la première, à côté du menu. */
export default async function ReglagesPage() {
  const { groups, user, manage } = await financeSettings();
  return <SettingsIndex groups={groups} user={user} desktop={manage ? <Company /> : <Account />} />;
}
