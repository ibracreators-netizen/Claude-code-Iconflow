"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/lib/actions/result";
import { BTN, BTN_GHOST, BTN_LIGHT } from "@/components/marketing/kit";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ActionMessage, FORM_BTN, FORM_BTN_LIGHT } from "./action-form";
import { Sheet, SheetFooter } from "./sheet";
import { useFinanceAction, type ActionOptions } from "./use-action";

/**
 * Bouton qui lance une action de Finance sans formulaire (émettre, dupliquer, retirer un paiement, créer le brouillon d'un forfait…).
 * `ask` : question posée avant d'agir. Une erreur, ou une question du serveur ({ done: false, confirm }), ouvre la même fenêtre avec
 * ses phrases : rien ne se perd dans un petit message qui disparaît.
 *   <ActionButton run={(confirm, id) => createRetainerInvoice({ id, client_id, month, confirm })} success="Brouillon créé"
 *     onDone={(d) => router.push(`/finance/factures/${d.piece.id}`)}>Créer le brouillon</ActionButton>
 *   <ActionButton run={() => removePayment({ id })} success="Paiement retiré" danger ask={{ title: "Retirer ce paiement ?", description: "La facture sera de nouveau à encaisser.", confirmLabel: "Retirer" }}>Retirer</ActionButton>
 * `id` : identifiant de création, le même jusqu'à la réussite. Les autres propriétés sont celles de <Button>.
 */
export function ActionButton<T>({ run, success, onDone, refresh, ask, danger, children, className, variant = "outline", disabled, ...button }: Omit<ButtonProps, "onClick" | "loading"> & ActionOptions<T> & {
  run: (confirm: boolean, id: string) => Promise<ActionResult<T>>; ask?: { title: string; description?: string; confirmLabel: string }; danger?: boolean;
}) {
  const router = useRouter(), a = useFinanceAction(), [asking, setAsking] = React.useState(false), stopped = !!a.error || !!a.question;
  const send = () => a.run((confirm) => run(confirm, a.id), { success, refresh, onDone: (data) => { setAsking(false); onDone?.(data); } });
  // Refusée ou mise en question : la page affichée est peut-être dépassée (« cette fiche a changé », « déjà soldée »), on la relit en fermant.
  const close = () => { if (a.pending) return; if (stopped) router.refresh(); a.clear(); setAsking(false); };
  return (
    <>
      <Button type="button" variant={variant} className={cn(variant === "outline" ? BTN_LIGHT : variant === "ghost" ? BTN_GHOST : BTN, className)} loading={a.pending && !asking && !stopped} disabled={disabled || a.resting} onClick={() => (ask ? setAsking(true) : send())} {...button}>{children}</Button>
      <Sheet open={asking || stopped} onOpenChange={(o) => { if (!o) close(); }} title={ask?.title ?? (a.question ? "À vérifier avant de continuer" : "Ce n'est pas fait")} description={stopped ? undefined : ask?.description} keep={() => a.pending}>
        <ActionMessage action={a} />
        <SheetFooter>
          <Button type="button" variant="outline" className={FORM_BTN_LIGHT} disabled={a.pending} onClick={close}>{a.error ? "Fermer" : "Annuler"}</Button>
          {a.error ? <Button type="button" className={FORM_BTN} loading={a.pending} onClick={() => { setAsking(true); send(); }}>Réessayer</Button>
            : <Button type="button" variant={danger ? "danger" : "primary"} className={FORM_BTN} loading={a.pending} disabled={a.resting} onClick={a.question ? a.confirm : send}>{a.question ? "Continuer" : ask?.confirmLabel ?? "Continuer"}</Button>}
        </SheetFooter>
      </Sheet>
    </>
  );
}
