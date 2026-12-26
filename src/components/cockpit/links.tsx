import { CARD, Pill } from "@/components/marketing/kit";
import type { CockpitView, HealthLink } from "@/lib/cockpit/types";
import { MEASURES } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { SectionHead } from "./bits";
import { tidy, valueText } from "./format";

const OUT: Record<HealthLink["outcome"], { title: string; text: (v: number) => string }> = {
  rdv: { title: "rendez-vous tenus", text: (v) => `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} rendez-vous` },
  ventes: { title: "ventes", text: (v) => `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ${v >= 2 ? "ventes" : "vente"}` },
  signe: { title: "montant signé", text: (v) => valueText(v, "eur") },
};
/** Les deux moitiés, dites simplement. */
const HALVES: Partial<Record<HealthLink["health"], [string, string]>> = { sommeil: ["Quand tu dors plus", "Quand tu dors moins"], recuperation: ["Quand tu récupères bien", "Quand tu récupères mal"], energie: ["Quand tu as de l'énergie", "Quand tu en manques"], activite: ["Quand tu bouges plus", "Quand tu bouges moins"], pas: ["Quand tu marches plus", "Quand tu marches moins"] };
const HEALTH: Partial<Record<HealthLink["health"], string>> = { sommeil: "Sommeil", recuperation: "Récupération", energie: "Énergie", activite: "Activité", pas: "Marche" };

/** Ce qui va ensemble : une semaine de santé face à une semaine d'agence. Un lien se montre avec ses deux moitiés, jamais comme une cause. */
export function Links({ view }: { view: CockpitView }) {
  const { found, weeks, needed, says } = view.links;
  return (
    <section aria-labelledby="ck-links">
      <SectionHead id="ck-links" title="Ce qui va ensemble chez toi" says={found.length ? "Tes semaines de santé, face à tes semaines d'agence." : undefined} />
      {found.length ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {found.map((l) => {
            const unit = MEASURES[l.health].unit, top = Math.max(l.high.outcome, l.low.outcome, 0.001);
            return (
              <li key={`${l.health}-${l.outcome}`} className={cn(CARD, "p-5")}>
                <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[16px] font-semibold text-mk-strong">{HEALTH[l.health] ?? MEASURES[l.health].label} et {OUT[l.outcome].title}</h3><Pill tone={l.solid ? "teal" : "neutral"}>{l.solid ? "Lien net" : "Piste à confirmer"}</Pill></div>
                <dl className="mt-4 space-y-3">
                  {([[HALVES[l.health]?.[0] ?? "Semaines hautes", l.high, "bg-accent"], [HALVES[l.health]?.[1] ?? "Semaines basses", l.low, "bg-(--ck-thread)"]] as const).map(([who, half, tint]) => (
                    <div key={who}>
                      <dt className="flex items-baseline justify-between gap-3 text-[14px] text-mk-text"><span>{who} <span className="whitespace-nowrap text-mk-sub">({valueText(half.health, unit)})</span></span><span className="whitespace-nowrap font-semibold text-mk-strong tabular-nums">{OUT[l.outcome].text(half.outcome)}</span></dt>
                      <dd aria-hidden className="mt-1.5 h-3 overflow-hidden rounded-full bg-(--ck-track)"><span className={cn("block h-full rounded-full", tint)} style={{ width: `${(half.outcome / top) * 100}%` }} /></dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-4 text-[14.5px] leading-[1.45] text-mk-text">{tidy(l.says)}</p>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="rounded-2xl bg-mk-chip p-5">
          {weeks < needed && !view.sources.some((s) => (s.key === "sante" || s.key === "marketing") && s.state === "panne") ? <span role="img" aria-label={`${weeks} semaines sur ${needed}`} className="mb-3 flex max-w-[360px] gap-1.5">{Array.from({ length: needed }, (_, i) => <span key={i} className={cn("h-2.5 flex-1 rounded-full", i < weeks ? "bg-accent" : "bg-(--ck-thread) opacity-60")} />)}</span> : null}
          <p className="max-w-[62ch] text-[15px] leading-relaxed text-mk-text">{says}</p>
        </div>
      )}
    </section>
  );
}
