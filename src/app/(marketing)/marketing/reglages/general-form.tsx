"use client";
import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { SaveBar, SelectRow, SwitchRow, TextRow } from "@/components/settings/fields";
import { SETTINGS_FIELD, SettingsCard, SettingsPage } from "@/components/settings/kit";
import { Button } from "@/components/ui/button";
import { saveMarketingSettings } from "@/lib/actions/marketing";
import { useAction } from "@/lib/hooks/use-action";
import type { AvailabilityWindow, MarketingSettings } from "@/lib/marketing/types";
import { cn } from "@/lib/utils";

const DAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
/** Fuseaux proposés (une liste courte, en clair). Un fuseau déjà enregistré hors de cette liste reste proposé. */
const ZONES: Array<[string, string]> = [
  ["Europe/Paris", "Paris (France)"], ["Europe/Brussels", "Bruxelles (Belgique)"], ["Europe/Luxembourg", "Luxembourg"], ["Europe/Zurich", "Genève, Zurich (Suisse)"], ["Europe/London", "Londres (Royaume-Uni)"], ["Europe/Lisbon", "Lisbonne (Portugal)"],
  ["Africa/Casablanca", "Casablanca (Maroc)"], ["Africa/Algiers", "Alger (Algérie)"], ["Africa/Tunis", "Tunis (Tunisie)"], ["Africa/Dakar", "Dakar (Sénégal)"], ["Africa/Abidjan", "Abidjan (Côte d'Ivoire)"],
  ["Asia/Dubai", "Dubaï (Émirats)"], ["Indian/Reunion", "La Réunion"], ["America/Guadeloupe", "Guadeloupe"], ["America/Martinique", "Martinique"], ["America/Cayenne", "Guyane"], ["America/Toronto", "Montréal, Toronto (Canada)"], ["Pacific/Tahiti", "Tahiti"],
];

/** Ce que la rubrique enregistre : le reste des réglages (anciennes relances, alertes) n'est jamais réécrit d'ici. */
type General = Pick<MarketingSettings, "timezone" | "booking_mode" | "booking_url" | "availability" | "slot_minutes" | "min_notice_hours" | "booking_public_enabled">;
const pick = (s: MarketingSettings): General => ({ timezone: s.timezone, booking_mode: s.booking_mode, booking_url: s.booking_url, availability: s.availability, slot_minutes: s.slot_minutes, min_notice_hours: s.min_notice_hours, booking_public_enabled: s.booking_public_enabled });
const whole = (v: string): number | null => (/^\d{1,4}$/.test(v.trim()) ? Number(v) : null);

export function GeneralForm({ saved }: { saved: MarketingSettings }) {
  const { exec, pending } = useAction(), first = React.useMemo(() => pick(saved), [saved]), [s, setS] = React.useState(first);
  const set = <K extends keyof General>(k: K, v: General[K]) => setS((c) => ({ ...c, [k]: v }));
  const win = (i: number, patch: Partial<AvailabilityWindow>) => set("availability", s.availability.map((w, j) => (j === i ? { ...w, ...patch } : w)));
  const zones = ZONES.some(([z]) => z === s.timezone) ? ZONES : [[s.timezone, s.timezone] as [string, string], ...ZONES], own = s.booking_mode === "interne";
  const cell = cn(SETTINGS_FIELD, "h-12 min-w-0 lg:h-10");
  return (
    <SettingsPage title="Général">
      <SettingsCard>
        <SelectRow label="Fuseau horaire" value={s.timezone} onChange={(v) => set("timezone", v)} options={zones.map(([value, label]) => ({ value, label }))} />
      </SettingsCard>
      <SettingsCard title="Rendez-vous">
        <SelectRow label="Pris dans" value={s.booking_mode} onChange={(v) => set("booking_mode", v === "interne" ? "interne" : "externe")} options={[{ value: "externe", label: "Un outil externe (GHL, iClosed…)" }, { value: "interne", label: "Cette application" }]} />
        {own ? (
          <>
            <TextRow label="Durée" value={s.slot_minutes === null ? "" : String(s.slot_minutes)} onChange={(v) => set("slot_minutes", whole(v))} inputMode="numeric" suffix="min" />
            <TextRow label="Délai minimum" value={String(s.min_notice_hours)} onChange={(v) => set("min_notice_hours", whole(v) ?? 0)} inputMode="numeric" suffix="h" />
            <SwitchRow label="Page publique" tip="Tes prospects réservent eux-mêmes sur /reserver." value={s.booking_public_enabled} onChange={(v) => set("booking_public_enabled", v)} />
          </>
        ) : <TextRow label="Lien de réservation" type="url" inputMode="url" autoCapitalize="none" value={s.booking_url ?? ""} onChange={(v) => set("booking_url", v || null)} placeholder="https://…" />}
      </SettingsCard>
      {own ? (
        <SettingsCard title="Disponibilités" action={<Button type="button" variant="outline" className="h-10 rounded-[8px] px-3.5 lg:h-9" onClick={() => set("availability", [...s.availability, { weekday: 1, start: "09:00", end: "12:00" }])}><Plus aria-hidden />Ajouter</Button>}>
          {s.availability.length ? s.availability.map((w, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_40px] items-center gap-2 border-t border-border px-4 py-3 first:border-t-0 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_40px] sm:px-5 lg:py-2.5">
              <select aria-label="Jour" value={w.weekday} onChange={(e) => win(i, { weekday: Number(e.target.value) })} className={cn(cell, "max-sm:col-span-3")}>{DAYS.map((d, n) => <option key={n} value={n}>{d}</option>)}</select>
              <input type="time" aria-label="Début" value={w.start} onChange={(e) => win(i, { start: e.target.value })} className={cell} />
              <input type="time" aria-label="Fin" value={w.end} onChange={(e) => win(i, { end: e.target.value })} className={cell} />
              <Button type="button" variant="ghost" size="icon-sm" className="size-10 text-muted hover:text-danger" aria-label={`Retirer ${DAYS[w.weekday]}`} onClick={() => set("availability", s.availability.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          )) : <p className="px-4 py-4 text-[14px] text-muted sm:px-5">Aucune plage</p>}
        </SettingsCard>
      ) : null}
      <SaveBar show={JSON.stringify(s) !== JSON.stringify(first)} pending={pending} onSave={() => void exec(() => saveMarketingSettings(s), { success: "Enregistré." })} onReset={() => setS(first)} />
    </SettingsPage>
  );
}
