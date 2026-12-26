import * as React from "react";
import Link from "next/link";
import { SearchX, type LucideIcon } from "lucide-react";
import { CARD, EmptyBlock, TABLE, TableScroll, TD, TH, THEAD } from "@/components/marketing/kit";
import { cn } from "@/lib/utils";
import { ClickRow } from "./click-row";
import { ClearFilters, ShowMore } from "./filters";
import { ReadError } from "./read-error";

/** Colonne du tableau (ordinateur). La première porte le lien de la ligne : du texte seulement, ni bouton ni lien. */
export interface Column<T> {
  key: string; head: string; cell: (row: T) => React.ReactNode;
  /** Montants et nombres : à droite, chiffres alignés. */
  align?: "right";
  /** Colonne secondaire, masquée sous 1280 px de large. */
  wide?: boolean;
  className?: string;
}
/** Une ligne sur téléphone : à gauche `title` puis `sub`, à droite `value` (le montant) puis `note` (la pastille d'état). */
export interface PhoneLine { title: React.ReactNode; sub?: React.ReactNode; value?: React.ReactNode; note?: React.ReactNode }
/** Pied de liste. `cells` : un total par colonne (clé de la colonne). Sur téléphone, chacun s'écrit à côté du nom de sa colonne. */
export interface ListTotal { label: string; cells: Record<string, React.ReactNode> }

/**
 * Liste de Finance : tableau sur ordinateur, lignes empilées sur téléphone. Toute la ligne s'ouvre (`href`), au doigt, à la souris
 * et au clavier. À appeler depuis une page serveur (les colonnes sont des fonctions) comme depuis un composant client.
 *   <DataList label="Factures" rows={rows} rowKey={(v) => v.invoice.id} href={(v) => `/finance/factures/${v.invoice.id}`}
 *     columns={[{ key: "n", head: "Numéro", cell: (v) => displayNumber(v.invoice) }, { key: "ttc", head: "Total TTC", align: "right", cell: (v) => euros(v.ttc) }]}
 *     phone={(v) => ({ title: displayNumber(v.invoice), sub: dateFr(v.invoice.issue_date), value: euros(v.ttc), note: <StatePill state={…} /> })}
 *     total={{ label: plural(rows.length, "facture"), cells: { ttc: euros(total) } }}
 *     filters={posed(params, ["etat", "q"])} empty={{ title: "Aucune facture", description: "…", action: … }} error={problem(pieces)} shown={readShown(params)} />
 * `rows` : TOUTES les lignes filtrées (le total porte sur elles) ; `shown` limite ce qui s'affiche, « Afficher plus » fait le reste.
 * `filters` : les filtres posés dans l'adresse. S'il y en a et qu'il n'y a aucune ligne, la liste dit « Aucun résultat » et propose de
 * les effacer, au lieu de `empty` (qui parle d'une vraie absence). `error` : lecture impossible, affichée à la place de la liste.
 * `action(row)` : boutons de la ligne (`deskAction` : sur ordinateur seulement, le téléphone les a dans `note`). `title` et `aside` : en-tête de la carte. `bare` : sans carte, dans un <Panel flush>.
 */
export function DataList<T>({ label, rows, columns, rowKey, href, phone, action, total, shown, filters, empty, error, title, aside, bare, deskAction, className }: {
  label: string; rows: readonly T[]; columns: readonly Column<T>[]; rowKey: (row: T) => string; href?: (row: T) => string | null | undefined;
  phone: (row: T) => PhoneLine; action?: (row: T) => React.ReactNode; total?: ListTotal; shown?: number;
  filters?: readonly string[]; empty: { icon?: LucideIcon; title: string; description?: React.ReactNode; action?: React.ReactNode };
  error?: string | null; title?: React.ReactNode; aside?: React.ReactNode; bare?: boolean; deskAction?: boolean; className?: string;
}) {
  const list = shown ? rows.slice(0, shown) : rows, cell = (c: Column<T>, first: boolean) => cn(TD, c.align === "right" && "whitespace-nowrap text-right tabular-nums", c.wide && "hidden xl:table-cell", first && "font-medium text-mk-strong", c.className);
  const body = error ? <div className="p-4"><ReadError message={error} /></div> : !rows.length ? (
    filters?.length ? <EmptyBlock icon={SearchX} title="Aucun résultat" description="Rien ne correspond à ces filtres." action={<ClearFilters params={filters} />} /> : <EmptyBlock {...empty} />
  ) : (
    <>
      <TableScroll className="hidden lg:block">
        <table className={TABLE}>
          <caption className="sr-only">{label}</caption>
          <thead className={THEAD}><tr>
            {columns.map((c) => <th key={c.key} scope="col" className={cn(TH, c.align === "right" && "text-right", c.wide && "hidden xl:table-cell")}>{c.head}</th>)}
            {action ? <th scope="col" className={TH}><span className="sr-only">Actions</span></th> : null}
          </tr></thead>
          <tbody>
            {list.map((row) => {
              const to = href?.(row) || undefined;
              return (
                <ClickRow key={rowKey(row)} href={to}>
                  {columns.map((c, i) => <td key={c.key} className={cell(c, i === 0)}>{to && i === 0 ? <Link href={to} prefetch={false} className="rounded-[4px] hover:underline">{c.cell(row)}</Link> : c.cell(row)}</td>)}
                  {action ? <td data-actions="" className={cn(TD, "cursor-default whitespace-nowrap text-right")}><div className="inline-flex items-center justify-end gap-2">{action(row)}</div></td> : null}
                </ClickRow>
              );
            })}
          </tbody>
          {total ? (
            <tfoot><tr className="h-12 border-t border-mk-line bg-surface-2">
              {columns.map((c, i) => <td key={c.key} className={cn(cell(c, false), "py-2 font-semibold text-mk-strong", i === 0 && "whitespace-nowrap")}>{i === 0 ? total.label : total.cells[c.key]}</td>)}
              {action ? <td /> : null}
            </tr></tfoot>
          ) : null}
        </table>
      </TableScroll>

      <ul aria-label={label} className="divide-y divide-mk-line lg:hidden">
        {list.map((row) => {
          const to = href?.(row) || undefined, l = phone(row), buttons = deskAction ? null : action?.(row);
          return (
            <li key={rowKey(row)} className={cn("relative px-4 py-3.5", to && "has-[a:active]:bg-surface-2")}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  {to ? <Link href={to} prefetch={false} className="block text-[16px] font-semibold leading-snug text-mk-strong [overflow-wrap:anywhere] after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:-outline-offset-2 focus-visible:after:outline-2 focus-visible:after:outline-accent">{l.title}</Link>
                    : <p className="text-[16px] font-semibold leading-snug text-mk-strong [overflow-wrap:anywhere]">{l.title}</p>}
                  {l.sub ? <p className="mt-0.5 text-[14px] leading-snug text-mk-sub [overflow-wrap:anywhere]">{l.sub}</p> : null}
                </div>
                {l.value || l.note ? (
                  <div className="flex max-w-[55%] shrink-0 flex-col items-end gap-1.5 text-right">
                    {l.value ? <span className="whitespace-nowrap text-[16px] font-semibold leading-snug text-mk-strong tabular-nums">{l.value}</span> : null}
                    {l.note}
                  </div>
                ) : null}
              </div>
              {buttons ? <div className="relative z-10 mt-3 flex flex-wrap gap-2 empty:hidden">{buttons}</div> : null}
            </li>
          );
        })}
      </ul>
      {total ? (
        <div className="border-t border-mk-line bg-surface-2 px-4 py-3 text-[14px] lg:hidden">
          <p className="font-semibold text-mk-strong">{total.label}</p>
          <dl className="mt-1 space-y-1">
            {columns.filter((c) => total.cells[c.key] !== undefined && total.cells[c.key] !== null).map((c) => (
              <div key={c.key} className="flex items-baseline justify-between gap-3"><dt className="text-mk-sub">{c.head}</dt><dd className="whitespace-nowrap text-[15px] font-semibold text-mk-strong tabular-nums">{total.cells[c.key]}</dd></div>
            ))}
          </dl>
        </div>
      ) : null}
      {shown ? <ShowMore shown={shown} total={rows.length} /> : null}
    </>
  );
  return (
    <section aria-label={typeof title === "string" ? title : label} className={cn(!bare && cn(CARD, "min-w-0 overflow-hidden"), className)}>
      {title || aside ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-mk-line px-4 py-3 sm:px-5">
          {title ? <h2 className="text-[16px] font-semibold leading-6 text-mk-strong">{title}</h2> : null}
          {aside ? <div className="flex flex-wrap items-center gap-2">{aside}</div> : null}
        </div>
      ) : null}
      {body}
    </section>
  );
}
