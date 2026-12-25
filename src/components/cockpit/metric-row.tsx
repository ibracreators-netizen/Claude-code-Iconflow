import type { Metric } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { BigValue, GoLink, Spark, ZonePill } from "./bits";
import { FicheButton } from "./fiche";

/** Un chiffre : son nom, sa pastille, sa valeur, son évolution, et ce qu'il dit. Toute la ligne ouvre sa fiche. `spark` : mini-courbe. */
export function MetricRow({ m, spark, focus, className }: { m: Metric; spark?: boolean; focus?: boolean; className?: string }) {
  return (
    <FicheButton id={m.key} className={cn("block w-full rounded-xl text-left transition hover:bg-mk-chip/70 active:bg-mk-chip", focus && "bg-(--z-soft) hover:bg-(--z-soft)", className)}>
      <span className="flex min-h-7 items-center justify-between gap-3"><span className="text-[14px] font-medium leading-5 text-mk-text">{m.label}</span><ZonePill pct={m.pct} zone={m.zone} counted={m.counted} /></span>
      <span className="flex items-end justify-between gap-3"><BigValue m={m} />{spark ? <Spark values={m.history.map((p) => p.value)} zone={m.zone} /> : null}</span>
      {m.detail ? <span className="block text-[13px] leading-5 text-mk-sub">{m.detail}</span> : null}
      <span className="mt-1 block text-[14.5px] leading-[1.45] text-mk-text">{m.says}</span>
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
      {list.length === 1 && list[0].missing ? <p className="mt-0.5 text-[13.5px] leading-snug text-mk-sub">{list[0].missing.text}</p> : null}
      {list[0].missing ? <GoLink href={list[0].missing.href}>{list[0].missing.label}</GoLink> : <p className="pb-2" />}
    </div>
  ));
}
