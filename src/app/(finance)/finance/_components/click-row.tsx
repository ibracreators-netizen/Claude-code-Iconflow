"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { TR } from "@/components/marketing/kit";

/**
 * Ligne de tableau qui s'ouvre où qu'on clique. Au clavier, c'est le lien de la première cellule qui compte. Un bouton ou un lien
 * de la ligne garde son geste (la case des boutons entière : `data-actions`, un bouton en attente laisse passer le clic), un texte
 * sélectionné ne fait pas partir, et un clic dans une fenêtre ouverte depuis la ligne non plus.
 */
export function ClickRow({ href, children }: { href?: string; children: React.ReactNode }) {
  const router = useRouter(), [pending, start] = React.useTransition();
  const open = (e: React.MouseEvent<HTMLTableRowElement>) => {
    const target = e.target as Element;
    if (!href || e.defaultPrevented || !e.currentTarget.contains(target) || target.closest("a,button,input,select,textarea,label,summary,[data-actions]")) return;
    if (window.getSelection()?.toString()) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey) { window.open(href, "_blank", "noopener"); return; }
    start(() => router.push(href));
  };
  return <tr onClick={open} className={cn(TR, href && "cursor-pointer focus-within:bg-surface-2", pending && "opacity-60")}>{children}</tr>;
}
