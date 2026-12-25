import { Check, ChevronRight, Circle, Clock, TriangleAlert, type LucideIcon } from "lucide-react";
import { RetryButton } from "@/app/(finance)/finance/_components/retry-button";
import { CARD } from "@/components/marketing/kit";
import { OLD_BASE } from "@/lib/cockpit/errors";
import type { CockpitView, SourceState, Zone } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { AppLink, SectionHead } from "./bits";

const STATE: Record<SourceState["state"], { word: string; icon: LucideIcon; zone: Zone | null; act: string }> = {
  ok: { word: "À jour", icon: Check, zone: "vert", act: "Voir" }, ancien: { word: "À rafraîchir", icon: Clock, zone: "orange", act: "Mettre à jour" },
  absent: { word: "Pas relié", icon: Circle, zone: null, act: "Relier" }, panne: { word: "En panne", icon: TriangleAlert, zone: "rouge", act: "Voir" },
};
/** Marketing et Finance ne se relient pas : on les ouvre. La cause d'une base en retard est déjà dite en haut de la page. */
const actOf = (s: SourceState) => (s.state === "absent" && (s.key === "marketing" || s.key === "finance") ? "Ouvrir" : s.state === "absent" && s.key === "argent" ? "Ajouter" : STATE[s.state].act);
const said = (s: SourceState) => (s.detail === OLD_BASE ? "La base n'est pas à jour." : s.detail);
/** D'où viennent les chiffres : une ligne par source, son état, et le geste utile. */
export function Sources({ view }: { view: CockpitView }) {
  return (
    <section aria-labelledby="ck-sources">
      <SectionHead id="ck-sources" title="D'où viennent les chiffres" />
      <ul className={cn(CARD, "divide-y divide-mk-line overflow-hidden lg:grid lg:grid-cols-2 lg:divide-y-0")}>
        {view.sources.map((s) => {
          const st = STATE[s.state];
          return (
            <li key={s.key}>
              <AppLink href={s.href} className="group flex min-h-[64px] items-center gap-3.5 px-4 py-3 transition hover:bg-mk-chip/70 lg:px-5">
                <span data-zone={st.zone ?? undefined} className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", st.zone ? "bg-(--z-soft) text-(--z-ink)" : "bg-mk-chip text-mk-sub")}><st.icon className="size-4" strokeWidth={2.4} aria-hidden /></span>
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold text-mk-strong">{s.label}</span><span className="block text-[13.5px] leading-snug text-mk-sub"><span className="sr-only">{st.word}. </span>{said(s)}</span></span>
                <span className="inline-flex shrink-0 items-center gap-0.5 text-[14px] font-medium text-accent-2">{actOf(s)}<ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden /></span>
              </AppLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Une source n'a pas répondu : on le dit en haut, une fois par raison. Les autres chiffres restent là. Une base en retard a déjà
 * son bandeau, dans le cadre du Cockpit.
 */
export function Outages({ view }: { view: CockpitView }) {
  const down = new Map<string, string[]>();
  for (const s of view.sources) if (s.state === "panne" && s.detail !== OLD_BASE) down.set(s.detail, [...(down.get(s.detail) ?? []), s.label]);
  if (!down.size) return null;
  return (
    <div role="alert" data-zone="rouge" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-(--z-soft) px-4 py-3.5 text-[14.5px] leading-relaxed text-mk-strong">
      <TriangleAlert className="size-5 shrink-0 text-(--z-ink)" aria-hidden />
      <div className="min-w-0 flex-1 basis-56">{[...down].map(([why, who]) => <p key={why}><b className="font-semibold">{who.length > 1 ? `${who.slice(0, -1).join(", ")} et ${who.at(-1)} ne répondent` : `${who[0]} ne répond`} pas.</b> {why}</p>)}</div>
      <RetryButton />
    </div>
  );
}
