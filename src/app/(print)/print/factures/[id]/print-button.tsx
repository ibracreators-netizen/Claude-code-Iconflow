"use client";
import { ArrowLeft, Printer } from "lucide-react";

export function PrintButton() {
  return <button onClick={() => window.print()} className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#1d3a26] px-4 text-sm font-medium text-white transition hover:bg-[#152b1c]"><Printer className="size-4" />Imprimer ou enregistrer en PDF</button>;
}
/** Studio, Finance et l'espace client ouvrent cette page dans un nouvel onglet, sans page précédente : on revient alors là d'où l'on vient. */
export function BackLink({ href }: { href: string }) {
  const back = (e: React.MouseEvent) => {
    const from = document.referrer;
    if (window.history.length > 1) { e.preventDefault(); window.history.back(); }
    else if (from.startsWith(`${window.location.origin}/`)) { e.preventDefault(); window.location.assign(from); }
  };
  return <a href={href} onClick={back} className="mr-auto inline-flex min-h-11 items-center gap-1.5 text-sm text-black/60 transition hover:text-black"><ArrowLeft className="size-4" />Retour</a>;
}
