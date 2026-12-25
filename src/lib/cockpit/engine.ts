import type { CockpitFacts, CockpitView } from "./types";

/** Provisoire (contrat) : le calcul complet remplace ce fichier. */
export function buildCockpit(facts: CockpitFacts): CockpitView {
  throw new Error(`Calcul du cockpit pas encore écrit (${facts.today}).`);
}
