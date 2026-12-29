import type { Metadata } from "next";
import { SettingsIndex } from "@/components/settings/frame";
import { Account } from "./account";
import { General } from "./general";
import { HashRedirect } from "./hash-redirect";
import { marketingSettings } from "./_lib/sections";

export const metadata: Metadata = { title: "Réglages" };

/** Téléphone : la liste des rubriques. Ordinateur : la première, à côté du menu. */
export default async function ReglagesPage() {
  const { groups, user, manage } = await marketingSettings();
  return <><HashRedirect /><SettingsIndex groups={groups} user={user} desktop={manage ? <General /> : <Account />} /></>;
}
