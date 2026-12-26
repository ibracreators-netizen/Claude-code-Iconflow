import { METRICS } from "@/lib/cockpit/catalogue";
import { DOWN } from "@/lib/cockpit/missing";
import type { Metric } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { BigValue, GoLink, Spark, ZonePill } from "./bits";
import { FicheButton } from "./fiche";
import { tidy } from "./format";

/**
 * Un chiffre : son nom, sa pastille, sa valeur, son évolution, et ce qu'il dit. Toute la ligne ouvre sa fiche. `spark` : mini-courbe.
 * Une simple information (jamais notée) se fait plus petite : sa valeur prend la place de la pastille.
 */
export function MetricRow({ m, spark, focus, className }: { m: Metric; spark?: boolean; focus?: boolean; className?: string }) {
  const info = METRICS[m.key].better === null;
  return (
    <FicheButton id={m.key} className={cn("block w-full rounded-xl text-left transition hover:bg-mk-chip/70 active:bg-mk-chip", focus && "bg-(--z-soft) hover:bg-(--z-soft)", className)}>
      <span className="flex min-h-7 items-center justify-between gap-3">
        <span className={cn("text-[14px] font-medium leading-5 text-mk-text", info && "whitespace-nowrap")}>{m.label}</span>
        {info ? <BigValue m={m} className="flex-nowrap gap-x-1.5 text-[18px] leading-7 tracking-[-0.01em]" /> : <ZonePill pct={m.pct} zone={m.zone} counted={m.counted} />}
      </span>
      {info ? null : <span className="flex items-end justify-between gap-3"><BigValue m={m} note={m.detail} />{spark ? <Spark values={m.history.map((p) => p.value)} zone={m.zone} /> : null}</span>}
      <span className={cn("block text-pretty text-[14.5px] leading-[1.45] text-mk-text", !info && "mt-1")}>{tidy(m.says)}</span>
    </FicheButton>
  );
}

/** Chiffres sans donnée : une ligne discrète par geste, au lieu d'un avertissement par chiffre. */
export function MissingRows({ metrics, className }: { metrics: Metric[]; className?: string }) {
  const groups = new Map<string, Metric[]>();
  for (const m of metrics) { const key = m.missing ? `${m.missing.href}|${m.missing.label}` : "|"; groups.set(key, [...(groups.get(key) ?? []), m]); }
  return [...groups.values()].map((list) => (
    <div key={list[0].key} className={cn("rounded-xl border border-dashed border-mk-input px-3.5 pb-1 pt-3", className)}>
      <p className="text-[14px] font-medium text-mk-sub">{list.map((m) => m.label).join(", ")}</p>
      {list[0].missing && list.every((m) => m.missing?.text === list[0].missing!.text) ? <p className="mt-0.5 text-[13.5px] leading-snug text-mk-sub">{list[0].missing.text}</p> : null}
      {/* Une panne : le bouton « Réessayer » est en haut de la page, une seule fois. */}
      {list[0].missing && list[0].missing.text !== DOWN.text ? <GoLink href={list[0].missing.href}>{list[0].missing.label}</GoLink> : <p className="pb-2" />}
    </div>
  ));
}
