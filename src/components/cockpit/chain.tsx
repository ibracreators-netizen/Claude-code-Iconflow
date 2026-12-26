import Link from "next/link";
import { HandCoins, Handshake, Megaphone, UserRound, type LucideIcon } from "lucide-react";
import { CARD } from "@/components/marketing/kit";
import { whopHand } from "@/lib/cockpit/bank";
import { METRIC_KEYS } from "@/lib/cockpit/catalogue";
import { STAGES, WINDOWS, type CockpitView, type Passage, type StageKey, type WindowKey } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { BankRow, bankInChain, WhopRow } from "./bank";
import { tidy, valueText } from "./format";
import { MetricRow, MissingRows } from "./metric-row";

const STAGE: Record<StageKey, { icon: LucideIcon; ask: string }> = {
  attirer: { icon: Megaphone, ask: "Combien de gens arrivent" }, vendre: { icon: Handshake, ask: "Combien te disent oui" },
  encaisser: { icon: HandCoins, ask: "Combien rentre vraiment" }, toi: { icon: UserRound, ask: "Combien te revient" },
};
const KEYS = Object.keys(STAGES) as StageKey[];

/** Ce qui passe d'une étape à la suivante, en vrais nombres. null : rien à dire encore, le fil reste nu. */
function between(view: CockpitView, stage: StageKey): { big: string; small: string } | null {
  const find = (from: Passage["from"]) => view.passages.find((p) => p.from === from && p.of > 0);
  if (stage === "attirer") { const p = find("leads"); return p ? { big: `${p.n} sur ${p.of}`, small: p.n === 1 ? "a pris rendez-vous" : "ont pris rendez-vous" } : null; }
  if (stage === "vendre") { const p = find("ventes"); return p ? { big: `${p.n} ${p.n > 1 ? "ventes" : "vente"} sur ${p.of}`, small: p.n > 1 ? "ont déjà payé" : "a déjà payé" } : null; }
  if (stage === "encaisser") { const { encaisse, verse } = view.metrics; return encaisse.value && verse.value !== null ? { big: valueText(verse.value, "eur"), small: `versés sur ${valueText(encaisse.value, "eur")}` } : null; }
  return null;
}

/** Choix de la période, dans l'adresse. Seule la chaîne en dépend ; la santé reste sur 7 jours. */
function Windows({ value }: { value: WindowKey }) {
  return (
    <nav aria-label="Période" className="grid w-full grid-cols-3 gap-1 rounded-[12px] bg-mk-chip p-1 sm:w-auto">
      {(Object.keys(WINDOWS) as WindowKey[]).map((k) => <Link key={k} href={`/cockpit?p=${k}`} replace scroll={false} aria-current={k === value ? "true" : undefined} className={cn("inline-flex h-10 items-center justify-center whitespace-nowrap rounded-[9px] px-4 text-[14px] font-semibold transition", k === value ? "bg-surface text-mk-strong shadow-[var(--shadow-soft)]" : "text-mk-sub hover:text-mk-strong")}>{WINDOWS[k]}</Link>)}
    </nav>
  );
}

/**
 * De la pub à ta poche : quatre étapes sur un même fil, et entre elles ce qui passe. Téléphone : le fil descend le long de la page ;
 * ordinateur : il court en tête de quatre colonnes.
 */
export function Chain({ view }: { view: CockpitView }) {
  return (
    <section id="chaine" aria-labelledby="ck-chain" className="scroll-mt-20">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-w-[62ch]">
          <h2 id="ck-chain" className="text-[24px] font-semibold leading-8 tracking-[-0.02em] text-mk-strong">De la pub à ta poche</h2>
          <p className="mt-1.5 text-pretty text-[16px] leading-relaxed text-mk-text">{tidy(view.chain ?? "Dès 10 leads, je te dirai ici ce qu'ils deviennent, jusqu'à l'argent.")}{view.speed.says ? ` ${tidy(view.speed.says)}` : ""}</p>
        </div>
        <Windows value={view.window} />
      </div>
      <div className={cn("lg:overflow-hidden", CARD, "max-lg:border-0 max-lg:bg-transparent max-lg:shadow-none")}>
        <ol className="lg:grid lg:grid-cols-4">
          {KEYS.map((stage, i) => {
            const all = METRIC_KEYS.map((k) => view.metrics[k]).filter((m) => m.stage === stage), have = all.filter((m) => m.value !== null), miss = all.filter((m) => m.value === null);
            const pass = between(view, stage), last = i === KEYS.length - 1, { icon: Icon, ask } = STAGE[stage];
            // Whop et le compte relié se lisent juste sous « Encaissé » : ce qui est arrivé sans facture n'y est pas compté.
            const cash = stage === "encaisser", bank = cash ? bankInChain(view) : null, whop = cash ? view.whop : null, under = have.some((m) => m.key === "encaisse"), row = (lit: boolean) => cn("py-2.5 lg:px-3", lit ? "px-3 max-lg:-ml-3 max-lg:w-[calc(100%+12px)]" : "max-lg:px-0");
            const linked = [
              ...(whop ? [<li key="whop" className="py-1.5"><WhopRow whop={whop} className={row(whopHand(whop))} /></li>] : []),
              ...(bank ? [<li key="banque" className="py-1.5"><BankRow bank={bank} className={row(bank.taken + bank.waiting.count > 0)} /></li>] : []),
            ];
            return (
              <li key={stage} id={`etape-${stage}`} className={cn("relative scroll-mt-20 min-w-0 pl-[52px] lg:flex lg:flex-col lg:pl-0", !last && "lg:border-r lg:border-mk-line")}>
                {/* Téléphone : le fil, d'une étape à la suivante. */}
                {last ? null : <span aria-hidden className="absolute bottom-0 left-[18px] top-9 w-[3px] bg-(--ck-thread) lg:hidden" />}
                <div className="lg:px-5 lg:pt-5">
                  <div className="lg:flex lg:h-14 lg:items-center">
                    <span aria-hidden className="absolute left-0 top-0 flex size-[39px] items-center justify-center rounded-full bg-[linear-gradient(160deg,#111411,#39443b)] text-brand lg:static lg:size-11 lg:shrink-0"><Icon className="size-[19px] lg:size-[21px]" strokeWidth={2} /></span>
                    {/* Ordinateur : le fil part du rond et traverse jusqu'à l'étape suivante, avec ce qui passe. */}
                    {last ? null : <span className="relative -mr-5 hidden h-full flex-1 items-center lg:flex"><span aria-hidden className="absolute inset-x-0 h-[3px] bg-(--ck-thread)" />{pass ? <Pass {...pass} className="relative mx-auto bg-surface px-2 text-center" /> : null}</span>}
                  </div>
                  <div className="flex min-h-[39px] flex-col justify-center lg:mt-2.5 lg:min-h-0">
                    <h3 className="text-[19px] font-semibold leading-6 tracking-[-0.01em] text-mk-strong">{STAGES[stage]}</h3>
                    <p className="text-[14px] leading-5 text-mk-sub">{ask}</p>
                  </div>
                </div>
                <ul className="mt-2 divide-y divide-mk-line lg:mt-3 lg:flex-1 lg:px-2 lg:pb-3">
                  {under ? null : linked}
                  {have.flatMap((m) => [<li key={m.key} data-zone={m.zone ?? undefined} className="py-1.5"><MetricRow m={m} focus={view.weak?.key === m.key} className={cn("py-2.5 lg:px-3", view.weak?.key === m.key ? "px-3 max-lg:-ml-3 max-lg:w-[calc(100%+12px)]" : "max-lg:px-0")} /></li>, ...(m.key === "encaisse" ? linked : [])])}
                  {miss.length ? <li className="space-y-2 py-3 lg:px-3"><MissingRows metrics={miss} /></li> : null}
                </ul>
                {last ? null : (
                  <div className="relative py-4 lg:hidden">
                    {pass ? <><span aria-hidden className="absolute -left-[33px] top-1/2 h-[3px] w-[25px] -translate-y-1/2 bg-(--ck-thread)" /><Pass {...pass} className="inline-block rounded-full bg-mk-chip px-4 py-2" inline /></> : null}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
function Pass({ big, small, inline, className }: { big: string; small: string; inline?: boolean; className?: string }) {
  return <span className={cn("text-[13px] leading-[17px] text-mk-text", className)}><span className={cn("font-semibold text-mk-strong tabular-nums", !inline && "block whitespace-nowrap")}>{big}</span>{inline ? " " : ""}<span className={inline ? "" : "block"}>{small}</span></span>;
}
