import * as React from "react";
import { Check, Loader2, RotateCcw, X } from "lucide-react";
import { CALL_NOTES, CALL_RESULT, isNoted, type CallNote } from "@/lib/marketing/types";
import { cn } from "@/lib/utils";

/**
 * Case ronde d'une tâche. Le rond se voit de loin ; toute la zone autour, sur la hauteur de la ligne, se clique aussi.
 * Une tâche terminée se rouvre en cliquant de nouveau.
 */
export function MkCheck({ checked, cancelled, busy, disabled, label, title, onClick, className }: { checked: boolean; cancelled?: boolean; busy?: boolean; disabled?: boolean; label: string; title: string; onClick: () => void; className?: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} title={title} disabled={disabled || busy} onClick={onClick}
      className={cn("group/check flex min-h-12 w-12 shrink-0 items-center justify-center self-stretch rounded-lg outline-offset-[-2px] disabled:cursor-default", className)}>
      <span className={cn("flex size-7 items-center justify-center rounded-full border-2 transition [&_svg]:size-4",
        checked && cancelled ? "border-mk-strip bg-mk-strip text-mk-sub" : checked ? "border-accent bg-accent text-accent-fg"
          : "border-mk-icon/45 bg-surface text-transparent group-hover/check:border-accent group-hover/check:bg-accent-soft group-hover/check:text-accent-2 group-active/check:scale-95")}>
        {busy ? <Loader2 className="animate-spin text-mk-sub" /> : checked && cancelled ? <X strokeWidth={3} /> : checked && !disabled ? <><Check className="group-hover/check:hidden" strokeWidth={3} /><RotateCcw className="hidden group-hover/check:block" strokeWidth={2.4} /></> : <Check strokeWidth={3} />}
      </span>
    </button>
  );
}

/** Le résultat d'un appel, en un geste. `value` : celui déjà noté. */
export function CallNotes({ value, disabled, onPick, className }: { value?: string | null; disabled?: boolean; onPick: (result: CallNote) => void; className?: string }) {
  return (
    <div role="group" aria-label="Résultat de l'appel" className={cn("grid grid-cols-4 gap-1.5 sm:flex", className)}>
      {CALL_NOTES.map((r) => {
        const on = isNoted(value) && value === r;
        return (
          <button key={r} type="button" aria-pressed={on} disabled={disabled} onClick={() => { if (!on) onPick(r); }}
            className={cn("inline-flex h-10 min-w-0 items-center justify-center rounded-full border text-[13px] font-medium transition disabled:cursor-default sm:px-3.5 lg:h-8",
              on ? "border-accent bg-accent text-accent-fg" : "border-mk-input bg-surface text-mk-text hover:border-accent hover:text-accent-2 active:bg-mk-chip disabled:opacity-60")}>{CALL_RESULT[r]}</button>
        );
      })}
    </div>
  );
}
