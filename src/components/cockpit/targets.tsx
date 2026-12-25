"use client";
import * as React from "react";
import { ChevronDown } from "lucide-react";
import { ActionMessage } from "@/app/(finance)/finance/_components/action-form";
import { useFinanceAction } from "@/app/(finance)/finance/_components/use-action";
import { BTN, BTN_GHOST, CARD } from "@/components/marketing/kit";
import { InfoTip } from "@/components/shared/info-tip";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { saveCockpitPrefs, saveTargets } from "@/lib/actions/cockpit";
import { JUDGED, METRICS, TARGETABLE } from "@/lib/cockpit/catalogue";
import { PILLARS, STAGES, type Metric, type MetricKey, type Targets } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { ZonePill } from "./bits";
import { NumField } from "./fields";
import { fieldText, readNumber, UNIT_SUFFIX, valueText } from "./format";

const group = (k: MetricKey) => { const d = METRICS[k]; return d.stage ? STAGES[d.stage] : PILLARS[d.pillar]; };
const GROUPS = [...new Set([...TARGETABLE].map(group))];

/** Tous les objectifs d'un coup. Un champ vide revient au repère du catalogue, ou à ta normale. */
export function TargetsForm({ targets, metrics }: { targets: Targets; metrics: Record<MetricKey, Metric> }) {
  const start = React.useMemo(() => Object.fromEntries(TARGETABLE.map((k) => [k, fieldText(targets[k])])) as Record<MetricKey, string>, [targets]);
  const a = useFinanceAction(), [text, setText] = React.useState(start), changed = TARGETABLE.filter((k) => text[k].trim() !== start[k]), bad = changed.filter((k) => text[k].trim() && readNumber(text[k]) === null);
  const [from, setFrom] = React.useState(start);
  if (from !== start) { setFrom(start); setText(start); } // la page relue après l'enregistrement
  const save = () => {
    if (bad.length) { a.fail(`${METRICS[bad[0]].label} : écris un nombre, par exemple 7,5 ou 12 000.`); return; }
    a.run(() => saveTargets({ targets: Object.fromEntries(changed.map((k) => [k, text[k].trim() || null])) }), { success: changed.length > 1 ? "Objectifs enregistrés" : "Objectif enregistré", refresh: true });
  };
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (changed.length && !a.pending) save(); }} className="space-y-6">
      {GROUPS.map((g) => (
        <section key={g}>
          <h2 className="mb-2 text-[16px] font-semibold text-mk-strong">{g}</h2>
          <ul className={cn(CARD, "divide-y divide-mk-line")}>
            {TARGETABLE.filter((k) => group(k) === g && !metrics[k].hidden).map((k) => {
              const d = METRICS[k], m = metrics[k];
              return (
                <li key={k} className="grid grid-cols-[minmax(0,1fr)_132px] items-center gap-x-4 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto_160px] lg:px-5">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[15px] font-medium leading-5 text-mk-strong">{d.target}<InfoTip label={d.rule} /></p>
                    <p className="mt-0.5 text-[13.5px] leading-snug text-mk-sub">{m.value !== null ? `En ce moment : ${valueText(m.value, m.unit)}` : "Pas encore de chiffre"}{d.reference && !text[k].trim() ? <span className="block">Repère : {d.reference.why}</span> : null}</p>
                  </div>
                  <ZonePill pct={m.pct} zone={m.zone} counted={m.counted} className="hidden sm:inline-flex" />
                  <NumField label={d.target!} hideLabel value={text[k]} onChange={(v) => setText((t) => ({ ...t, [k]: v }))} suffix={UNIT_SUFFIX[d.unit]} placeholder={d.reference ? fieldText(d.reference.value) : "—"} enterKeyHint="done" />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {changed.length || a.error ? (
        <div className="sticky bottom-[calc(max(env(safe-area-inset-bottom),8px)+76px)] z-20 rounded-2xl border border-mk-line bg-surface p-3 shadow-[0_10px_30px_-10px_rgb(0_0_0/0.35)] lg:bottom-4">
          <ActionMessage action={a} className="mb-2.5 px-1" />
          <div className="flex items-center gap-2"><span className="flex-1 px-1 text-[14px] text-mk-text max-[380px]:sr-only">{changed.length > 1 ? `${changed.length} objectifs changés` : "1 objectif changé"}</span>
            <Button type="button" variant="ghost" className={BTN_GHOST} disabled={a.pending} onClick={() => { a.clear(); setText(start); }}>Annuler</Button><Button type="submit" className={cn(BTN, "h-11 max-[380px]:flex-1")} loading={a.pending}>Enregistrer</Button></div>
        </div>
      ) : null}
    </form>
  );
}

/** Ce qui compte dans les scores : un interrupteur par chiffre noté. Un chiffre éteint reste affiché. */
export function CountedList({ off, hidden }: { off: MetricKey[]; /** Mesuré par une montre, jamais reçu. */ hidden: MetricKey[] }) {
  const a = useFinanceAction(), [mine, setMine] = React.useState(off), [from, setFrom] = React.useState(off);
  if (from !== off) { setFrom(off); setMine(off); }
  const flip = (k: MetricKey, on: boolean) => { const was = mine, next = on ? mine.filter((x) => x !== k) : [...mine, k]; setMine(next); a.run(async () => { const r = await saveCockpitPrefs({ off: next }).catch((e: unknown) => { setMine(was); throw e; }); if (!r.ok) setMine(was); return r; }, { refresh: true }); };
  const list = JUDGED.filter((k) => !hidden.includes(k)), on = list.filter((k) => !mine.includes(k)).length;
  return (
    <div>
      <ActionMessage action={a} className="mb-3" />
      <details className="group">
      <summary className="inline-flex min-h-11 list-none items-center gap-1.5 text-[15px] font-semibold text-accent-2 [&::-webkit-details-marker]:hidden">{on < list.length ? `${on} chiffres sur ${list.length} comptent` : `Les ${list.length} chiffres comptent`}<ChevronDown className="size-4 transition group-open:rotate-180" aria-hidden /></summary>
      <ul className={cn(CARD, "mt-2 overflow-hidden sm:grid sm:grid-cols-2")}>
        {list.map((k) => <li key={k} className="border-b border-mk-line last:border-b-0"><label className="flex min-h-[52px] items-center justify-between gap-4 px-4 transition hover:bg-mk-chip/60 lg:px-5"><span className="min-w-0"><span className="block text-[15px] font-medium leading-5 text-mk-text">{METRICS[k].label}</span><span className="block text-[13px] leading-4 text-mk-sub">{PILLARS[METRICS[k].pillar]}</span></span><Switch checked={!mine.includes(k)} disabled={a.pending} onCheckedChange={(on) => flip(k, on)} /></label></li>)}
      </ul>
      </details>
    </div>
  );
}
