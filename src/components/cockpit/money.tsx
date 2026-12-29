import { CARD } from "@/components/marketing/kit";
import { METRICS } from "@/lib/cockpit/catalogue";
import { ACCOUNT_KINDS, type CockpitView } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { BalancesButton } from "./balances";
import { BigValue, EmptyPillar, GoLink, SectionHead, ZonePill } from "./bits";
import { Courbe } from "./courbe";
import { FicheButton } from "./fiche";
import { shortDay, tidy, valueText } from "./format";

/** Argent perso et fortune : le grand chiffre et sa courbe, de quoi elle est faite, et combien de temps elle te porte. */
export function Money({ view }: { view: CockpitView }) {
  const { wealth: w, metrics, pillars } = view, { fortune, liberte } = metrics;
  if (w.net === null) return (
    <section id="argent" aria-labelledby="ck-money" className="scroll-mt-20"><EmptyPillar id="ck-money" title="Ton argent et ta fortune" score={pillars.argent} down={view.sources.some((s) => s.key === "argent" && s.state === "panne")} href="/cockpit/argent" label={w.accounts.length ? "Mettre mes soldes" : "Ajouter mes comptes"}>Ta fortune, sa courbe et tes mois de liberté se dessinent dès le premier solde. Personne d&apos;autre que toi ne les voit.</EmptyPillar></section>
  );
  return (
    <section id="argent" aria-labelledby="ck-money" className="scroll-mt-20">
      <SectionHead id="ck-money" title="Ton argent et ta fortune" says={pillars.argent.says} score={pillars.argent} action={w.accounts.length ? <BalancesButton today={view.today} accounts={w.accounts} /> : null} />
        <div className={cn(CARD, "lg:grid lg:grid-cols-[1.15fr_1fr]")}>
          <div className="p-5 lg:border-r lg:border-mk-line lg:p-7">
            <FicheButton id="fortune" className="block w-full rounded-xl text-left">
              <span className="block text-[14px] font-medium text-mk-text">Fortune nette</span>
              <BigValue m={fortune} className="mt-0.5 text-[42px] leading-[52px] tracking-[-0.035em]" />
            </FicheButton>
            <div className="mt-5"><Courbe points={w.history} unit="eur" label="Fortune nette" zero={false} tall accent /></div>
          </div>
          <div className="flex flex-col border-t border-mk-line p-5 lg:border-t-0 lg:p-7">
            <Freedom m={liberte} />
            <h3 className="mt-7 text-[14px] font-medium text-mk-text">De quoi elle est faite</h3>
            <Parts wealth={w} />
            {w.asOf ? <p className="mt-auto pt-4 text-[13px] text-mk-sub">Soldes du {shortDay(w.asOf).replace(/\.$/, "")}. Le compte de l&apos;agence n&apos;est pas compté.</p> : null}
          </div>
        </div>
    </section>
  );
}

/** Mois de liberté : une case par mois visé, remplies jusqu'où l'argent disponible te porte. */
function Freedom({ m }: { m: CockpitView["metrics"]["liberte"] }) {
  if (m.value === null) return m.missing ? <div><p className="text-[14px] font-medium text-mk-text">{m.label}</p><p className="mt-1 text-[14.5px] text-mk-text">{m.missing.text}</p><GoLink href={m.missing.href}>{m.missing.label}</GoLink></div> : null;
  const goal = Math.max(1, Math.min(24, Math.ceil(m.target ?? METRICS.liberte.reference?.value ?? 6)));
  return (
    <FicheButton id="liberte" className="block w-full rounded-xl text-left">
      <span className="flex min-h-7 items-center justify-between gap-3"><span className="text-[14px] font-medium text-mk-text">{m.label}</span><ZonePill pct={m.pct} zone={m.zone} counted={m.counted} /></span>
      <BigValue m={m} />
      <span data-zone={m.zone ?? undefined} aria-hidden className="my-2.5 flex gap-1">
        {Array.from({ length: goal }, (_, i) => <span key={i} className="h-2.5 flex-1 overflow-hidden rounded-full bg-(--ck-track)"><span className="block h-full rounded-full bg-(--z)" style={{ width: `${Math.max(0, Math.min(1, m.value! - i)) * 100}%` }} /></span>)}
      </span>
      {/* Sa phrase est déjà dans la chaîne, plus haut : ici, de quoi le chiffre est fait. */}
      {m.detail ? <span className="block text-[14.5px] leading-[1.45] text-mk-text">{tidy(m.detail)}</span> : null}
    </FicheButton>
  );
}

/** Répartition : une barre par type, à la même échelle ; les dettes en gris, avec leur signe moins. */
function Parts({ wealth: w }: { wealth: CockpitView["wealth"] }) {
  const rows = [...w.byKind.filter((k) => k.kind !== "dette" && k.kind !== "pro").sort((a, b) => b.amount - a.amount).map((k) => ({ ...k, debt: false })), ...(w.debts > 0 ? [{ kind: "dette" as const, label: ACCOUNT_KINDS.dette, amount: w.debts, debt: true }] : [])];
  const top = Math.max(...rows.map((r) => Math.abs(r.amount)), 1);
  return (
    <ul className="mt-3 space-y-3">
      {rows.map((r) => (
        <li key={r.kind}>
          <span className="flex items-baseline justify-between gap-3 text-[14.5px]"><span className="text-mk-text">{r.label.replace(/ \(.*\)$/, "")}</span><span className="whitespace-nowrap font-semibold text-mk-strong tabular-nums">{r.debt ? "− " : ""}{valueText(r.amount, "eur")}</span></span>
          <span aria-hidden className="mt-1.5 block h-2 overflow-hidden rounded-full bg-(--ck-track)"><span className={cn("block h-full rounded-full", r.debt ? "bg-mk-sub" : "bg-accent")} style={{ width: `${Math.max(1.5, (Math.abs(r.amount) / top) * 100)}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}
