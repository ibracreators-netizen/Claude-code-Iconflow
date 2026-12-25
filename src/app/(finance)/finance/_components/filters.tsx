"use client";
import * as React from "react";
import Link from "next/link";
import { ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { MkChipRow } from "@/components/marketing/ui";
import { SHADOW } from "@/components/marketing/kit";
import { PAGE_SIZE } from "../_lib/params";
import { plainClick, useUrl } from "./use-url";

/** Un choix de filtre. `value` "" : « tout ». `count` : nombre de lignes, facultatif. */
export interface FilterOption { value: string; label: string; count?: number }

/**
 * Rangée de filtres : recherche sur toute la largeur, pastilles qui défilent au doigt, listes par deux sur téléphone ; tout
 * sur une ligne quand il y a la place. Les filtres lisent et écrivent l'adresse : la page, elle, filtre côté serveur.
 */
export function FilterBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-2.5 lg:gap-3", className)}>{children}</div>;
}

/** Recherche (?q=). Part après une courte pause dans la frappe, ou tout de suite avec Entrée. La page compare avec `matches(q, …)`. */
export function SearchFilter({ placeholder = "Rechercher…", param = "q", className }: { placeholder?: string; param?: string; className?: string }) {
  const { get, go, pending } = useUrl(), q = get(param);
  const [text, setText] = React.useState(q);
  // Ce qu'on vient d'envoyer ne réécrit pas le champ ; un retour en arrière ou « Effacer » le remet, lui, d'accord avec l'adresse.
  const [sent, setSent] = React.useState({ seen: q, pushed: q });
  if (q !== sent.seen) { setSent({ seen: q, pushed: sent.pushed }); if (q !== sent.pushed) setText(q); }
  const send = React.useCallback((raw: string) => {
    const v = raw.replace(/\s+/g, " ").trim();
    if (v === q) return;
    setSent((s) => ({ ...s, pushed: v })); go({ [param]: v }, { replace: true });
  }, [q, go, param]);
  React.useEffect(() => { const t = window.setTimeout(() => send(text), 350); return () => window.clearTimeout(t); }, [text, send]);
  return (
    <form role="search" className={cn("relative basis-full lg:basis-72", className)} onSubmit={(e) => { e.preventDefault(); send(text); }}>
      <Search className={cn("pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-mk-sub lg:left-3 lg:size-4", pending && "animate-pulse")} strokeWidth={1.8} aria-hidden />
      <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} autoComplete="off" enterKeyHint="search"
        className="h-12 w-full appearance-none rounded-[10px] border border-mk-input bg-surface pl-11 pr-11 text-[16px] text-mk-strong outline-none transition placeholder:text-mk-sub focus:border-accent focus:ring-2 focus:ring-accent/20 lg:h-10 lg:rounded-[8px] lg:pl-9 lg:text-[14px] [&::-webkit-search-cancel-button]:hidden" />
      {text ? <button type="button" aria-label="Effacer la recherche" onClick={() => { setText(""); send(""); }} className="absolute right-1 top-1/2 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-mk-icon hover:text-mk-strong"><X className="size-[18px]" /></button> : null}
    </form>
  );
}

function useChoice(param: string, reset: readonly string[] | undefined, fallback: string) {
  const url = useUrl(), [value, show] = React.useOptimistic(url.get(param) || fallback);
  const patch = (v: string) => ({ ...Object.fromEntries((reset ?? []).map((k) => [k, null])), [param]: v || null });
  return { value, pending: url.pending, select: (v: string) => url.go(patch(v), { first: () => show(v) }), link: (v: string) => ({
    href: url.href(patch(v)), scroll: false, prefetch: false, "aria-current": value === v ? ("true" as const) : undefined,
    onClick: (e: React.MouseEvent) => { if (plainClick(e)) { e.preventDefault(); url.go(patch(v), { first: () => show(v) }); } },
  }) };
}
/** Une pastille choisie mais hors de l'écran (téléphone) est ramenée en vue. Seule la rangée défile : scrollIntoView ferait aussi descendre la page. */
function useInView() {
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const chosen = box.current?.querySelector<HTMLElement>("[aria-current=true]"), row = chosen?.parentElement;
    if (chosen && row) row.scrollLeft += chosen.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - chosen.offsetWidth) / 2;
  }, []);
  return box;
}

/**
 * Pastilles d'un filtre (?etat=en_retard). La première est « tout » : `value: ""`. `reset` : autres paramètres à oublier quand on change.
 *   <ChipFilter param="etat" label="État" options={[{ value: "", label: "Toutes" }, { value: "en_retard", label: "En retard", count: 3 }]} />
 */
export function ChipFilter({ param, label, options, reset, className }: { param: string; label: string; options: readonly FilterOption[]; reset?: readonly string[]; className?: string }) {
  const c = useChoice(param, reset, ""), box = useInView();
  return (
    <div ref={box} aria-busy={c.pending} className={cn("min-w-0 basis-full lg:basis-auto", className)}>
      <MkChipRow label={label}>
        {options.map((o) => (
          <Link key={o.value} {...c.link(o.value)} className={cn("inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold transition lg:h-9 lg:px-3.5", c.value === o.value ? "bg-mk-pill text-mk-ink" : "bg-mk-chip text-mk-strong hover:bg-mk-strip")}>
            {o.label}{o.count !== undefined ? <span className={cn("tabular font-medium", c.value === o.value ? "opacity-80" : "text-mk-sub")}>{o.count}</span> : null}
          </Link>
        ))}
      </MkChipRow>
    </div>
  );
}

/**
 * Onglets d'une page (?type=devis). `value` du premier onglet : "" (c'est celui sans paramètre). `reset` : les filtres propres à un
 * onglet, oubliés quand on en change. Au-delà de trois onglets, un téléphone ne garde que le
 * nombre du premier : ils tiennent tous. `current` : l'onglet montré sans paramètre, quand aucun n'a la valeur "".
 *   <TabFilter param="type" label="Type de pièce" reset={["etat"]} options={[{ value: "", label: "Factures" }, { value: "devis", label: "Devis" }]} />
 */
export function TabFilter({ param, label, options, reset, current = "", className }: { param: string; label: string; options: readonly FilterOption[]; reset?: readonly string[]; current?: string; className?: string }) {
  const c = useChoice(param, reset, current), many = options.length > 3;
  return (
    <nav aria-label={label} aria-busy={c.pending} className={cn("gap-1 rounded-[10px] bg-mk-chip p-1", many ? "flex overflow-x-auto [scrollbar-width:none] lg:inline-flex" : "grid auto-cols-fr grid-flow-col lg:inline-grid", className)}>
      {options.map((o, n) => (
        <Link key={o.value} {...c.link(o.value)} className={cn("inline-flex h-10 items-center justify-center gap-1 whitespace-nowrap rounded-[8px] text-[14px] font-medium transition sm:gap-1.5 sm:px-4 lg:h-9", many ? "flex-auto shrink-0 px-2" : "min-w-0 px-2", c.value === o.value ? cn("bg-surface text-mk-strong", SHADOW) : "text-mk-sub hover:text-mk-strong")}>
          {o.label}{o.count !== undefined ? <span className={cn("tabular text-mk-sub", many && n > 0 && "max-sm:hidden")}>{o.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Liste déroulante (?client=…). `all` : libellé de « tout ». Sur téléphone, c'est la roue du système.
 *   <SelectFilter param="client" label="Client" all="Tous les clients" options={clients.map((c) => ({ value: c.id, label: c.name }))} />
 */
export function SelectFilter({ param, label, all, options, reset, className }: { param: string; label: string; all: string; options: readonly FilterOption[]; reset?: readonly string[]; className?: string }) {
  const c = useChoice(param, reset, "");
  return (
    <div aria-busy={c.pending} className={cn("relative min-w-0 grow basis-[calc(50%-5px)] lg:grow-0 lg:basis-52", className)}>
      <select aria-label={label} value={c.value} onChange={(e) => c.select(e.target.value)}
        className={cn("h-12 w-full appearance-none truncate rounded-[10px] border bg-surface pl-3.5 pr-10 text-[16px] outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20 lg:h-10 lg:rounded-[8px] lg:pl-3 lg:text-[14px]", c.value ? "border-accent/60 font-medium text-accent-2" : "border-mk-input text-mk-text")}>
        <option value="">{all}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}{o.count !== undefined ? ` (${o.count})` : ""}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-mk-sub" aria-hidden />
    </div>
  );
}

/** « Effacer les filtres », seulement si l'un de ces paramètres est posé. */
export function ClearFilters({ params, className }: { params: readonly string[]; className?: string }) {
  const { get, href, go } = useUrl();
  if (!params.some((p) => get(p))) return null;
  const patch = Object.fromEntries(params.map((p) => [p, null]));
  return <Link href={href(patch)} scroll={false} prefetch={false} onClick={(e) => { if (plainClick(e)) { e.preventDefault(); go(patch); } }} className={cn("inline-flex h-10 items-center gap-1.5 rounded-[8px] px-3 text-[14px] font-medium text-accent-2 hover:bg-mk-chip lg:h-9", className)}><X className="size-4" aria-hidden />Effacer les filtres</Link>;
}

/** « Afficher plus » d'une longue liste (?n=100) : 50 lignes de plus, sans perdre sa place. */
export function ShowMore({ shown, total }: { shown: number; total: number }) {
  const { href, go, pending } = useUrl(), patch = { n: String(shown + PAGE_SIZE) }, more = Math.min(PAGE_SIZE, total - shown);
  if (more <= 0) return null;
  return (
    <Link href={href(patch)} scroll={false} prefetch={false} aria-busy={pending} onClick={(e) => { if (plainClick(e)) { e.preventDefault(); go(patch, { replace: true }); } }}
      className={cn("flex h-12 items-center justify-center border-t border-mk-line text-[14px] font-medium text-accent-2 transition hover:bg-surface-2", pending && "opacity-60")}>
      Afficher {more} de plus <span className="ml-1 text-mk-sub">({shown} sur {total})</span>
    </Link>
  );
}
