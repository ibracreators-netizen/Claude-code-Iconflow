import "server-only";
import { after } from "next/server";
import { cache } from "react";
import { syncBank } from "@/lib/finance/bank-server";
import { addDays, dayOf } from "@/lib/finance/calc";
import { getFinanceStoreFor } from "@/lib/finance/session";
import { crmAction, facts } from "@/lib/marketing/crm-server";
import { buildCockpit } from "./engine";
import { OLD_BASE, cockpitMessage } from "./errors";
import { demoAgency } from "./demo-store";
import { financeFacts, gatherFacts, part, type FactSources } from "./load-core";
import { requireCockpit } from "./session";
import type { CockpitSharing } from "./store";
import type { CockpitFacts, CockpitSettings, CockpitView, Connection, MarketingFacts, Part, WindowKey } from "./types";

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

/** Ce que règlent les pages Mon argent, Objectifs et Connexions, et que la vue ne porte pas. */
export interface CockpitSetup {
  settings: CockpitSettings; connections: Connection[];
  /** Comptes Instagram et publicitaires déjà vus dans les mesures, y compris ceux qu'on a choisi de ne pas compter. */
  channels: string[];
  sharing: CockpitSharing;
}
const setup = cache(async (): Promise<Part<CockpitSetup>> => {
  const { store } = await requireCockpit(), today = dayOf(new Date());
  return part(async () => {
    const [settings, personal, sharing] = await Promise.all([store.settings(), store.personal({ since: addDays(today, -400), today }), store.sharing()]);
    return { settings, connections: personal.connections, sharing, channels: [...new Set(personal.measures.map((m) => m.account).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")) };
  }, cockpitMessage);
});

/* ─── Les trois lectures de l'écran ─── */

export async function cockpitView(window?: WindowKey): Promise<CockpitView> {
  // La page s'affiche avec le dernier relevé connu ; la banque se relit derrière, si ce relevé a plus de dix minutes.
  if (!(await requireCockpit()).store.demo) after(() => syncBank());
  return buildCockpit(await loadCockpit(window));
}
export async function cockpitSetup(): Promise<Part<CockpitSetup>> { return setup(); }
/** La migration 0031 manque : les chiffres d'agence restent affichés, un bandeau le dit. */
export async function cockpitOutdated(): Promise<boolean> { const s = await setup(); return !s.ok && s.message === OLD_BASE; }
