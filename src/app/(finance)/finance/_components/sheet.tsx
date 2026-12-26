"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ActionForm, FORM_BTN_LIGHT, type ActionFormProps } from "./action-form";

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
/**
 * Formulaire dans une fenêtre : <ActionForm> dans une <Sheet>, boutons toujours visibles au-dessus du clavier. Une saisie commencée ne se
 * perd pas d'un appui à côté. `action` vient de useFinanceAction().
 *   <FormSheet open={open} onOpenChange={setOpen} title="Nouvelle dépense" action={a} submitLabel="Enregistrer"
 *     onSubmit={() => a.run(() => createExpense({ id: a.id, … }), { success: "Dépense enregistrée", onDone: () => setOpen(false) })}>
 *     <AmountField … />
 *   </FormSheet>
 */
export function FormSheet({ open, onOpenChange, title, description, wide, action, ...form }: ActionFormProps & {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; wide?: boolean;
}) {
  const router = useRouter(), touched = React.useRef(false);
  React.useEffect(() => { if (open) touched.current = false; }, [open]);
  const change = (o: boolean) => {
    if (action.pending) return; // la réponse arrive : fermer maintenant ferait manquer une erreur
    if (!o && action.error) router.refresh(); // refusée : la page derrière est peut-être dépassée, on la relit
    if (!o) action.clear();
    onOpenChange(o);
  };
  return (
    <Sheet open={open} onOpenChange={change} title={title} description={description} wide={wide} keep={() => touched.current || action.pending}>
      <ActionForm action={action} foot={FOOT} onTouch={() => { touched.current = true; }} {...form}
        cancel={<DialogClose asChild><Button type="button" variant="outline" className={cn(FORM_BTN_LIGHT, "hidden lg:inline-flex")} disabled={action.pending}>Annuler</Button></DialogClose>} />
    </Sheet>
  );
}
