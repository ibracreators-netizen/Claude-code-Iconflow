"use client";
import * as React from "react";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { CHECKBOX } from "./kit";

/** Une page à cocher : sa clé de droit, son nom, une ligne d'explication. */
export interface PageChoice { key: string; label: string; hint?: string }
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((k) => b.includes(k));
/** Lien de 32 px de haut, avec une zone de toucher de 40 px. */
const LINK = "relative inline-flex h-8 items-center font-medium text-accent-2 before:absolute before:-inset-1 before:content-[''] hover:underline disabled:opacity-50";

/**
 * « Pages auxquelles il a accès » : une case par page que le compte peut recevoir, avec une ligne d'explication. La même à
 * l'invitation et dans la gestion des accès, pour Marketing (setter, closer, media buyer) et pour Finance (comptable).
 * `defaults` : les pages habituelles (lien `defaultsLabel`). Aucune case cochée : le message le dit, l'appelant bloque l'envoi.
 * Le serveur refiltre toujours la liste : une case ne donne jamais plus que ce que ce type de compte peut recevoir.
 */
export function PageChoices({ choices, value, onChange, defaults, defaultsLabel, empty, note, title = "Pages auxquelles il a accès", disabled }: {
  choices: PageChoice[]; value: string[]; onChange: (pages: string[]) => void; defaults?: string[]; defaultsLabel: string; empty: { title: string; help: string };
  note?: React.ReactNode; title?: string; disabled?: boolean;
}) {
  const id = React.useId();
  const ALL = choices.map((p) => p.key);
  const picked = ALL.filter((k) => value.includes(k));
  const allOn = picked.length === ALL.length;
  const roleValues = defaults ? ALL.filter((k) => defaults.includes(k)) : null;
  const offRole = !!roleValues && !sameSet(picked, roleValues);
  const toggle = (key: string, on: boolean) => onChange(ALL.filter((k) => (k === key ? on : picked.includes(k))));

  return (
    <div role="group" aria-labelledby={`${id}-t`} aria-describedby={note ? `${id}-n` : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p id={`${id}-t`} className="text-[14px] font-medium text-mk-text">{title}<span className="ml-0.5 text-mk-required" aria-hidden>*</span></p>
        <span className="flex items-center gap-2 text-[13px]">
          {!allOn ? <button type="button" className={LINK} disabled={disabled} onClick={() => onChange([...ALL])}>Tout cocher</button> : null}
          {!allOn && offRole ? <span className="text-mk-sub" aria-hidden>·</span> : null}
          {offRole && roleValues ? <button type="button" className={LINK} disabled={disabled} onClick={() => onChange([...roleValues])}>{defaultsLabel}</button> : null}
        </span>
      </div>
      {note ? <p id={`${id}-n`} className="text-[13px] leading-snug text-mk-sub">{note}</p> : null}
      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
        {choices.map((p) => {
          const on = picked.includes(p.key);
          return (
            <label key={p.key} className={cn("flex min-h-[52px] items-start gap-3 rounded-[10px] border px-3 py-2.5 transition-colors",
              disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
              on ? "border-accent/50 bg-accent-soft/40" : "border-mk-line hover:border-mk-input hover:bg-surface-2")}>
              <input type="checkbox" className={cn(CHECKBOX, "mt-px")} checked={on} disabled={disabled} onChange={(e) => toggle(p.key, e.target.checked)} />
              <span className="min-w-0">
                <span className="block text-[14px] font-medium leading-snug text-mk-strong">{p.label}</span>
                {p.hint ? <span className="mt-0.5 block text-[13px] leading-snug text-mk-sub">{p.hint}</span> : null}
              </span>
            </label>
          );
        })}
      </div>
      {picked.length === 0 ? (
        <p role="alert" className="mt-2.5 flex items-start gap-1.5 text-[13px] leading-snug text-mk-danger">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /><span><b className="font-semibold">{empty.title}</b> {empty.help}</span>
        </p>
      ) : null}
    </div>
  );
}
