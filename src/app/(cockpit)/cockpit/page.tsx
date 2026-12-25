import type { Metadata } from "next";
import { Chain } from "@/components/cockpit/chain";
import { FicheProvider } from "@/components/cockpit/fiche";
import { FirstSteps, firstSteps } from "@/components/cockpit/first-steps";
import { Health } from "@/components/cockpit/health";
import { Links } from "@/components/cockpit/links";
import { Money } from "@/components/cockpit/money";
import { ScorePanel } from "@/components/cockpit/score-panel";
import { Outages, Sources } from "@/components/cockpit/sources";
import { Weak } from "@/components/cockpit/weak";
import { WINDOWS, type WindowKey } from "@/lib/cockpit/types";
import { requireCockpit } from "@/lib/cockpit/session";
import { cockpitSetup, cockpitView } from "@/lib/cockpit/load";

export const metadata: Metadata = { title: { absolute: "IconFlow Cockpit" } };

/**
 * Le cockpit : le score, ce qui freine, puis la chaîne de la pub à la poche, la santé, la fortune, ce qui va ensemble, et d'où
 * viennent les chiffres. `?p=7|30|90` : la période de la chaîne.
 */
export default async function CockpitPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCockpit();
  const p = (await searchParams).p, asked = typeof p === "string" && Object.hasOwn(WINDOWS, p) ? (p as WindowKey) : undefined;
  const [view, setup] = await Promise.all([cockpitView(asked), cockpitSetup()]);
  // Premiers jours : tant qu'il n'y a pas de score, les gestes à faire passent avant le maillon faible, à côté du panneau.
  const steps = firstSteps(view).length > 0, start = steps && view.score.value === null;
  const quiet = view.wealth.net === null && !Object.values(view.metrics).some((m) => m.pillar === "sante" && m.value !== null);
  return (
    <FicheProvider metrics={view.metrics} targets={setup.ok ? setup.data.settings.targets : {}} off={setup.ok ? setup.data.settings.prefs.off : []}>
      <div className="space-y-12 lg:space-y-14">
        <div className="space-y-4">
          <Outages view={view} />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]">
            <ScorePanel view={view} />
            {start ? <FirstSteps view={view} /> : <Weak view={view} />}
          </div>
        </div>
        <Chain view={view} />
        {/* Santé et argent tous deux vides : côte à côte, une carte chacun. */}
        {quiet ? <div className="grid gap-4 lg:grid-cols-2"><Health view={view} /><Money view={view} /></div> : <><Health view={view} /><Money view={view} /></>}
        <Links view={view} />
        <Sources view={view} />
      </div>
    </FicheProvider>
  );
}
