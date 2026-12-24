"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Building2, Handshake, ReceiptText, Search, TriangleAlert, Wallet, type LucideIcon } from "lucide-react";
import { MkCard, MkEmpty, MkList, MkRoundGrid, MkRoundLink, MkRow, MkSearchField } from "@/components/marketing/ui";
import { cn } from "@/lib/utils";
import { financeApps, type FinanceApp } from "../_lib/apps";
import type { FinanceSection } from "../_lib/search";

const PATH = "/finance/rechercher";
const ICON: Record<FinanceSection["key"], LucideIcon> = { factures: ReceiptText, clients: Building2, ventes: Handshake, depenses: Wallet };
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Pages dont le nom ou les mots-clés contiennent tous les mots tapés ; celles dont le nom commence par le premier mot d'abord. */
function matchPages(apps: Array<FinanceApp & { group: string }>, term: string) {
  const words = norm(term).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const starts = (a: FinanceApp) => (norm(a.label).split(/\s+/).some((w) => w.startsWith(words[0])) ? 0 : 1);
  return apps.filter((a) => { const hay = norm(`${a.label} ${a.words ?? ""}`); return words.every((w) => hay.includes(w)); }).sort((a, b) => starts(a) - starts(b)).slice(0, 8);
}

export function SearchView({ q, allowed, sections, withData }: { q: string; allowed: string[]; sections: FinanceSection[]; withData: boolean }) {
  const router = useRouter();
  const [value, setValue] = React.useState(q);
  const [pending, start] = React.useTransition();
  const term = value.trim();
  const go = React.useCallback((t: string) => start(() => router.replace(t ? `${PATH}?q=${encodeURIComponent(t)}` : PATH, { scroll: false })), [router]);
  // La recherche part 250 ms après la dernière frappe.
  React.useEffect(() => {
    if (term === q) return;
    const t = window.setTimeout(() => go(term), 250);
    return () => window.clearTimeout(t);
  }, [term, q, go]);

  const pages = React.useMemo(() => financeApps(allowed).flatMap((g) => g.apps.map((a) => ({ ...a, group: g.title }))).filter((a) => a.href !== PATH), [allowed]);
  const hits = React.useMemo(() => matchPages(pages, term), [pages, term]);
  const stale = term !== q || pending;
  const shown = sections.filter((s) => s.failed || s.hits.length);
  const total = hits.length + (stale ? 0 : shown.reduce((n, s) => n + s.hits.length, 0));
  const nothing = !stale && !hits.length && !shown.length;

  return (
    <div className="mx-auto w-full max-w-2xl">
      <form role="search" onSubmit={(e) => { e.preventDefault(); if (term !== q) go(term); (document.activeElement as HTMLElement | null)?.blur(); }}
        className="sticky top-16 z-20 -mx-4 -mt-2 bg-surface px-4 pb-3 pt-2 lg:static lg:mx-0 lg:mt-0 lg:bg-transparent lg:px-0 lg:pb-5 lg:pt-0">
        <MkSearchField icon={Search} value={value} onChange={(e) => setValue(e.target.value)} placeholder={withData ? "Facture, client, dépense, page…" : "Rechercher une page…"}
          aria-label="Rechercher dans Finance" autoFocus maxLength={80} enterKeyHint="search" autoComplete="off" spellCheck={false} />
      </form>

      {!term ? (
        <MkCard title="Pages" bodyClassName="pt-4">
          <MkRoundGrid>{pages.slice(0, 8).map((a) => <MkRoundLink key={a.key} href={a.href} icon={a.icon} label={a.label} />)}</MkRoundGrid>
        </MkCard>
      ) : (
        <div className="space-y-5" aria-busy={stale}>
          <p className="sr-only" aria-live="polite">{stale ? "Recherche en cours" : `${total} résultat${total > 1 ? "s" : ""}`}</p>
          {hits.length ? <Section title="Pages">{hits.map((a) => <MkRow key={a.key} href={a.href} title={a.label} subtitle={a.group} leading={<Round icon={a.icon} />} />)}</Section> : null}
          {withData && term.length < 2 ? <p className="px-1 text-[14px] text-mk-sub">Tape au moins 2 caractères pour chercher aussi dans les factures, les clients et les dépenses.</p> : null}
          {term.length >= 2 && shown.length ? (
            <div className={cn("space-y-5 transition-opacity", stale && "opacity-50")}>
              {shown.map((s) => s.failed ? (
                <MkEmpty key={s.key} icon={TriangleAlert}>{s.title}&nbsp;: la lecture a échoué. Réessaie dans un instant.</MkEmpty>
              ) : (
                <Section key={s.key} title={s.title} more={s.total - s.hits.length}>
                  {s.hits.map((h) => <MkRow key={h.id} href={h.href} title={h.title} subtitle={h.sub || undefined} meta={h.meta} leading={<Round icon={ICON[s.key]} />} />)}
                </Section>
              ))}
            </div>
          ) : null}
          {nothing ? <MkEmpty>Aucun résultat pour «&nbsp;{term}&nbsp;».</MkEmpty> : null}
          {stale && !hits.length && !shown.length && term.length >= 2 ? <p className="px-1 text-[14px] text-mk-sub">Recherche…</p> : null}
        </div>
      )}
    </div>
  );
}

const Round = ({ icon: Icon }: { icon: LucideIcon }) => (
  <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-mk-input bg-surface text-mk-icon"><Icon className="size-5" strokeWidth={1.7} /></span>
);

/** Une famille de résultats. `more` : ceux qui ne tiennent pas dans la liste. */
function Section({ title, more = 0, children }: { title: string; more?: number; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-[15px] font-semibold text-mk-strong">{title}</h2>
      <MkList label={title}>{children}</MkList>
      {more > 0 ? <p className="mt-1.5 px-1 text-[13px] text-mk-sub">{more === 1 ? "Un autre résultat" : `${more} autres résultats`}&nbsp;: précise ta recherche.</p> : null}
    </section>
  );
}
