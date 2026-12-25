import "server-only";
import { cookies } from "next/headers";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type { CockpitSettings, CockpitView, Connection, Part, WindowKey } from "@/lib/cockpit/types";
import { enPanne, exemple, exempleReglages, premierJour, premierJourReglages } from "./exemple";

/**
 * TOUTE la lecture de l'écran passe par ce fichier : l'assemblage le remplace par loadCockpit + buildCockpit, sans toucher
 * aux pages. Provisoire : un exemple écrit à la main, en démonstration seulement (jamais sur une vraie base).
 */

/** Un autre compte administrateur, pour ouvrir ou recevoir un cockpit. */
export interface Person { id: string; name: string; email: string | null }
/** Ouvrir son cockpit à son second compte (cockpit_viewers). */
export interface CockpitSharing {
  /** Administrateurs à accès complet à qui l'ouvrir (sans moi, sans ceux déjà choisis). */
  others: Person[];
  /** À qui je l'ai ouvert. */
  opened: (Person & { accepted: boolean })[];
  /** Quelqu'un m'ouvre le sien : `accepted` dit si je le regarde déjà. */
  from: (Person & { accepted: boolean }) | null;
}
/** Ce que les pages Objectifs et Connexions règlent, et que CockpitView ne porte pas. */
export interface CockpitSetup {
  /** Objectifs tels que choisis (ceux « par mois » non ramenés à la fenêtre) et préférences. */
  settings: CockpitSettings;
  connections: Connection[];
  /** Comptes Instagram et publicitaires déjà vus dans les mesures. */
  channels: string[];
  sharing: CockpitSharing;
}

/** Démonstration : le cookie `cockpit_exemple` vaut « vide » (premier jour), « panne » (une source ne répond pas) ou rien. */
async function cas(): Promise<string | undefined> {
  if (isSupabaseConfigured()) throw new Error("La lecture du cockpit n'est pas encore branchée.");
  return (await cookies()).get("cockpit_exemple")?.value;
}

/** La page, pour une fenêtre. Sans fenêtre : celle par défaut, rendue dans `view.window`. */
export async function cockpitView(window?: WindowKey): Promise<CockpitView> {
  const c = await cas(), w = window ?? "30";
  return c === "vide" ? premierJour(w) : c === "panne" ? enPanne(w) : exemple(w);
}
export async function cockpitSetup(): Promise<Part<CockpitSetup>> {
  return { ok: true, data: (await cas()) === "vide" ? premierJourReglages() : exempleReglages() };
}
/** La migration 0031 manque-t-elle ? Les chiffres d'agence restent affichés, un bandeau le dit. */
export async function cockpitOutdated(): Promise<boolean> {
  return (await cas()) === "panne";
}
