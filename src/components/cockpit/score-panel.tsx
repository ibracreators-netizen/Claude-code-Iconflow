import * as React from "react";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { InfoTip } from "@/components/shared/info-tip";
import { PILLARS, STAGES, type CockpitView, type Pillar, type StageKey } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { AppLink, Ring, ZoneWord } from "./bits";
import { firstUp, longDay, tidy, ZONE_WORD } from "./format";
import { MorningButton } from "./morning";
import { ReadText } from "./read-text";

const ORDER = ["sante", "business", "argent"] as const satisfies readonly Pillar[];
const HASH: Record<Pillar, string> = { sante: "#sante", business: "#chaine", argent: "#argent" };
const RULE = "Moyenne de tes trois piliers, tirée vers le plus bas des trois : c'est une chaîne, un pilier au rouge freine tout le reste. Vert à partir de 67 %, orange de 34 à 66 %, rouge en dessous.";

/** La chaîne en un coup d'œil : quatre étapes, leur pourcentage, leur couleur. Un toucher y descend. */
function Strip({ view }: { view: CockpitView }) {
  if (!view.stages) return null;
  return (
    <nav aria-label="Les quatre étapes de la chaîne" className="max-lg:order-first">
      <ol className="grid grid-cols-4 gap-1 lg:gap-2">
        {(Object.keys(STAGES) as StageKey[]).map((k) => {
          const { pct, zone } = view.stages![k];
          return (
            <li key={k} data-zone={zone ?? undefined}>
              <Link href={`#etape-${k}`} className="flex min-h-[60px] flex-col justify-between rounded-xl bg-white/[0.06] px-2 pb-2 pt-1.5 transition hover:bg-white/[0.11] lg:px-3">
                <span className="truncate text-[12.5px] font-medium leading-4 text-white/75 lg:text-[13px]">{STAGES[k]}</span>
                <span className={cn("text-[17px] font-semibold leading-6 tabular-nums tracking-[-0.01em]", zone ? "text-(--z-ink)" : "text-white/50")}>{pct ?? "—"}{pct === null ? <span className="sr-only">pas encore de note</span> : <><span className="text-[12px] font-medium">&nbsp;%</span><span className="sr-only">, {ZONE_WORD[zone!].toLowerCase()}</span></>}</span>
                <span aria-hidden className="h-1 overflow-hidden rounded-full bg-(--ck-track)">{pct ? <span className="block h-full rounded-full bg-(--z)" style={{ width: `${pct}%` }} /> : null}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Le score : ce qu'on lit en premier. Un grand anneau et son mot, la phrase du jour, puis les trois piliers reliés par un fil
 * (la santé porte l'agence, l'agence remplit la poche). Sombre dans les deux thèmes.
 */
export function ScorePanel({ view, className }: { view: CockpitView; className?: string }) {
  const { score, pillars, read, day } = view, closed = view.sources.some((s) => s.key === "sante" && s.state === "panne");
  return (
    <section aria-labelledby="ck-score" className={cn("ck-panel flex flex-col rounded-[22px] px-5 pb-5 pt-4 lg:px-7 lg:pb-7 lg:pt-5", className)}>
      <div className="flex min-h-10 items-center justify-between gap-3">
        <h1 id="ck-score" className="text-[14px] font-medium text-white/70"><span className="sr-only">Mon cockpit, </span>{firstUp(longDay(view.today))}</h1>
        {day.appointments ? <AppLink href="/marketing/calendrier" className="-mr-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-[14px] font-medium text-white/70 transition hover:text-white"><CalendarDays className="size-4" strokeWidth={1.9} aria-hidden />{day.appointments}&nbsp;rendez-vous</AppLink> : null}
      </div>
      <div className="flex flex-1 flex-col items-center gap-4 lg:mt-3 lg:flex-row lg:items-center lg:gap-9">
        <div className="flex shrink-0 flex-col items-center">
          <Ring score={score} label="Ton score" size={196} stroke={17} className="-my-2 max-lg:scale-[0.87] lg:my-0">
            <span className="flex flex-col items-center">
              <span className="flex items-baseline text-[68px] font-semibold leading-[68px] tracking-[-0.045em] tabular-nums">{score.value ?? "—"}{score.value === null ? null : <span className="ml-0.5 text-[26px] font-medium tracking-normal text-white/60">%</span>}</span>
              <span className="mt-1 text-[14px]">{score.zone ? <ZoneWord zone={score.zone} /> : <span className="font-medium text-white/60">Bientôt</span>}</span>
            </span>
          </Ring>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] lg:mt-2.5 text-white/60"><span className="tabular-nums">{score.known} {score.known > 1 ? "chiffres" : "chiffre"} sur {score.total}</span><InfoTip label={`${score.says} ${RULE}`} className="text-white/60 hover:text-white" /></p>
        </div>
        <div className="flex w-full min-w-0 flex-1 flex-col gap-5 lg:gap-6">
          {read ? <ReadText body={read.body} by={read.source === "claude" ? "Claude" : null} /> : <p className="text-[17px] font-medium leading-[1.45] text-white max-lg:text-center lg:text-[19px]">{tidy(view.says)}</p>}
          <Strip view={view} />
          <ul className="flex items-start max-lg:order-first" aria-label="Les trois piliers">
            {ORDER.map((k, i) => (
              <React.Fragment key={k}>
                {i ? <li aria-hidden className="mt-[37px] h-[2px] min-w-2 flex-1 rounded-full bg-(--ck-thread)" /> : null}
                <li className="shrink-0">
                  <Link href={HASH[k]} className="group flex min-w-[88px] flex-col items-center gap-2 rounded-xl px-1 pb-1 outline-offset-4">
                    <Ring score={pillars[k]} label={PILLARS[k]} size={76} stroke={8} delay={150 + i * 110} className="transition-transform group-hover:scale-[1.04]" />
                    <span aria-hidden className="text-[14px] font-medium text-white/85 group-hover:text-white">{PILLARS[k]}</span>
                  </Link>
                </li>
              </React.Fragment>
            ))}
          </ul>
          {/* Une base qui ne répond pas ne pourrait rien garder : on ne propose pas de saisir dans le vide. */}
          {closed ? null : <MorningButton today={view.today} day={day} />}
        </div>
      </div>
    </section>
  );
}
