"use client";
import * as React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { SHADOW } from "@/components/marketing/kit";
import { shiftPeriod, type Period } from "@/lib/finance/calc";
import { ALL_DATES, periodAt, periodTitle, type PeriodKind } from "../_lib/params";
import { plainClick, useUrl } from "./use-url";

const KINDS: { kind: PeriodKind; label: string; now: string }[] = [
  { kind: "mois", label: "Mois", now: "Ce mois" }, { kind: "trimestre", label: "Trimestre", now: "Ce trimestre" }, { kind: "annee", label: "Année", now: "Cette année" },
];
const BOX = "inline-flex h-11 shrink-0 items-center justify-center rounded-[10px] border border-mk-input bg-surface text-[14px] font-medium text-mk-text transition lg:h-9 lg:rounded-[8px]";

/**
 * Période de la page, dans l'adresse (?p=2026-12, 2026-T4, 2026) ; les autres paramètres restent. La page la lit avec
 * readPeriod(params, today), ou readPeriodOrAll(…) si elle peut tout montrer (`all` ajoute alors « Tout »).
 * Le jour vient du serveur : l'horloge de l'appareil ne décide pas de « ce mois ». La réponse au doigt est immédiate :
 * plusieurs appuis de suite sur « › » avancent d'autant, sans attendre les chiffres.
 */
export function PeriodNav({ period, today, all, className }: { period: Period | null; today: string; all?: boolean; className?: string }) {
  const { href, go, pending } = useUrl();
  const [shown, show] = React.useOptimistic(period);
  const kind = shown?.kind ?? null, now = periodAt(today, kind ?? "mois"), current = shown?.key === now.key;
  // Changer de nature garde le jour affiché le plus proche d'aujourd'hui : « 2025 » donne décembre 2025, l'année en cours donne ce mois.
  const near = !shown || (today >= shown.from && today <= shown.to) ? today : today < shown.from ? shown.from : shown.to;
  const to = (next: Period | null) => {
    const patch = { p: next?.key ?? ALL_DATES };
    return { href: href(patch), scroll: false, prefetch: false, onClick: (e: React.MouseEvent) => { if (plainClick(e)) { e.preventDefault(); go(patch, { first: () => show(next) }); } } } as const;
  };
  const segment = (on: boolean) => cn("inline-flex h-10 items-center justify-center whitespace-nowrap rounded-[8px] px-3 text-[14px] font-medium transition lg:h-8 lg:px-3.5", on ? cn("bg-surface text-mk-strong", SHADOW) : "text-mk-sub hover:text-mk-strong");
  return (
    <nav aria-label="Période" aria-busy={pending} className={cn("flex flex-col gap-2.5 lg:flex-row lg:items-center lg:gap-3", className)}>
      <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-[10px] bg-mk-chip p-1">
        {all ? <Link {...to(null)} aria-current={!shown ? "true" : undefined} className={segment(!shown)}>Tout</Link> : null}
        {KINDS.map((k) => <Link key={k.kind} {...to(kind === k.kind ? shown : periodAt(near, k.kind))} aria-current={kind === k.kind ? "true" : undefined} className={segment(kind === k.kind)}>{k.label}</Link>)}
      </div>
      {shown ? (
        <div className="flex min-w-0 items-center gap-2">
          <Link {...to(shiftPeriod(shown, -1))} aria-label={`Période précédente : ${periodTitle(shiftPeriod(shown, -1))}`} className={cn(BOX, "w-11 hover:bg-mk-chip lg:w-9")}><ChevronLeft className="size-5 lg:size-4" aria-hidden /></Link>
          <p aria-live="polite" className={cn("min-w-0 flex-1 text-center text-[16px] font-semibold leading-tight text-mk-strong transition-opacity lg:w-[172px] lg:flex-none lg:text-[15px]", pending && "opacity-60")}>{periodTitle(shown)}</p>
          <Link {...to(shiftPeriod(shown, 1))} aria-label={`Période suivante : ${periodTitle(shiftPeriod(shown, 1))}`} className={cn(BOX, "w-11 hover:bg-mk-chip lg:w-9")}><ChevronRight className="size-5 lg:size-4" aria-hidden /></Link>
          {/* Toujours à sa place : la flèche « suivant » ne bouge pas sous le doigt quand on change de période. */}
          {current ? <span className={cn(BOX, "border-transparent bg-transparent px-3 text-mk-sub")}>{KINDS.find((k) => k.kind === kind)!.now}</span>
            : <Link {...to(now)} className={cn(BOX, "px-3 text-accent-2 hover:bg-mk-chip")}>{KINDS.find((k) => k.kind === kind)!.now}</Link>}
        </div>
      ) : null}
    </nav>
  );
}
