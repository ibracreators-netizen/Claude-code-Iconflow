import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUp, Check, Eye, TriangleAlert, type LucideIcon } from "lucide-react";
import { MORNING_HREF } from "@/lib/cockpit/missing";
import type { Metric, Score, Zone } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { change, tidy, valueParts, ZONE_WORD } from "./format";
import { MorningLink } from "./morning-link";

/* Petites pièces du cockpit, sans lecture ni état : elles s'affichent côté serveur comme dans le navigateur. */

/** Une couleur n'est jamais seule : chaque zone a son icône et son mot. */
export const ZONE_ICON: Record<Zone, LucideIcon> = { vert: Check, orange: Eye, rouge: TriangleAlert };

/**
 * Anneau de score. L'arc part du haut et se remplit une fois. Sans valeur : piste grise et « — », jamais 0 %.
 * `label` : ce que lit un lecteur d'écran avant le pourcentage.
 */
export function Ring({ score, label, size, stroke, children, delay = 0, className }: { score: Pick<Score, "value" | "zone">; label: string; size: number; stroke: number; children?: React.ReactNode; delay?: number; className?: string }) {
  const r = (size - stroke) / 2, { value, zone } = score;
  return (
    <span role="img" aria-label={value === null || !zone ? `${label} : pas encore de score` : `${label} : ${value} %, ${ZONE_WORD[zone].toLowerCase()}`} data-zone={zone ?? undefined}
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)} style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 size-full -rotate-90" fill="none" strokeWidth={stroke} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--ck-track)" strokeDasharray={value === null ? "3 5" : undefined} pathLength={value === null ? 160 : undefined} />
        {value ? <circle cx={size / 2} cy={size / 2} r={r} pathLength={100} stroke="var(--z)" strokeLinecap="round" strokeDasharray={`${value} 100`} className="ck-arc" style={{ "--delay": `${delay}ms` } as React.CSSProperties} /> : null}
      </svg>
      <span className="relative" aria-hidden>{children ?? <span className="font-semibold tabular-nums tracking-[-0.02em]" style={{ fontSize: size * 0.27 }}>{value ?? "—"}{value === null ? null : <span className="font-medium opacity-60" style={{ fontSize: size * 0.16 }}>&nbsp;%</span>}</span>}</span>
    </span>
  );
}

/** Pourcentage d'un chiffre : icône de la zone et nombre, sur un fond très léger. Rien si le chiffre n'est pas jugé. */
export function ZonePill({ pct, zone, counted = true, className }: { pct: number | null; zone: Zone | null; counted?: boolean; className?: string }) {
  if (pct === null || !zone) return null;
  const Icon = ZONE_ICON[zone];
  return (
    <span data-zone={zone} className={cn("inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-(--z-soft) pl-2 pr-2.5 text-[13px] font-semibold tabular-nums text-(--z-ink)", !counted && "opacity-60", className)}>
      <Icon className="size-3.5" strokeWidth={2.6} aria-hidden />{pct}&nbsp;%<span className="sr-only">, {ZONE_WORD[zone].toLowerCase()}{counted ? "" : ", pas compté dans ton score"}</span>
    </span>
  );
}
/** Le mot de la zone avec son icône : « À surveiller ». */
export function ZoneWord({ zone, className }: { zone: Zone; className?: string }) {
  const Icon = ZONE_ICON[zone];
  return <span data-zone={zone} className={cn("inline-flex items-center gap-1.5 font-semibold text-(--z-ink)", className)}><Icon className="size-[1.1em]" strokeWidth={2.6} aria-hidden />{ZONE_WORD[zone]}</span>;
}

/** La valeur en grand, son unité plus petite, l'évolution depuis la période d'avant (grise : c'est la pastille qui juge), et une précision. */
export function BigValue({ m, note, className }: { m: Pick<Metric, "value" | "before" | "unit">; note?: string | null; className?: string }) {
  const [n, unit] = valueParts(m.value, m.unit), c = change(m), Way = c?.way === "up" ? ArrowUp : c?.way === "down" ? ArrowDown : null;
  return (
    <span className={cn("flex flex-wrap items-baseline gap-x-2.5 text-[26px] font-semibold leading-8 tracking-[-0.02em] text-mk-strong tabular-nums", className)}>
      <span className="whitespace-nowrap">{n}{unit ? <span className="text-[0.62em] font-medium tracking-normal text-mk-sub">{unit}</span> : null}</span>
      {c ? <span className="inline-flex items-center gap-0.5 whitespace-nowrap text-[13px] font-medium tracking-normal text-mk-sub">{Way ? <Way className="size-3.5" strokeWidth={2.2} aria-hidden /> : null}<span className="sr-only">{c.way === "up" ? "en hausse de " : c.way === "down" ? "en baisse de " : ""}</span>{c.text}</span> : null}
      {note ? <span className="text-[13px] font-normal leading-5 tracking-normal text-mk-sub">{tidy(note)}</span> : null}
    </span>
  );
}

/** Lien vers une page : navigation interne dans le cockpit, vrai chargement vers une autre application (chacune a son cadre). Le point du matin s'ouvre sur place. */
export function AppLink({ href, className, children, ...rest }: { href: string } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  if (href === MORNING_HREF) return <MorningLink className={className}>{children}</MorningLink>;
  return /^(#|\/cockpit(\/|\?|#|$))/.test(href) ? <Link href={href} className={className} {...rest}>{children}</Link> : <a href={href} className={className} {...rest}>{children}</a>;
}
/** Lien-geste discret, cible de 40 px : « Relier → ». */
export function GoLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return <AppLink href={href} className={cn("group inline-flex min-h-10 items-center gap-1 text-[14px] font-semibold text-accent-2", className)}>{children}<ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden /></AppLink>;
}

/** Titre d'une partie de la page. `score` : son anneau devant. */
export function SectionHead({ id, title, says, score, action }: { id: string; title: string; says?: React.ReactNode; score?: Score; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 lg:mb-5">
      {score ? <Ring score={score} label={title} size={60} stroke={7} className="text-mk-strong" /> : null}
      <div className="min-w-0 flex-1 basis-56">
        <h2 id={id} className="text-[21px] font-semibold leading-7 tracking-[-0.015em] text-mk-strong lg:text-[22px]">{title}</h2>
        {says ? <p className="mt-0.5 max-w-[68ch] text-pretty text-[15px] leading-relaxed text-mk-text">{typeof says === "string" ? tidy(says) : says}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** Un pilier encore vide : son anneau gris, ce qu'il montrera, et le geste pour l'allumer. Une seule carte, pas d'avertissement. */
export function EmptyPillar({ id, title, score, children, href, label, down }: { /** La lecture a échoué : rien à remplir, il faut attendre. */ down?: boolean;  id: string; title: string; score: Score; children: string; href: string; label: string }) {
  return (
    <div className="flex h-full items-start gap-4 rounded-[22px] bg-mk-chip p-5 lg:p-6">
      <Ring score={score} label={title} size={60} stroke={7} className="text-mk-strong" />
      <div className="min-w-0"><h2 id={id} className="text-[19px] font-semibold leading-7 tracking-[-0.01em] text-mk-strong">{title}</h2><p className="mt-0.5 text-pretty text-[15px] leading-relaxed text-mk-text">{down ? "Impossible à lire pour le moment. Rien n'est perdu : tout reviendra ici tel quel." : children}</p>{down ? null : <GoLink href={href}>{label}</GoLink>}</div>
    </div>
  );
}

/** Mini-courbe : la forme des douze dernières périodes, le dernier point à la couleur de la zone. Les trous restent des trous. */
export function Spark({ values: all, zone, width = 96, height = 34 }: { values: (number | null)[]; zone: Zone | null; width?: number; height?: number }) {
  const values = all.slice(Math.max(0, all.findIndex((v) => v !== null))), known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return null;
  const min = Math.min(...known), span = Math.max(...known) - min || 1, x = (i: number) => 4 + (i / (values.length - 1)) * (width - 9), y = (v: number) => 5 + (1 - (v - min) / span) * (height - 10);
  let d = "", open = false;
  values.forEach((v, i) => { if (v === null) { open = false; return; } d += `${open ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; open = true; });
  const last = values.findLastIndex((v) => v !== null);
  return (
    <svg data-zone={zone ?? undefined} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0" aria-hidden>
      <path d={d} fill="none" stroke="var(--ck-thread)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(last)} cy={y(values[last]!)} r="4" fill={zone ? "var(--z)" : "var(--mk-icon)"} stroke="var(--surface)" strokeWidth="2" />
    </svg>
  );
}
