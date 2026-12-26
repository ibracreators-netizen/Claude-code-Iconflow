"use client";
import * as React from "react";
import type { Point, Unit } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { valueText } from "./format";

/** Quantités et taux partent de zéro ; ce qui bouge peu (sommeil, cœur, fortune) se lit sur sa propre plage. */
const FROM_ZERO: readonly Unit[] = ["eur", "nombre", "pct", "minutes", "note", "mois"];

/**
 * Courbe des douze périodes, dessinée en SVG. La période visée (doigt, souris ou flèches du clavier) se lit au-dessus de la courbe,
 * à une place fixe ; sans rien toucher, c'est la dernière. `line` : l'objectif, le repère ou ta normale, en pointillé.
 */
export function Courbe({ points: all12, unit, label, line, zero = FROM_ZERO.includes(unit), tall, accent }: { points: Point[]; unit: Unit; label: string; line?: { value: number; label: string } | null; zero?: boolean; tall?: boolean; accent?: boolean }) {
  const [at, setAt] = React.useState<number | null>(null), id = React.useId();
  // Avant la première donnée, il n'y a rien à montrer : la courbe commence là où l'histoire commence.
  const points = all12.slice(Math.max(0, all12.findIndex((p) => p.value !== null)));
  const known = points.map((p) => p.value).filter((v): v is number => v !== null);
  if (known.length < 2) return <p className="rounded-xl bg-mk-chip px-4 py-5 text-center text-[14px] leading-relaxed text-mk-sub">La courbe se dessine à partir de deux périodes.</p>;
  const all = line ? [...known, line.value] : known, lo = Math.min(...all, ...(zero ? [0] : [])), hi = Math.max(...all), pad = (hi - lo || Math.abs(hi) || 1) * (zero ? 0.06 : 0.14);
  const min = zero && lo === 0 ? 0 : lo - pad, max = hi + pad, n = points.length - 1;
  const x = (i: number) => (i / n) * 100, y = (v: number) => (1 - (v - min) / (max - min)) * 100;
  const runs: number[][] = [];
  points.forEach((p, i) => { if (p.value === null) return; const run = runs[runs.length - 1]; if (run && run[run.length - 1] === i - 1) run.push(i); else runs.push([i]); });
  const path = (run: number[]) => run.map((i, k) => `${k ? "L" : "M"}${x(i)} ${y(points[i].value!)}`).join("");
  const last = points.findLastIndex((p) => p.value !== null), shown = at ?? last, p = points[shown], color = accent ? "var(--accent)" : "var(--mk-strong)";
  const pick = (e: React.PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n)))); };
  return (
    <figure className="min-w-0">
      <figcaption className="flex items-baseline justify-between gap-3 text-[13px] text-mk-sub">
        <span className="tabular-nums">{p.label}</span><span className="text-[16px] font-semibold text-mk-strong tabular-nums" aria-live="polite">{p.value === null ? "Pas de donnée" : valueText(p.value, unit)}</span>
      </figcaption>
      <div role="slider" tabIndex={0} aria-label={`${label}, période par période`} aria-valuemin={0} aria-valuemax={n} aria-valuenow={shown} aria-valuetext={`${p.label} : ${valueText(p.value, unit)}`}
        onPointerMove={pick} onPointerDown={pick} onPointerLeave={(e) => { if (e.pointerType === "mouse") setAt(null); }} onBlur={() => setAt(null)}
        onKeyDown={(e) => { const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (d) { e.preventDefault(); setAt(Math.max(0, Math.min(n, shown + d))); } }}
        className={cn("relative mx-1.5 mt-2 touch-pan-y select-none outline-offset-8", tall ? "h-[150px] lg:h-[230px]" : "h-[132px]")}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
          <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.14" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
          <line x1="0" x2="100" y1="100" y2="100" stroke="var(--mk-line)" vectorEffect="non-scaling-stroke" />
          {runs.filter((r) => r.length > 1).map((r) => <path key={`a${r[0]}`} d={`${path(r)}L${x(r[r.length - 1])} 100L${x(r[0])} 100Z`} fill={`url(#${id})`} />)}
          {line ? <line x1="0" x2="100" y1={y(line.value)} y2={y(line.value)} stroke="var(--mk-sub)" strokeWidth="1.5" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" /> : null}
          {runs.map((r) => <path key={r[0]} d={path(r)} fill="none" stroke={color} strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
          {at !== null ? <line x1={x(at)} x2={x(at)} y1="0" y2="100" stroke="var(--mk-input)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" /> : null}
        </svg>
        {p.value !== null ? <span className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-surface" style={{ left: `${x(shown)}%`, top: `${y(p.value)}%`, background: color }} aria-hidden /> : null}
        {runs.filter((r) => r.length === 1 && r[0] !== shown).map((r) => <span key={r[0]} className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${x(r[0])}%`, top: `${y(points[r[0]].value!)}%`, background: color }} aria-hidden />)}
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[12.5px] text-mk-sub">
        <span>{points.length} périodes, jusqu&apos;à aujourd&apos;hui</span>
        {line ? <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-[1.5px] border-dashed border-mk-sub" aria-hidden />{line.label} : <span className="tabular-nums">{valueText(line.value, unit)}</span></span> : null}
      </div>
    </figure>
  );
}
