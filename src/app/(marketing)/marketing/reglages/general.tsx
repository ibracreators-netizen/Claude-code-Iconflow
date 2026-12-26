import { crmPage } from "@/lib/marketing/crm-server";
import { GeneralForm } from "./general-form";

/** Général : le fuseau horaire et la prise de rendez-vous. */
export async function General() {
  const crm = await crmPage("marketing_reglages");
  return <GeneralForm saved={await crm.store.settings()} />;
}
