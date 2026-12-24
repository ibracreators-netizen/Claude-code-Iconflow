import { Badge, type Tone } from "@/components/ui/badge";
import type { PieceState } from "@/lib/data/invoices";

/** Vert : réglé ou en bonne voie. Orange : à surveiller. Rouge : en retard. Gris : brouillon, ou terminé sans suite. */
const TONE: Record<PieceState, Tone> = {
  brouillon: "neutral", envoyee: "accent", partielle: "warning", en_retard: "danger", payee: "success", creditee: "outline", annulee: "outline",
  envoye: "accent", accepte: "success", facture: "success", expire: "warning", refuse: "outline", emis: "accent", regle: "success",
};

/** État d'une facture, d'un devis ou d'un avoir, calculé par `pieceState` (Studio et portail client). */
export function InvoiceState({ state, className }: { state: { key: PieceState; label: string }; className?: string }) {
  return <Badge tone={TONE[state.key]} dot className={className}>{state.label}</Badge>;
}
