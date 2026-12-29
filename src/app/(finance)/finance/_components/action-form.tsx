"use client";
import * as React from "react";
import { TriangleAlert } from "lucide-react";
import { BTN, BTN_LIGHT } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FinanceAction } from "./use-action";

/** Bouton d'un formulaire : large et haut au doigt, normal sur ordinateur. */
export const FORM_BTN = cn(BTN, "h-12 flex-1 text-[16px] font-semibold lg:h-10 lg:flex-none lg:text-[14px] lg:font-medium");
export const FORM_BTN_LIGHT = cn(BTN_LIGHT, "h-12 flex-1 text-[16px] lg:h-10 lg:flex-none lg:text-[14px]");

/** L'erreur telle quelle, ou les phrases du serveur qui demande confirmation. À placer juste au-dessus des boutons. */
export function ActionMessage({ action, className }: { action: Pick<FinanceAction, "error" | "question">; className?: string }) {
  if (action.error) return <p role="alert" className={cn("flex items-start gap-2 text-[14px] leading-relaxed text-mk-logout", className)}><TriangleAlert className="mt-[3px] size-4 shrink-0" aria-hidden />{action.error}</p>;
  if (!action.question) return null;
  return <div role="alert" className={cn("space-y-1.5 text-[14px] leading-relaxed text-mk-strong", className)}>{action.question.map((phrase) => <p key={phrase} className="flex items-start gap-2"><TriangleAlert className="mt-[3px] size-4 shrink-0 text-mk-warn" aria-hidden />{phrase}</p>)}</div>;
}

export interface ActionFormProps {
  /** useFinanceAction(). */
  action: FinanceAction;
  onSubmit: () => void; submitLabel: string;
  /** Bouton qui répond à la question du serveur : « Continuer » par défaut. */
  confirmLabel?: string;
  danger?: boolean;
  /** Bouton discret à gauche des autres (supprimer, retirer…). */
  aside?: React.ReactNode;
  /** Rien à enregistrer pour l'instant. */
  disabled?: boolean;
  children: React.ReactNode;
}
/**
 * Formulaire posé dans la page (réglages, brouillon de facture) ; dans une fenêtre, c'est <FormSheet>, qui s'en sert. L'attente,
 * l'erreur et la question du serveur s'affichent au-dessus des boutons. Pendant l'envoi et pendant la question, la saisie est figée :
 * on confirme bien ce qu'on voit.
 *   <ActionForm action={a} submitLabel="Enregistrer" onSubmit={() => a.run(() => savePrefs(values), { success: "Réglages enregistrés" })}>…champs…</ActionForm>
 * `foot` : classes du pied. `cancel` : bouton avant le principal. `onTouch` : la personne a commencé à saisir.
 */
export function ActionForm({ action, onSubmit, submitLabel, confirmLabel = "Continuer", danger, aside, disabled, children, className, foot = "mt-5", cancel, onTouch }: ActionFormProps & { className?: string; foot?: string; cancel?: React.ReactNode; onTouch?: () => void }) {
  const locked = action.pending || !!action.question;
  return (
    // stopPropagation : un formulaire ouvert depuis un autre (la fiche d'un brouillon) n'envoie pas l'autre avec lui.
    <form noValidate className={className} onInput={onTouch} onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (!locked && !disabled) onSubmit(); }}>
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-4">{children}</fieldset>
      <div className={foot}>
        <ActionMessage action={action} className="mb-3" />
        <div className="flex items-center justify-end gap-3">
          {action.question ? (
            <>
              <Button type="button" autoFocus variant="outline" className={FORM_BTN_LIGHT} disabled={action.pending} onClick={action.clear}>Revenir</Button>
              <Button type="button" variant={danger ? "danger" : "primary"} className={FORM_BTN} loading={action.pending} disabled={action.resting} onClick={action.confirm}>{confirmLabel}</Button>
            </>
          ) : (
            <>
              {aside ? <div className="mr-auto">{aside}</div> : null}
              {cancel}
              <Button type="submit" variant={danger ? "danger" : "primary"} className={FORM_BTN} loading={action.pending} disabled={disabled}>{submitLabel}</Button>
            </>
          )}
        </div>
      </div>
    </form>
  );
}
