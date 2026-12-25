import { CARD } from "@/components/marketing/kit";
import { METRIC_KEYS } from "@/lib/cockpit/catalogue";
import type { CockpitView } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { GoLink, SectionHead } from "./bits";
import { MetricRow, MissingRows } from "./metric-row";

/** Santé : les mêmes chiffres parlants, sur les sept derniers jours, avec leur mini-courbe de douze semaines. */
export function Health({ view }: { view: CockpitView }) {
  const all = METRIC_KEYS.map((k) => view.metrics[k]).filter((m) => m.pillar === "sante"), have = all.filter((m) => m.value !== null), miss = all.filter((m) => m.value === null);
  return (
    <section id="sante" aria-labelledby="ck-health" className="scroll-mt-20">
      <SectionHead id="ck-health" title="Ta santé" says={<>{view.pillars.sante.says} <span className="text-mk-sub">Sur les 7 derniers jours.</span></>} score={view.pillars.sante} />
      {have.length ? (
        <div className={cn(CARD, "px-1 sm:px-2 lg:py-2")}>
          {/* Un filet entre les lignes sur téléphone ; sur ordinateur, trois colonnes et de l'air. */}
          <ul className="grid divide-y divide-mk-line md:grid-cols-2 md:divide-y-0 lg:grid-cols-3">
            {have.map((m) => <li key={m.key} data-zone={m.zone ?? undefined} className="py-1.5"><MetricRow m={m} spark className="px-3 py-2.5" /></li>)}
          </ul>
          {miss.length ? <div className="p-3"><MissingRows metrics={miss} /></div> : null}
        </div>
      ) : (
        <div className="rounded-2xl bg-mk-chip px-5 pb-3 pt-5 lg:flex lg:items-center lg:justify-between lg:gap-8 lg:py-5">
          <p className="max-w-[62ch] text-[15px] leading-relaxed text-mk-text">Ton sommeil, ta récupération et ton énergie se liront ici. Après huit semaines, je te dirai s&apos;ils jouent sur tes ventes.</p>
          <GoLink href="/cockpit/connexions#sante" className="shrink-0">Relier Apple Santé</GoLink>
        </div>
      )}
    </section>
  );
}
