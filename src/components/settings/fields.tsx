"use client";
import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { SETTINGS_BUTTON, SETTINGS_FIELD, SettingsRow } from "./kit";

interface Base { label: React.ReactNode; tip?: string; missing?: boolean; error?: string | null; disabled?: boolean }
const wrong = (error?: string | null, missing?: boolean) => (error ? "border-danger focus:border-danger focus:ring-danger/20" : missing ? "border-warning/70" : null);
const Problem = ({ children }: { children?: string | null }) => (children ? <p role="alert" className="mt-1.5 text-[13px] leading-snug text-danger">{children}</p> : null);

/** Champ de texte. `rows` : plusieurs lignes ; `suffix` : unité affichée dans le champ ; `after` : ce qui se propose sous le champ. */
export function TextRow({ label, tip, missing, error, value, onChange, rows, suffix, after, className, ...native }: Base & {
  value: string; onChange: (value: string) => void; rows?: number; suffix?: string; after?: React.ReactNode; className?: string;
} & Pick<React.InputHTMLAttributes<HTMLInputElement>, "type" | "inputMode" | "placeholder" | "maxLength" | "autoComplete" | "autoCapitalize" | "onBlur" | "min" | "max" | "step">) {
  const id = React.useId(), common = { id, value, disabled: native.disabled, placeholder: missing && !native.placeholder ? "À compléter" : native.placeholder, maxLength: native.maxLength, "aria-invalid": !!error || undefined };
  return (
    <SettingsRow field label={label} tip={tip} htmlFor={id} missing={missing}>
      {rows ? <textarea {...common} rows={rows} onChange={(e) => onChange(e.target.value)} onBlur={native.onBlur as never} className={cn(SETTINGS_FIELD, "block min-h-24 py-3 leading-relaxed lg:py-2.5", wrong(error, missing), className)} />
        : <span className="relative block"><input {...native} {...common} onChange={(e) => onChange(e.target.value)} className={cn(SETTINGS_FIELD, "h-12 lg:h-10", suffix && "pr-16", wrong(error, missing), className)} />{suffix ? <span aria-hidden className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[14px] text-muted">{suffix}</span> : null}</span>}
      <Problem>{error}</Problem>{after}
    </SettingsRow>
  );
}

export function SelectRow({ label, tip, missing, error, disabled, value, onChange, options }: Base & { value: string; onChange: (value: string) => void; options: readonly { value: string; label: string }[] }) {
  const id = React.useId();
  return (
    <SettingsRow field label={label} tip={tip} htmlFor={id} missing={missing}>
      <span className="relative block"><select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={cn(SETTINGS_FIELD, "h-12 appearance-none truncate pr-10 lg:h-10", wrong(error, missing))}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden /></span>
      <Problem>{error}</Problem>
    </SettingsRow>
  );
}

/** Deux ou trois choix côte à côte. */
export function SegmentRow<K extends string>({ label, tip, disabled, value, onChange, options }: Base & { value: K; onChange: (value: K) => void; options: readonly { value: K; label: string }[] }) {
  return (
    <SettingsRow field label={label} tip={tip}>
      <div role="group" aria-label={typeof label === "string" ? label : undefined} className="grid auto-cols-fr grid-flow-col gap-1 rounded-[10px] bg-surface-2 p-1">
        {options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} disabled={disabled} onClick={() => onChange(o.value)}
          className={cn("inline-flex min-h-10 min-w-0 items-center justify-center rounded-[8px] px-2 text-center text-[14px] font-medium leading-tight transition disabled:opacity-60 lg:min-h-8", value === o.value ? "bg-surface text-fg shadow-[0_1px_2px_rgb(16_24_40/0.12)]" : "text-muted hover:text-fg")}>{o.label}</button>)}
      </div>
    </SettingsRow>
  );
}

/** Oui ou non : toute la ligne se touche. */
export function SwitchRow({ label, tip, disabled, value, onChange }: Base & { value: boolean; onChange: (value: boolean) => void }) {
  const id = React.useId();
  return <SettingsRow label={label} tip={tip} htmlFor={id}><Switch id={id} checked={value} disabled={disabled} onCheckedChange={onChange} /></SettingsRow>;
}

/**
 * « Enregistrer » : apparaît dès qu'un réglage change, reste sous les yeux, et disparaît une fois fait. Quitter la page avec une saisie en cours
 * demande confirmation. `error` : ce qui empêche d'enregistrer.
 */
export function SaveBar({ show, pending, error, onSave, onReset }: { show: boolean; pending?: boolean; error?: string | null; onSave: () => void; onReset: () => void }) {
  React.useEffect(() => {
    if (!show) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [show]);
  if (!show && !pending) return null;
  return (
    <div className="sticky bottom-[calc(max(env(safe-area-inset-bottom),8px)+84px)] z-20 mt-4 rounded-xl border border-border bg-surface p-3 shadow-pop animate-fade-in lg:bottom-5 lg:mt-5 lg:pl-5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p role={error ? "alert" : "status"} className={cn("min-w-0 flex-1 basis-full text-[14px] sm:basis-0", error ? "text-danger" : "text-muted max-sm:sr-only")}>{error ?? "Modifications non enregistrées"}</p>
        <Button type="button" variant="outline" className={cn(SETTINGS_BUTTON, "max-sm:h-12 max-sm:flex-1")} disabled={pending} onClick={onReset}>Annuler</Button>
        <Button type="button" className={cn(SETTINGS_BUTTON, "max-sm:h-12 max-sm:flex-1")} loading={pending} onClick={onSave}>Enregistrer</Button>
      </div>
    </div>
  );
}
