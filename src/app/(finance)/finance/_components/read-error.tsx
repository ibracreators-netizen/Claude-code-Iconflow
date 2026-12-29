import { TriangleAlert } from "lucide-react";
import { Notice } from "@/components/marketing/kit";
import { problem, type Part } from "../_lib/part";
import { RetryButton } from "./retry-button";

/** Lecture impossible, à l'endroit même où les données manquent : la raison, et « Réessayer ». Jamais 0 ni liste vide à la place. */
export function ReadError({ message, title = "Lecture impossible", className }: { message: string; title?: string; className?: string }) {
  return (
    <Notice tone="danger" icon={TriangleAlert} role="alert" className={className}>
      <p className="font-semibold text-mk-strong">{title}</p>
      <p className="mt-0.5 text-mk-text">{message}</p>
      <div className="mt-3"><RetryButton /></div>
    </Notice>
  );
}

/** Toutes les pannes d'une page en un seul encadré, chaque raison dite une fois. Rien si tout est lu. À mettre en haut, sous le titre. */
export function ReadErrors({ parts, className }: { parts: readonly Part<unknown>[]; className?: string }) {
  const messages = [...new Set(parts.map(problem).filter((m): m is string => m !== null))];
  return messages.length ? <ReadError className={className} title={messages.length > 1 ? "Plusieurs lectures sont impossibles" : "Une partie des chiffres manque"} message={messages.join(" ")} /> : null;
}
