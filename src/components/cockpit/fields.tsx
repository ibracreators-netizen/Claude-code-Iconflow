"use client";
import * as React from "react";
import { INPUT } from "@/components/marketing/kit";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Champ de nombre, avec son unité à droite : clavier à chiffres du téléphone, texte de 16 px, virgule acceptée. */
export function NumField({ value, onChange, label, hideLabel, hint, suffix, placeholder, className, enterKeyHint, name }: { value: string; onChange: (v: string) => void; label: string; hideLabel?: boolean; hint?: React.ReactNode; suffix?: string; placeholder?: string; className?: string; enterKeyHint?: "next" | "done"; name?: string }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className={cn("text-[14px] font-medium text-mk-text", hideLabel && "sr-only")}>{label}</span>
      <span className="relative block">
        <Input name={name} inputMode="decimal" autoComplete="off" enterKeyHint={enterKeyHint} value={value} placeholder={placeholder} onFocus={(e) => e.target.select()} onChange={(e) => onChange(e.target.value)}
          className={cn(INPUT, "tabular-nums", suffix && (suffix.length > 2 ? "pr-14" : "pr-9"))} />
        {suffix ? <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[15px] text-mk-sub" aria-hidden>{suffix}</span> : null}
      </span>
      {hint ? <span className="text-[13px] leading-snug text-mk-sub">{hint}</span> : null}
    </label>
  );
}
