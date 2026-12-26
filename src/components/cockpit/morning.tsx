"use client";
import * as React from "react";
import { Check, Sunrise } from "lucide-react";
import { FormSheet } from "@/app/(finance)/finance/_components/sheet";
import { useFinanceAction } from "@/app/(finance)/finance/_components/use-action";
import { saveCheckin } from "@/lib/actions/cockpit";
import type { Checkin, CockpitView } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { NumField } from "./fields";
import { useMorning } from "./morning-link";
import { fieldText, hours, longDay, readNumber } from "./format";

type Day = CockpitView["day"];
const NIGHTS = [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9];
const WHEN = ["Ce matin", "Hier", "Avant-hier"];
const FEEL = ["À plat", "Fatigué", "Correct", "Bien", "En forme"];
const SPORT = [0, 20, 30, 45, 60, 90];

/** « Mon point du matin » : le bouton du panneau. Déjà fait, il montre ce qui est noté et se rouvre pour compléter. */
export function MorningButton({ today, day }: { today: string; day: Day }) {
  const [open, setOpen] = React.useState(false), a = useFinanceAction(), { checkin, steps = false } = day, ask = !steps || checkin.activite !== null;
  useMorning(() => setOpen(true), true);
  const noted = [checkin.sommeil !== null ? `${hours(checkin.sommeil)} de sommeil` : null, checkin.energie !== null ? `énergie ${checkin.energie}/5` : null, checkin.activite !== null ? `${checkin.activite} min d'activité` : null].filter(Boolean), next = checkin.energie === null ? "Et ton énergie, ce matin ?" : checkin.sommeil === null ? "Et ta nuit ?" : null;
  return (
    <>
      {noted.length ? (
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-[52px] w-full items-center gap-3 rounded-[14px] bg-white/[0.08] px-4 py-2 text-left ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.12] lg:w-fit lg:pr-6">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-black">{next ? <Sunrise className="size-4" strokeWidth={2.4} aria-hidden /> : <Check className="size-4" strokeWidth={2.8} aria-hidden />}</span>
          <span className="min-w-0"><span className="block text-[14px] font-semibold text-white">{next ?? "Point du matin noté"}</span><span className="block text-[13px] text-white/70">{next ? `Déjà là : ${noted.join(", ")}` : `${noted.join(", ")}${noted.length < (ask ? 3 : 2) ? ". Compléter" : ""}`}</span></span>
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="flex h-[52px] w-full items-center justify-center gap-2.5 rounded-[14px] bg-brand text-[16px] font-semibold text-[#07120a] transition hover:brightness-105 active:scale-[0.99] lg:w-fit lg:px-7">
          <Sunrise className="size-5" strokeWidth={2.1} aria-hidden />Mon point du matin
        </button>
      )}
      <Morning open={open} setOpen={setOpen} a={a} mornings={day.mornings ?? [{ day: today, ...checkin }]} steps={steps} />
    </>
  );
}

/** La nuit et l'énergie, en deux touchers. Une matinée oubliée se rattrape : hier et avant-hier, avec un point quand il n'y a rien. */
function Morning({ open, setOpen, a, mornings, steps }: { open: boolean; setOpen: (o: boolean) => void; a: ReturnType<typeof useFinanceAction>; mornings: (Checkin & { day: string })[]; steps: boolean }) {
  // Seul ce qui a été touché part au serveur : rien n'est noté à la place d'Ibra.
  const [v, setV] = React.useState<Partial<Checkin>>({}), [at, setAt] = React.useState(0), sent = Object.values(v).some((x) => x !== null && x !== undefined), now = mornings[at] ?? mornings[0];
  const change = (o: boolean) => { if (o || !a.pending) { setV({}); setAt(0); } setOpen(o); };
  const get = (k: keyof Checkin) => (v[k] !== undefined ? v[k]! : now[k]);
  return (
    <FormSheet open={open} onOpenChange={change} title="Mon point du matin" description={longDay(now.day)} action={a} submitLabel="Enregistrer" disabled={!sent}
      onSubmit={() => a.run(() => saveCheckin({ day: now.day, ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null)) }), { success: "C'est noté", refresh: true, onDone: () => { setV({}); setOpen(false); } })}>
      {mornings.length > 1 ? (
        <div role="group" aria-label="Quel matin" className="grid grid-cols-3 gap-1 rounded-[12px] bg-mk-chip p-1">
          {mornings.map((m, i) => { const empty = m.sommeil === null && m.energie === null; return <button key={m.day} type="button" aria-pressed={i === at} onClick={() => { setAt(i); setV({}); }} className={cn("inline-flex h-10 items-center justify-center gap-1.5 rounded-[9px] text-[14px] font-semibold transition", i === at ? "bg-surface text-mk-strong shadow-[var(--shadow-soft)]" : "text-mk-sub hover:text-mk-strong")}>{empty ? null : <Check className="size-3.5 text-accent" strokeWidth={3} aria-hidden />}{WHEN[i]}<span className="sr-only">{empty ? ", rien de noté" : ", déjà noté"}</span></button>; })}
        </div>
      ) : null}
      <Sleep key={`nuit-${at}`} past={at > 0} value={get("sommeil")} onChange={(sommeil) => setV((x) => ({ ...x, sommeil }))} />
      <Choice legend={at ? "Ton énergie ce matin-là" : "Ton énergie, là, maintenant"} value={get("energie")} onChange={(energie) => setV((x) => ({ ...x, energie }))} />
      {steps && now.activite === null ? null : <Sport key={`sport-${at}`} past={at > 0} value={get("activite")} onChange={(activite) => setV((x) => ({ ...x, activite }))} />}
    </FormSheet>
  );
}

/** Une nuit en un toucher, de 5 h à 9 h ; « Autre » pour l'écrire à la minute. */
function Sleep({ value, past, onChange }: { value: number | null; past: boolean; onChange: (v: number | null) => void }) {
  const minutes = value === null ? null : Math.round(value * 60), listed = minutes !== null && NIGHTS.some((n) => n * 60 === minutes);
  const [free, setFree] = React.useState<{ h: string; m: string } | null>(minutes !== null && !listed ? { h: String(Math.floor(minutes / 60)), m: String(minutes % 60) } : null);
  const write = (next: { h: string; m: string }) => { setFree(next); const h = readNumber(next.h || "0"), m = readNumber(next.m || "0"), all = h === null || m === null || !next.h.trim() ? null : h + m / 60; onChange(all !== null && all > 0 && all <= 24 && m! < 60 ? Math.round(all * 100) / 100 : null); };
  return (
    <fieldset>
      <legend className="mb-2 text-[15px] font-medium text-mk-text">{past ? "Cette nuit-là, tu as dormi" : "Cette nuit, tu as dormi"}</legend>
      <div className="grid grid-cols-5 gap-1.5">
        {NIGHTS.map((n) => <button key={n} type="button" aria-pressed={!free && minutes === n * 60} onClick={() => { setFree(null); onChange(n); }} className={cn(TILE, "h-12 whitespace-nowrap text-[15px] font-semibold tabular-nums", on(!free && minutes === n * 60))}>{hours(n)}</button>)}
        <button type="button" aria-pressed={!!free} onClick={() => { if (!free) setFree(minutes === null ? { h: "", m: "" } : { h: String(Math.floor(minutes / 60)), m: String(minutes % 60) }); }} className={cn(TILE, "h-12 text-[14px] font-semibold", on(!!free))}>Autre</button>
      </div>
      {free ? <div className="mt-2.5 grid grid-cols-2 gap-3"><NumField label="Heures" suffix="h" value={free.h} onChange={(h) => write({ ...free, h })} enterKeyHint="next" /><NumField label="Minutes" suffix="min" value={free.m} onChange={(m) => write({ ...free, m })} enterKeyHint="done" /></div> : null}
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
function Sport({ value, past, onChange }: { value: number | null; past: boolean; onChange: (v: number | null) => void }) {
  const [other, setOther] = React.useState<string | null>(value !== null && !SPORT.includes(value) ? fieldText(value) : null);
  return (
    <fieldset>
      <legend className="mb-2 text-[15px] font-medium text-mk-text">{past ? "Sport ou marche ce jour-là, en minutes" : "Sport ou marche aujourd'hui, en minutes"}</legend>
      <div className="grid grid-cols-7 gap-1.5">
        {SPORT.map((n) => <button key={n} type="button" aria-pressed={other === null && value === n} aria-label={n ? `${n} minutes` : "Rien"} onClick={() => { setOther(null); onChange(n); }} className={cn(TILE, "h-12 text-[15px] font-semibold tabular-nums", on(other === null && value === n))}>{n || "Rien"}</button>)}
        <button type="button" aria-pressed={other !== null} onClick={() => setOther(other ?? "")} className={cn(TILE, "h-12 text-[14px] font-semibold", on(other !== null))}>Autre</button>
      </div>
      {other !== null ? <NumField className="mt-2.5" label="Minutes d'activité" suffix="min" value={other} onChange={(t) => { setOther(t); onChange(readNumber(t)); }} /> : past ? null : <p className="mt-1.5 text-[13px] text-mk-sub">Pas encore bougé ? Reviens le noter ce soir.</p>}
    </fieldset>
  );
}
