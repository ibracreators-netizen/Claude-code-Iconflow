"use client";
import * as React from "react";
import { Check, Minus, Plus, Sunrise } from "lucide-react";
import { FormSheet } from "@/app/(finance)/finance/_components/sheet";
import { useFinanceAction } from "@/app/(finance)/finance/_components/use-action";
import { saveCheckin } from "@/lib/actions/cockpit";
import type { CockpitView } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { NumField } from "./fields";
import { useMorning } from "./morning-link";
import { fieldText, hours, longDay, readNumber } from "./format";

type Checkin = CockpitView["day"]["checkin"];
const MIN = 3, MAX = 11;
const FEEL = ["À plat", "Fatigué", "Correct", "Bien", "En forme"];
const SPORT = [0, 20, 30, 45, 60, 90];

/** « Mon point du matin » : le bouton du panneau. Déjà fait, il montre ce qui est noté et se rouvre pour compléter. */
export function MorningButton({ day, checkin, usualSleep }: { day: string; checkin: Checkin; usualSleep: number | null }) {
  const [open, setOpen] = React.useState(false), a = useFinanceAction();
  useMorning(() => setOpen(true), true);
  const noted = [checkin.sommeil !== null ? `${hours(checkin.sommeil)} de sommeil` : null, checkin.energie !== null ? `énergie ${checkin.energie}/5` : null, checkin.activite !== null ? `${checkin.activite} min d'activité` : null].filter(Boolean);
  return (
    <>
      {noted.length ? (
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-[52px] w-full items-center gap-3 rounded-[14px] bg-white/[0.08] px-4 py-2 text-left ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.12] lg:w-fit lg:pr-6">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-black">{checkin.energie === null ? <Sunrise className="size-4" strokeWidth={2.4} aria-hidden /> : <Check className="size-4" strokeWidth={2.8} aria-hidden />}</span>
          <span className="min-w-0"><span className="block text-[14px] font-semibold text-white">{checkin.energie === null ? "Et ton énergie, ce matin ?" : "Point du matin noté"}</span><span className="block text-[13px] text-white/70">{checkin.energie === null ? `Déjà là : ${noted.join(", ")}` : `${noted.join(", ")}${noted.length < 3 ? ". Compléter" : ""}`}</span></span>
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="flex h-[52px] w-full items-center justify-center gap-2.5 rounded-[14px] bg-brand text-[16px] font-semibold text-[#07120a] transition hover:brightness-105 active:scale-[0.99] lg:w-fit lg:px-7">
          <Sunrise className="size-5" strokeWidth={2.1} aria-hidden />Mon point du matin
        </button>
      )}
      <Morning open={open} setOpen={setOpen} a={a} day={day} checkin={checkin} start={usualSleep} />
    </>
  );
}

function Morning({ open, setOpen, a, day, checkin, start }: { open: boolean; setOpen: (o: boolean) => void; a: ReturnType<typeof useFinanceAction>; day: string; checkin: Checkin; start: number | null }) {
  // Seul ce qui a été touché part au serveur : rien n'est noté à la place d'Ibra.
  const [v, setV] = React.useState<Partial<Checkin>>({}), sent = Object.keys(v).length > 0;
  const change = (o: boolean) => { if (o || !a.pending) setV({}); setOpen(o); };
  return (
    <FormSheet open={open} onOpenChange={change} title="Mon point du matin" description={longDay(day)} action={a} submitLabel="Enregistrer" disabled={!sent}
      onSubmit={() => a.run(() => saveCheckin({ day, ...v }), { success: "C'est noté", refresh: true, onDone: () => { setV({}); setOpen(false); } })}>
      <Sleep value={v.sommeil !== undefined ? v.sommeil : checkin.sommeil} start={start} onChange={(sommeil) => setV((x) => ({ ...x, sommeil }))} />
      <Choice legend="Ton énergie, là, maintenant" value={v.energie !== undefined ? v.energie : checkin.energie} onChange={(energie) => setV((x) => ({ ...x, energie }))} />
      <Sport value={v.activite !== undefined ? v.activite : checkin.activite} onChange={(activite) => setV((x) => ({ ...x, activite }))} />
    </FormSheet>
  );
}

function Sleep({ value, start, onChange }: { value: number | null; start: number | null; onChange: (v: number) => void }) {
  const clamp = (n: number) => Math.max(MIN, Math.min(MAX, Math.round(n * 4) / 4)), at = clamp(value ?? start ?? 7);
  const step = "inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-mk-chip text-mk-strong transition hover:bg-mk-strip active:scale-95";
  return (
    <fieldset>
      <legend className="text-[15px] font-medium text-mk-text">Cette nuit, tu as dormi</legend>
      <p className={cn("mt-1 text-center text-[40px] font-semibold leading-[48px] tracking-[-0.03em] tabular-nums", value === null ? "text-mk-sub" : "text-mk-strong")} aria-live="polite">{value === null ? "—" : hours(value)}</p>
      <div className="flex items-center gap-3">
        <button type="button" className={step} aria-label="Un quart d'heure de moins" onClick={() => onChange(clamp(at - 0.25))}><Minus className="size-5" /></button>
        <input type="range" className="ck-range" min={MIN} max={MAX} step={0.25} value={at} data-empty={value === null ? "" : undefined} aria-label="Durée de la nuit" aria-valuetext={value === null ? "pas encore noté" : hours(at)}
          style={{ "--fill": value === null ? "0%" : `${((at - MIN) / (MAX - MIN)) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(clamp(Number(e.target.value)))} onClick={() => { if (value === null) onChange(at); }} />
        <button type="button" className={step} aria-label="Un quart d'heure de plus" onClick={() => onChange(clamp(at + 0.25))}><Plus className="size-5" /></button>
      </div>
    </fieldset>
  );
}
const TILE = "flex min-w-0 flex-col items-center justify-center rounded-xl border text-center transition active:scale-[0.97]";
const on = (active: boolean) => (active ? "border-accent bg-accent text-accent-fg" : "border-mk-input bg-surface text-mk-strong hover:bg-mk-chip");
function Choice({ legend, value, onChange }: { legend: string; value: number | null; onChange: (v: number) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[15px] font-medium text-mk-text">{legend}</legend>
      <div className="grid grid-cols-5 gap-1.5">
        {FEEL.map((word, i) => <button key={word} type="button" aria-pressed={value === i + 1} aria-label={`${i + 1} sur 5, ${word.toLowerCase()}`} onClick={() => onChange(i + 1)} className={cn(TILE, "h-16 gap-0.5 px-0.5", on(value === i + 1))}><span className="text-[19px] font-semibold leading-6 tabular-nums">{i + 1}</span><span className="text-[11.5px] font-medium leading-4 opacity-80">{word}</span></button>)}
      </div>
    </fieldset>
  );
}
function Sport({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const [other, setOther] = React.useState<string | null>(value !== null && !SPORT.includes(value) ? fieldText(value) : null);
  return (
    <fieldset>
      <legend className="mb-2 text-[15px] font-medium text-mk-text">Sport ou marche aujourd&apos;hui, en minutes</legend>
      <div className="grid grid-cols-7 gap-1.5">
        {SPORT.map((n) => <button key={n} type="button" aria-pressed={other === null && value === n} aria-label={n ? `${n} minutes` : "Rien"} onClick={() => { setOther(null); onChange(n); }} className={cn(TILE, "h-12 text-[15px] font-semibold tabular-nums", on(other === null && value === n))}>{n || "Rien"}</button>)}
        <button type="button" aria-pressed={other !== null} onClick={() => setOther(other ?? "")} className={cn(TILE, "h-12 text-[14px] font-semibold", on(other !== null))}>Autre</button>
      </div>
      {other !== null ? <NumField className="mt-2.5" label="Minutes d'activité" suffix="min" value={other} onChange={(t) => { setOther(t); onChange(readNumber(t)); }} /> : <p className="mt-1.5 text-[13px] text-mk-sub">Pas encore bougé ? Reviens le noter ce soir.</p>}
    </fieldset>
  );
}
