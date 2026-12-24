"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { BTN, BTN_LIGHT } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { FinanceAction } from "./use-action";

/** Feuille collée en bas sur téléphone (au-dessus du clavier : --kb, --vvh), fenêtre centrée sur ordinateur. Poignée dessinée en haut. */
const SHEET = "max-lg:inset-x-0 max-lg:bottom-[var(--kb,0px)] max-lg:top-auto max-lg:mx-auto max-lg:max-h-[min(92dvh,calc(var(--vvh,100dvh)-10px))] max-lg:w-full max-lg:max-w-[640px] max-lg:translate-x-0 max-lg:translate-y-0 max-lg:rounded-b-none max-lg:rounded-t-2xl max-lg:border-x-0 max-lg:border-b-0 max-lg:before:absolute max-lg:before:left-1/2 max-lg:before:top-2 max-lg:before:h-1 max-lg:before:w-10 max-lg:before:-translate-x-1/2 max-lg:before:rounded-full max-lg:before:bg-mk-input max-lg:before:content-['']";
/** Pied collé au bas de la fenêtre : les boutons restent visibles quand le formulaire défile. */
const FOOT = "sticky -bottom-6 z-10 -mx-6 -mb-6 mt-6 border-t border-mk-line bg-surface px-6 pb-[var(--foot,max(env(safe-area-inset-bottom),14px))] pt-3.5 lg:rounded-b-xl lg:pb-4";

/**
 * Le clavier d'un téléphone recouvre le bas de la page sans la réduire : une feuille collée en bas passerait dessous, bouton compris.
 * On suit la zone vraiment visible (visualViewport) ; un zoom à deux doigts ne compte pas.
 */
function KeyboardFit() {
  const probe = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const view = window.visualViewport, sheet = probe.current?.closest<HTMLElement>("[role=dialog]");
    if (!view || !sheet) return;
    const fit = () => {
      if (view.scale > 1.01) return;
      const covered = Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)), keyboard = window.innerHeight - view.height > 80;
      sheet.style.setProperty("--kb", `${covered}px`); sheet.style.setProperty("--vvh", `${Math.round(view.height)}px`);
      if (keyboard) sheet.style.setProperty("--foot", "14px"); else sheet.style.removeProperty("--foot");
    };
    fit(); view.addEventListener("resize", fit); view.addEventListener("scroll", fit);
    return () => { view.removeEventListener("resize", fit); view.removeEventListener("scroll", fit); };
  }, []);
  return <span ref={probe} hidden />;
}

/**
 * Fenêtre au thème de Finance : feuille qui monte du bas sur téléphone, fenêtre centrée sur ordinateur (`wide` : 672 px). Titre, croix,
 * Échap. `keep` : un appui à côté ou Échap ne ferme pas (saisie en cours) ; la croix, elle, ferme toujours.
 * Le contenu n'est monté qu'à l'ouverture : mets l'état du formulaire dans un composant placé dedans, il repart propre à chaque fois.
 */
export function Sheet({ open, onOpenChange, title, description, children, wide, keep }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: React.ReactNode; wide?: boolean; keep?: () => boolean;
}) {
  const stay = (e: Event) => { if (keep?.()) e.preventDefault(); };
  // Échap ferme d'abord la liste ouverte d'un champ (client, vente…), pas toute la fenêtre.
  const escape = (e: Event) => { if (document.activeElement?.closest("[data-picker]")) e.preventDefault(); else stay(e); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description} className={cn(SHEET, wide && "lg:max-w-2xl")} onInteractOutside={stay} onEscapeKeyDown={escape}
        onOpenAutoFocus={(e) => {
          // À la souris et au clavier, le curseur va au premier champ ; au doigt non, le clavier s'ouvrirait sans qu'on l'ait demandé.
          const field = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>("input:not([type=hidden]):not(:disabled),select:not(:disabled),textarea:not(:disabled)");
          if (field && window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches) { e.preventDefault(); field.focus(); }
        }}>
        <KeyboardFit />
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** Pied d'une <Sheet> sans formulaire : les boutons, toujours visibles. */
export function SheetFooter({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn(FOOT, "flex flex-wrap items-center justify-end gap-3", className)}>{children}</div>;
}
/** Bouton principal d'une feuille : large et haut au doigt, normal sur ordinateur. */
export const SHEET_BTN = cn(BTN, "h-12 flex-1 text-[16px] font-semibold lg:h-10 lg:flex-none lg:text-[14px] lg:font-medium");
const SHEET_LIGHT = cn(BTN_LIGHT, "h-12 flex-1 text-[16px] lg:h-10 lg:flex-none lg:text-[14px]");

/** L'erreur telle quelle, ou les phrases du serveur qui demande confirmation, au-dessus des boutons. */
export function ActionMessage({ action, className }: { action: Pick<FinanceAction, "error" | "question">; className?: string }) {
  if (action.error) return <p role="alert" className={cn("flex items-start gap-2 text-[14px] leading-relaxed text-mk-logout", className)}><TriangleAlert className="mt-[3px] size-4 shrink-0" aria-hidden />{action.error}</p>;
  if (!action.question) return null;
  return <div role="alert" className={cn("space-y-1.5 text-[14px] leading-relaxed text-mk-strong", className)}>{action.question.map((phrase) => <p key={phrase} className="flex items-start gap-2"><TriangleAlert className="mt-[3px] size-4 shrink-0 text-mk-warn" aria-hidden />{phrase}</p>)}</div>;
}

/**
 * Fenêtre de formulaire. `action` vient de useFinanceAction() : l'attente, l'erreur et la question du serveur s'affichent ici, au-dessus
 * des boutons, toujours visibles. Pendant l'envoi et pendant la question, la saisie est figée : on confirme bien ce qu'on voit.
 *   <FormSheet open={open} onOpenChange={setOpen} title="Nouvelle dépense" action={a} submitLabel="Enregistrer"
 *     onSubmit={() => a.run(() => createExpense({ id: a.id, … }), { success: "Dépense enregistrée", onDone: () => setOpen(false) })}>
 *     <AmountField … />
 *   </FormSheet>
 * `confirmLabel` : « Continuer » par défaut. `aside` : bouton discret à gauche des autres (supprimer, retirer…).
 */
export function FormSheet({ open, onOpenChange, title, description, action, onSubmit, submitLabel, confirmLabel = "Continuer", danger, aside, wide, children }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; action: FinanceAction; onSubmit: () => void;
  submitLabel: string; confirmLabel?: string; danger?: boolean; aside?: React.ReactNode; wide?: boolean; children: React.ReactNode;
}) {
  const router = useRouter(), touched = React.useRef(false), locked = action.pending || !!action.question;
  React.useEffect(() => { if (open) touched.current = false; }, [open]);
  const change = (o: boolean) => {
    if (action.pending) return; // la réponse arrive : fermer maintenant ferait manquer une erreur
    if (!o && action.error) router.refresh(); // refusée : la page derrière est peut-être dépassée, on la relit
    if (!o) action.clear();
    onOpenChange(o);
  };
  return (
    <Sheet open={open} onOpenChange={change} title={title} description={description} wide={wide} keep={() => touched.current || action.pending}>
      {/* stopPropagation : un formulaire ouvert depuis un autre (la fiche d'un brouillon) n'envoie pas l'autre avec lui. */}
      <form noValidate onChange={() => { touched.current = true; }} onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (!locked) onSubmit(); }}>
        <fieldset disabled={locked} className="flex min-w-0 flex-col gap-4">{children}</fieldset>
        <div className={FOOT}>
          <ActionMessage action={action} className="mb-3" />
          <div className="flex items-center justify-end gap-3">
            {action.question ? (
              <>
                <Button type="button" autoFocus variant="outline" className={SHEET_LIGHT} disabled={action.pending} onClick={action.clear}>Revenir</Button>
                <Button type="button" variant={danger ? "danger" : "primary"} className={SHEET_BTN} loading={action.pending} onClick={action.confirm}>{confirmLabel}</Button>
              </>
            ) : (
              <>
                {aside ? <div className="mr-auto">{aside}</div> : null}
                <DialogClose asChild><Button type="button" variant="outline" className={cn(SHEET_LIGHT, "hidden lg:inline-flex")} disabled={action.pending}>Annuler</Button></DialogClose>
                <Button type="submit" variant={danger ? "danger" : "primary"} className={SHEET_BTN} loading={action.pending}>{submitLabel}</Button>
              </>
            )}
          </div>
        </div>
      </form>
    </Sheet>
  );
}
