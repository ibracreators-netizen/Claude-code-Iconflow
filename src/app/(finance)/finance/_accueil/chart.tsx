"use client";
import * as React from "react";
import { ChevronDown } from "lucide-react";
import { TABLE, TableScroll } from "@/components/marketing/kit";
import { ChartLegend, TrendChart, type SeriesDef } from "@/components/shared/charts";
import { cn } from "@/lib/utils";
import { euros } from "../_lib/format";

export interface Month { key: string; label: string; collected: number; spent: number; result: number }
/** Vert et neutres : l'encaissé porte l'accent, le résultat est en pointillé pour se lire aussi sans la couleur. */
const SERIES: SeriesDef[] = [
  { key: "collected", label: "Encaissé HT", color: "var(--accent)" },
  { key: "spent", label: "Dépenses payées", color: "var(--muted-2)" },
  { key: "result", label: "Résultat", color: "var(--mk-strong)", dash: "4 4" },
];
const compact = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });

/** Douze mois d'encaissé, de dépenses et de résultat. Les mêmes chiffres se lisent en tableau, au doigt comme au lecteur d'écran. */
export function YearChart({ data }: { data: Month[] }) {
  return (
    <>
      <div className="mb-3 [&_ul]:text-[13px] [&_ul]:text-mk-text"><ChartLegend series={SERIES} /></div>
      <div className="-ml-2 select-none [&_.recharts-surface]:outline-none">
        <TrendChart kind="line" height={260} data={data as unknown as Record<string, string | number>[]} series={SERIES} format={(v, key) => (key ? euros(v) : `${compact.format(v)}\u00a0€`)} />
      </div>
      <details className="group mt-3 border-t border-mk-line pt-1">
        <summary className="flex h-11 list-none items-center gap-1.5 text-[14px] font-medium text-accent-2 [&::-webkit-details-marker]:hidden">Voir les chiffres mois par mois<ChevronDown className="size-4 transition group-open:rotate-180" aria-hidden /></summary>
        <TableScroll>
          <table className={cn(TABLE, "tabular-nums")}>
            <caption className="sr-only">Encaissé HT, dépenses payées et résultat des douze derniers mois</caption>
            <thead><tr className="border-b border-mk-line text-[12.5px] text-mk-sub">{["Mois", "Encaissé HT", "Dépenses", "Résultat"].map((h, i) => <th key={h} scope="col" className={cn("h-9 whitespace-nowrap px-1.5 font-medium first:pl-0 last:pr-0", i ? "text-right" : "text-left")}>{h}</th>)}</tr></thead>
            <tbody>
              {[...data].reverse().map((m) => (
                <tr key={m.key} className="border-b border-mk-line text-[13px] last:border-0 lg:text-[14px]">
                  <th scope="row" className="h-10 whitespace-nowrap px-1.5 pl-0 text-left font-medium text-mk-strong">{m.label}</th>
                  {[m.collected, m.spent, m.result].map((v, i) => <td key={i} className={cn("whitespace-nowrap px-1.5 text-right last:pr-0", i === 2 ? cn("font-medium", v < 0 ? "text-mk-logout" : "text-mk-strong") : "text-mk-text")}>{euros(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </details>
    </>
  );
}
