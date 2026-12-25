import "server-only";
import { cache } from "react";
import { getFinanceStoreFor } from "@/lib/finance/session";
import { crmAction, facts } from "@/lib/marketing/crm-server";
import { cockpitMessage } from "./errors";
import { demoAgency } from "./demo-store";
import { financeFacts, gatherFacts, part, type FactSources } from "./load-core";
import { requireCockpit } from "./session";
import type { CockpitLinks } from "./store";
import type { CockpitFacts, MarketingFacts, Part, WindowKey } from "./types";

async function marketing(): Promise<MarketingFacts> {
  const f = await facts(await crmAction("marketing_dashboard"));
  return { prospects: f.prospects, appointments: f.appointments, stages: f.stages, insights: f.insights };
}

/**
 * Tout ce que le calcul (buildCockpit) attend, pour le compte connecté. Vérifie le droit d'entrer, et redirige sinon. `window` :
 * 7, 30 ou 90 jours ; absente, 30 jours s'il y a déjà une normale à 30 jours, sinon 7. Une source en panne rend
 * { ok: false, message } et n'éteint pas les autres ; sans la migration 0031, c'est le cas de `personal` seul.
 */
export const loadCockpit = cache(async (window?: WindowKey): Promise<CockpitFacts> => {
  const { store } = await requireCockpit();
  const src: FactSources = store.demo
    ? { store, marketing: async () => demoAgency().marketing, finance: async () => demoAgency().finance }
    : { store, marketing, finance: async (today) => financeFacts(await getFinanceStoreFor("finance_accueil"), today) };
  return gatherFacts(src, { window });
});

/** Page Connexions : le second compte administrateur, dans les deux sens. */
export const loadCockpitLinks = cache(async (): Promise<Part<CockpitLinks>> => {
  const { store } = await requireCockpit();
  return part(() => store.links(), cockpitMessage);
});
