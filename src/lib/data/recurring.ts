import type { Client } from "./types";

/**
 * Revenus récurrents, calculés à partir des fiches clients (Facturation › Revenus récurrents, et le résumé de l'API du
 * cockpit) : le récurrent mensuel additionne les honoraires des clients actifs ; ceux en onboarding ou en pause sont
 * listés à part, pas comptés. Aucune estimation : seulement ce qui est saisi sur les fiches.
 */
export interface RecurringRevenue {
  /** Clients non archivés qui ont des honoraires mensuels. */
  paying: Client[];
  active: Client[]; coming: Client[]; paused: Client[];
  /** Récurrent mensuel : honoraires des clients actifs. */
  mrr: number;
  /** Clients actifs en « Attention » ou « À risque ». */
  risky: Client[];
  /** Fin d'engagement dans les 90 jours (aujourd'hui compris). */
  ending: Client[];
  /** Fin d'engagement déjà passée. */
  expired: Client[];
  /** Au moins une date de fin de contrat saisie. */
  hasDates: boolean;
  today: string; in90: string;
}

export const sumRetainers = (list: Client[]) => list.reduce((a, c) => a + c.retainer, 0);

/**
 * `day` : le jour civil d'aujourd'hui (AAAA-MM-JJ) quand l'appelant le connaît dans un fuseau précis (l'API du cockpit
 * passe celui de l'espace) ; sinon le jour UTC de `now`, comme la page Facturation › Revenus récurrents.
 */
export function recurringRevenue(all: Client[], now = Date.now(), day?: string): RecurringRevenue {
  const today = day ?? new Date(now).toISOString().slice(0, 10);
  const in90 = new Date(Date.parse(`${today}T00:00:00Z`) + 90 * 86400000).toISOString().slice(0, 10);
  const paying = all.filter((c) => c.status !== "archived" && c.retainer > 0);
  const active = paying.filter((c) => c.status === "active"), coming = paying.filter((c) => c.status === "onboarding"), paused = paying.filter((c) => c.status === "paused");
  return {
    paying, active, coming, paused,
    mrr: sumRetainers(active),
    risky: active.filter((c) => c.health === "risque" || c.health === "attention"),
    ending: paying.filter((c) => c.contract_end && c.contract_end >= today && c.contract_end <= in90),
    expired: paying.filter((c) => c.contract_end && c.contract_end < today),
    hasDates: paying.some((c) => c.contract_end),
    today, in90,
  };
}
