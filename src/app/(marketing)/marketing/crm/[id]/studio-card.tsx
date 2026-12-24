"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, CircleAlert, CircleCheck, Clock3, Loader2 } from "lucide-react";
import { toastStudio } from "@/components/marketing/studio-notice";
import { useAction } from "@/lib/hooks/use-action";
import { dismissStudioClientAction, sendToStudioAction } from "@/lib/actions/marketing-studio";
import type { StudioCard as Card, StudioCardAction } from "@/lib/marketing/studio-client";
import { cn } from "@/lib/utils";
import { BTN_PRIMARY, BTN_SECONDARY } from "./fiche-ui";

const LOOK = {
  fait: { icon: CircleCheck, cls: "bg-mk-success-soft text-mk-success" },
  attente: { icon: Clock3, cls: "bg-mk-chip text-mk-icon" },
  alerte: { icon: CircleAlert, cls: "bg-mk-warn-soft text-mk-warn" },
} as const;

/**
 * « Client dans Studio » : où en est le client de cette vente. Le serveur a déjà réduit la carte à ce que le lecteur peut
 * voir (un setter ou un closer n'a ni lien ni bouton). `narrow` : rangée dans la colonne de gauche.
 */
export function StudioCard({ prospectId, card, contactHref, narrow, className }: { prospectId: string; card: Card; contactHref: string | null; narrow?: boolean; className?: string }) {
  const { exec, pending } = useAction();
  const [clicked, setClicked] = React.useState<string | null>(null);
  const { icon: Icon, cls } = LOOK[card.tone];
  const act = (a: StudioCardAction) => {
    setClicked(a.label);
    if (a.do === "ecarter") return void exec(() => dismissStudioClientAction(prospectId), { success: "Création du client écartée." });
    const choice = a.do === "relier" && a.clientId ? { kind: "relier" as const, clientId: a.clientId } : a.do === "autre" ? { kind: "autre" as const } : null;
    void exec(() => sendToStudioAction(prospectId, choice), { onSuccess: toastStudio });
  };
  const btn = cn("h-11 text-[15px] lg:h-9 lg:text-[14px]", narrow ? "w-full" : "max-lg:w-full");
  const complete = card.completeContact && contactHref;
  return (
    <section aria-label="Client dans Studio" className={cn("flex flex-col gap-3 rounded-xl border border-mk-line bg-surface p-4 lg:shadow-soft", !narrow && "lg:flex-row lg:items-center lg:gap-5 lg:px-5", className)}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", cls)}><Icon className="size-5" strokeWidth={1.9} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-medium text-mk-sub">Client dans Studio</h2>
          <p className="break-words text-[16px] font-semibold leading-snug text-mk-strong">{card.title}</p>
          {card.note ? <p className="mt-0.5 break-words text-[14px] text-mk-text">{card.note}</p> : null}
        </div>
      </div>
      {card.href || complete || card.actions.length ? (
        <div className={cn("flex shrink-0 flex-col gap-2", !narrow && "lg:max-w-[60%] lg:flex-row-reverse lg:flex-wrap")}>
          {/* Studio est une autre application : un vrai chargement de page, pas une navigation interne. */}
          {card.href ? <a href={card.href} className={cn(BTN_SECONDARY, btn)}>Ouvrir dans Studio<ArrowUpRight /></a> : null}
          {complete ? <Link href={contactHref} className={cn(BTN_PRIMARY, btn)}>Compléter la fiche contact</Link> : null}
          {card.actions.map((a) => (
            <button key={`${a.do}-${a.clientId ?? ""}`} type="button" disabled={pending} onClick={() => act(a)} className={cn(a.main && !card.early ? BTN_PRIMARY : BTN_SECONDARY, btn, "max-w-full")}>
              {pending && clicked === a.label ? <Loader2 className="animate-spin" /> : null}<span className="truncate">{a.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
