"use client";
import * as React from "react";
import * as TP from "@radix-ui/react-tooltip";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

/** La règle d'un chiffre, dans une info-bulle : au survol, au clavier, et d'un appui sur téléphone (où le survol n'existe pas). */
export function InfoTip({ label, className }: { label: string; className?: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <TP.Root delayDuration={150} open={open} onOpenChange={setOpen}>
      <TP.Trigger asChild>
        {/* Zone d'appui de 40 px autour d'une petite icône. */}
        <button type="button" aria-label={label} onClick={(e) => { e.preventDefault(); setOpen(true); }} className={cn("relative inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-2 transition before:absolute before:-inset-3 hover:text-fg", className)}><Info className="size-3.5" /></button>
      </TP.Trigger>
      <TP.Portal>
        <TP.Content side="top" sideOffset={6} collisionPadding={12} className="z-50 max-w-[270px] rounded-md bg-fg px-3 py-2 text-xs font-medium leading-relaxed text-bg shadow-pop animate-fade-in">{label}</TP.Content>
      </TP.Portal>
    </TP.Root>
  );
}
