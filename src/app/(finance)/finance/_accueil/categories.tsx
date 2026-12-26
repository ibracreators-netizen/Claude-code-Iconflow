import Link from "next/link";
import { categoryLabel } from "@/lib/finance/types";
import { euros } from "../_lib/format";

/** Où part l'argent : une barre par catégorie, la plus grosse d'abord. La barre ne fait qu'illustrer ; le montant est écrit. */
export function Categories({ rows, href }: { rows: { category: string; cost: number }[]; href: ((category: string) => string) | null }) {
  const top = Math.max(...rows.map((r) => r.cost), 0);
  return (
    <ul className="-my-1">
      {rows.map(({ category, cost }) => {
        const line = (
          <>
            <span className="flex items-baseline justify-between gap-3 text-[14px]"><span className="min-w-0 text-mk-text">{categoryLabel(category)}</span><span className="shrink-0 font-medium text-mk-strong tabular-nums">{euros(cost)}</span></span>
            <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-mk-chip"><span className="block h-full rounded-full bg-accent" style={{ width: `${top > 0 ? Math.max(0, (cost / top) * 100) : 0}%` }} /></span>
          </>
        );
        return <li key={category}>{href ? <Link href={href(category)} className="-mx-2 block min-h-11 rounded-[8px] px-2 py-2.5 transition hover:bg-surface-2">{line}</Link> : <div className="py-2.5">{line}</div>}</li>;
      })}
    </ul>
  );
}
