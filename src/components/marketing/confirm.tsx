"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { BTN, BTN_GHOST } from "./kit";

/**
 * « Es-tu sûr ? » au thème commun, avec des boutons faciles à toucher sur téléphone. `children` : une précision ou un champ
 * entre la question et les boutons. La fenêtre reste ouverte tant que `onConfirm` n'a pas abouti : à l'appelant de la fermer.
 */
export function MkConfirm({ open, onOpenChange, title, description, confirmLabel, danger, loading, onConfirm, children }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; confirmLabel: string; danger?: boolean; loading?: boolean; onConfirm: () => void; children?: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!loading) onOpenChange(o); }}>
      <DialogContent title={title} description={description}>
        {children}
        <DialogFooter className={children ? undefined : "mt-3"}>
          <Button variant="ghost" className={BTN_GHOST} disabled={loading} onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button variant={danger ? "danger" : "primary"} className={BTN} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
