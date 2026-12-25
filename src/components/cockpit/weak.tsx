import * as React from "react";
import { ArrowRight, CircleCheck, Hourglass } from "lucide-react";
import { LINKS } from "@/lib/cockpit/scores";
import type { CockpitView, Pillar } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { AppLink, GoLink, ZonePill } from "./bits";
import { FicheButton } from "./fiche";
import { tidy, valueText } from "./format";

const ELSE: Record<Exclude<Pillar, "business">, { name: string; href: string }> = { sante: { name: "ta santé", href: "#sante" }, argent: { name: "ton argent perso", href: "#argent" } };
/** Aucun maillon de l'agence ne freine : on le dit, et si un autre pilier n'est pas au vert, c'est lui qu'on montre. */
function Smooth({ view, className }: { view: CockpitView; className?: string }) {
  const low = (Object.keys(ELSE) as (keyof typeof ELSE)[]).map((k) => ({ ...ELSE[k], ...view.pillars[k] })).filter((p) => p.value !== null && p.zone !== "vert").sort((a, b) => a.value! - b.value!)[0];
  // Rien n'est encore jugé : dire « rien ne coince » serait inventer.
  if (!LINKS.some((k) => view.metrics[k].counted && view.metrics[k].pct !== null)) return (
    <section aria-labelledby="ck-weak" className={cn("flex items-start gap-4 rounded-[22px] bg-mk-chip p-5 lg:flex-col lg:justify-center lg:p-7", className)}>
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-mk-sub"><Hourglass className="size-5" strokeWidth={2} aria-hidden /></span>
      <div><h2 id="ck-weak" className="text-[19px] font-semibold tracking-[-0.01em] text-mk-strong">Trop tôt pour dire ce qui freine</h2><p className="mt-1 text-pretty text-[15px] leading-relaxed text-mk-text">{tidy(view.pillars.business.says)}</p></div>
    </section>
  );
  return (
    <section aria-labelledby="ck-weak" data-zone="vert" className={cn("flex items-start gap-4 rounded-[22px] bg-(--z-soft) p-5 lg:flex-col lg:justify-center lg:p-7", className)}>
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-(--z-soft) text-(--z-ink)"><CircleCheck className="size-6" strokeWidth={2} aria-hidden /></span>
      <div>
        <h2 id="ck-weak" className="text-[19px] font-semibold tracking-[-0.01em] text-mk-strong">Rien ne coince dans l&apos;agence</h2>
        <p className="mt-1 text-pretty text-[15px] leading-relaxed text-mk-text">{low ? `Regarde plutôt ${low.name}. ${tidy(low.says)}` : "Aucun maillon de ta chaîne ne freine les autres. Continue comme ça."}</p>
        {low ? <GoLink href={low.href}>Voir {low.name}</GoLink> : null}
      </div>
    </section>
  );
}

/** Le maillon à regarder : ce qui freine le plus, et ce que son retour à la normale rapporterait, jusqu'à la poche. */
export function Weak({ view, className }: { view: CockpitView; className?: string }) {
  const { weak } = view;
  if (!weak) return <Smooth view={view} className={className} />;
  const m = view.metrics[weak.key], { lever } = weak;
  // Un retard s'encaisse une fois ; tout le reste est un gain par mois.
  const late = weak.key === "retard", steps = lever ? ([["signés", lever.signed], [late ? "TTC en retard" : weak.key === "marge" ? "gardés par l'agence" : "encaissés", lever.cash], ["pour toi", lever.you]] as const).filter(([, v]) => v !== null) : [];
  return (
    <section aria-labelledby="ck-weak" data-zone={m.zone ?? "orange"} className={cn("flex flex-col rounded-[22px] bg-(--z-soft) p-5 lg:p-6", className)}>
      <p className="text-[14px] font-medium text-mk-text">Ce qui te freine le plus</p>
      <div className="mt-1 flex items-start justify-between gap-3">
        <h2 id="ck-weak" className="text-[23px] font-semibold leading-8 tracking-[-0.02em] text-mk-strong">{weak.label}</h2>
        <ZonePill pct={weak.pct} zone={m.zone} className="mt-0.5 h-8 text-[15px]" />
      </div>
      <p className="mt-2 text-[15.5px] leading-relaxed text-mk-strong">{tidy(weak.says)}</p>
      {lever && steps.length ? (
        <div className="mt-5 lg:mt-auto lg:pt-5">
          <p className="text-[14px] text-mk-text">{late ? "À récupérer tout de suite, sans signer une vente de plus :" : <>En passant de {valueText(lever.from, m.unit)} à {valueText(lever.to, m.unit)}, tu gagnerais chaque mois&nbsp;:</>}</p>
          <ol className="mt-2 flex items-center justify-between gap-1">
            {steps.map(([word, v], i) => (
              <React.Fragment key={word}>
                {i ? <li aria-hidden className="shrink-0 text-mk-sub"><ArrowRight className="size-4" strokeWidth={2} /></li> : null}
                <li className="min-w-0"><span className="block whitespace-nowrap text-[19px] font-semibold leading-7 tracking-[-0.02em] text-mk-strong tabular-nums">{late ? "" : "+"}{valueText(v, "eur")}</span><span className="block text-[13px] text-mk-text">{word}</span></li>
              </React.Fragment>
            ))}
          </ol>
        </div>
      ) : null}
      {lever && !late ? <p className={cn("text-[13px] leading-relaxed text-mk-text", steps.length ? "mt-3" : "mt-4")}>{steps.length ? "Une estimation, faite sur tes propres chiffres des 90 derniers jours." : tidy(lever.says)}</p> : null}
      <div className="mt-4 flex gap-2.5">
        {weak.href ? <AppLink href={weak.href} className="inline-flex h-12 flex-1 items-center justify-center rounded-xl bg-mk-strong px-4 text-[15px] font-semibold text-surface transition hover:opacity-90 lg:h-11">Agir maintenant</AppLink> : null}
        <FicheButton id={weak.key} className="inline-flex h-12 flex-1 items-center justify-center rounded-xl px-4 text-[15px] font-semibold text-mk-strong ring-1 ring-inset ring-mk-strong/20 transition hover:ring-mk-strong/40 lg:h-11">Voir le détail</FicheButton>
      </div>
    </section>
  );
}
