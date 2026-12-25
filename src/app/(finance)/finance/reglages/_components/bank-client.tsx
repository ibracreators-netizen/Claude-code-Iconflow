"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Copy } from "lucide-react";
import { BTN, BTN_GHOST } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Un nom à recopier tel quel : sélectionnable d'un appui, et son bouton. */
export function CopyName({ text }: { text: string }) {
  const [done, setDone] = React.useState(false);
  React.useEffect(() => { if (!done) return; const t = window.setTimeout(() => setDone(false), 1800); return () => window.clearTimeout(t); }, [done]);
  return (
    <div className="flex items-center gap-2 rounded-[10px] bg-mk-chip py-1 pl-3.5 pr-1">
      <span translate="no" className="min-w-0 flex-1 select-all py-1 text-[14.5px] font-semibold leading-snug text-mk-strong [overflow-wrap:anywhere]">{text}</span>
      <Button type="button" variant="ghost" aria-label={`Copier ${text}`} className={cn(BTN_GHOST, "shrink-0 bg-surface")} onClick={() => navigator.clipboard?.writeText(text).then(() => setDone(true), () => {})}>{done ? <Check /> : <Copy />}<span aria-live="polite">{done ? "Copié" : "Copier"}</span></Button>
    </div>
  );
}

/** Une partie repliée. `hash` : ouverte quand l'adresse y mène (« /finance/reglages#banque »). */
export function Fold({ title, note, hash, children }: { title: string; note?: string; hash?: string; children: React.ReactNode }) {
  const box = React.useRef<HTMLDetailsElement>(null);
  React.useEffect(() => { if (hash && window.location.hash === `#${hash}` && box.current) box.current.open = true; }, [hash]);
  return (
    <details ref={box} className="group border-t border-mk-line">
      <summary className="flex min-h-[60px] cursor-pointer list-none items-center gap-3 px-4 py-2.5 focus-visible:-outline-offset-2 sm:px-5 [&::-webkit-details-marker]:hidden"><span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold text-mk-strong">{title}</span>{note ? <span className="block text-[14px] leading-snug text-mk-sub">{note}</span> : null}</span><ChevronDown className="size-5 shrink-0 text-mk-icon transition-transform group-open:rotate-180" aria-hidden /></summary>
      <div className="px-4 pb-5 pt-1 text-[15px] leading-relaxed text-mk-text sm:px-5">{children}</div>
    </details>
  );
}

/** Dernière étape du guide : relit la page pour savoir si les clés sont arrivées. */
export function CheckButton() {
  const router = useRouter(), [pending, start] = React.useTransition();
  return <Button type="button" className={cn(BTN, "h-12 w-full text-[16px] sm:h-10 sm:w-auto sm:text-[14px]")} loading={pending} onClick={() => start(() => router.refresh())}>Vérifier</Button>;
}
