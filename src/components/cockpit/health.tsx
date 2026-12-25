import { CARD } from "@/components/marketing/kit";
import { METRIC_KEYS } from "@/lib/cockpit/catalogue";
import type { CockpitView, Metric } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { EmptyPillar, SectionHead } from "./bits";
import { tidy } from "./format";
import { MetricRow, MissingRows } from "./metric-row";

/** Une case vide seulement quand il y a un geste à faire : l'activité suffit pour deux (les pas la remplacent), et une récupération jamais reçue ne se réclame pas. */
const useless = (m: Metric, view: CockpitView) => m.key === "pas" || (m.key === "activite" && view.metrics.pas.value !== null) || (m.key === "recuperation" && m.history.every((p) => p.value === null));

/** Santé : les mêmes chiffres parlants, sur les sept derniers jours, avec leur mini-courbe de douze semaines. */
export function Health({ view }: { view: CockpitView }) {
  const all = METRIC_KEYS.map((k) => view.metrics[k]).filter((m) => m.pillar === "sante"), have = all.filter((m) => m.value !== null), miss = all.filter((m) => m.value === null && !useless(m, view));
  if (!have.length) return (
    <section id="sante" aria-labelledby="ck-health" className="scroll-mt-20"><EmptyPillar id="ck-health" title="Ta santé" score={view.pillars.sante} down={view.sources.some((s) => s.key === "sante" && s.state === "panne")} href="/cockpit/connexions#sante" label="Relier Apple Santé">Ton sommeil, tes pas et ton énergie se liront ici, avec ce qu&apos;ils changent pour tes ventes.</EmptyPillar></section>
  );
  return (
    <section id="sante" aria-labelledby="ck-health" className="scroll-mt-20">
      <SectionHead id="ck-health" title="Ta santé" says={<>{tidy(view.pillars.sante.says)} <span className="text-mk-sub">Sur les 7 derniers jours.</span></>} score={view.pillars.sante} />
        <div className={cn(CARD, "px-1 sm:px-2 lg:py-2")}>
          {/* Un filet entre les lignes sur téléphone ; sur ordinateur, trois colonnes et de l'air. */}
          <ul className="grid divide-y divide-mk-line md:grid-cols-2 md:divide-y-0 lg:grid-cols-3">
            {have.map((m) => <li key={m.key} data-zone={m.zone ?? undefined} className="py-1.5"><MetricRow m={m} spark className="px-3 py-2.5" /></li>)}
          </ul>
          {miss.length ? <div className="p-3"><MissingRows metrics={miss} /></div> : null}
        </div>
    </section>
  );
}
