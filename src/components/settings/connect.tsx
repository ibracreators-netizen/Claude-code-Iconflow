"use client";
import * as React from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { SETTINGS_BUTTON } from "./kit";

/** Bouton d'une connexion (« Relier », « Changer la clé ») : la marche à suivre s'ouvre dans une fenêtre, elle n'encombre pas la page. */
export function ConnectButton({ label = "Relier", title, primary, note, children }: { label?: string; title: string; primary?: boolean; note?: React.ReactNode; /** Les étapes, dans l'ordre. */ children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button type="button" variant={primary ? "primary" : "outline"} className={SETTINGS_BUTTON} onClick={() => setOpen(true)}>{label}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={title}>
          <ol className="space-y-5 pt-1 text-[15px] leading-relaxed text-fg-2 lg:text-[14px]">
            {React.Children.toArray(children).map((s, n) => <li key={n} className="flex gap-3"><span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold tabular-nums text-accent-2">{n + 1}</span><div className="min-w-0 flex-1 space-y-2.5">{s}</div></li>)}
          </ol>
          {note ? <p className="mt-6 border-t border-border pt-4 text-[14px] leading-relaxed text-muted">{note}</p> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Une commande à coller telle quelle dans le terminal. */
export function CopyCommand({ text }: { text: string }) {
  const [done, setDone] = React.useState(false), ref = React.useRef<HTMLElement>(null);
  React.useEffect(() => { if (!done) return; const t = window.setTimeout(() => setDone(false), 1800); return () => window.clearTimeout(t); }, [done]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); }
    catch { const r = document.createRange(), s = window.getSelection(); if (ref.current && s) { r.selectNodeContents(ref.current); s.removeAllRanges(); s.addRange(r); document.execCommand("copy"); } }
    setDone(true);
  };
  return (
    <div className="rounded-[10px] bg-surface-2 p-3">
      <code ref={ref} translate="no" className="block max-h-24 select-all overflow-y-auto font-mono text-[12.5px] leading-relaxed text-fg [overflow-wrap:anywhere]">{text}</code>
      <Button type="button" variant={done ? "outline" : "primary"} className={cn(SETTINGS_BUTTON, "mt-3 w-full")} onClick={() => void copy()}>{done ? <Check aria-hidden /> : <Copy aria-hidden />}<span aria-live="polite">{done ? "Copiée" : "Copier la commande"}</span></Button>
    </div>
  );
}
