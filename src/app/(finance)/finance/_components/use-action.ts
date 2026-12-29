"use client";
import * as React from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/actions/result";

/** Ce que rend l'action une fois faite : sans la branche « question » des actions qui peuvent demander une confirmation. */
export type Done<T> = Exclude<T, { done: false }>;
export interface ActionOptions<T> {
  /** Petit message de réussite, ou une fonction qui l'écrit d'après la réponse. */
  success?: string | ((data: Done<T>) => string);
  /** Après la réussite : fermer la fenêtre, ouvrir la fiche créée… */
  onDone?: (data: Done<T>) => void;
  /** Relire la page en plus. Inutile pour les actions de Finance : leur réponse apporte déjà la page à jour (revalidatePath). */
  refresh?: boolean;
}
export interface FinanceAction {
  /** Identifiant de création : à passer comme `id`. Le même jusqu'à la réussite, donc un double clic ou un nouvel essai ne crée rien en double. */
  id: string;
  run: <T>(call: (confirm: boolean) => Promise<ActionResult<T>>, opts?: ActionOptions<T>) => void;
  pending: boolean;
  /** Vrai une demi-seconde après chaque réponse, pour désactiver le bouton : un double clic lent ne doit ni créer deux fois, ni répondre « Continuer » à une question qui vient d'apparaître sous le doigt. */
  resting: boolean;
  /** Phrase d'erreur à montrer telle quelle, à côté de la saisie. */
  error: string | null;
  /** Le serveur demande confirmation : RIEN n'est fait. Montrer ces phrases, puis `confirm()` ou `clear()`. */
  question: string[] | null;
  confirm: () => void;
  /** Oublie l'erreur et la question. */
  clear: () => void;
  /** Montre une erreur trouvée avant l'envoi (champ illisible…). */
  fail: (message: string) => void;
}

const LOST = "Pas de réponse du serveur : vérifie ta connexion, puis réessaie. Ta saisie est gardée, et rien ne sera enregistré deux fois.";
const asks = (data: unknown): data is { done: false; confirm: string[] } => typeof data === "object" && data !== null && (data as { done?: unknown }).done === false;

/**
 * Lance une action de Finance (src/lib/actions/finance.ts) depuis un composant client :
 *   const a = useFinanceAction();
 *   a.run((confirm) => addPayment({ id: a.id, …, confirm }), { success: "Paiement enregistré", onDone: close });
 * Gère l'attente, le double clic, l'erreur, la question du serveur ({ done: false, confirm }) et le message de réussite ; la page se
 * met à jour avec la réponse. `confirm` vaut true au deuxième envoi, après « Continuer ». <FormSheet action={a}> affiche tout cela.
 */
export function useFinanceAction(): FinanceAction {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const [question, setQuestion] = React.useState<string[] | null>(null);
  const [id, setId] = React.useState(() => crypto.randomUUID()), [resting, setResting] = React.useState(false);
  const busy = React.useRef(false), again = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    if (!resting) return;
    const t = window.setTimeout(() => setResting(false), 500);
    return () => window.clearTimeout(t);
  }, [resting]);

  function send<T>(call: (confirm: boolean) => Promise<ActionResult<T>>, opts: ActionOptions<T>, confirmed: boolean) {
    if (busy.current) return;
    busy.current = true;
    start(async () => {
      try {
        const r = await call(confirmed);
        if (!r.ok) { setQuestion(null); setError(r.error); return; }
        if (asks(r.data)) { setError(null); setQuestion(r.data.confirm); again.current = () => send(call, opts, true); return; }
        const data = r.data as Done<T>;
        setError(null); setQuestion(null); setId(crypto.randomUUID());
        if (opts.success) toast.success(typeof opts.success === "string" ? opts.success : opts.success(data));
        opts.onDone?.(data);
        if (opts.refresh) router.refresh();
      } catch (e) {
        unstable_rethrow(e); // session expirée : l'action renvoie vers la connexion
        setQuestion(null); setError(LOST);
      } finally { busy.current = false; setResting(true); }
    });
  }
  return {
    id, pending, resting, error, question,
    run: (call, opts = {}) => { setError(null); setQuestion(null); send(call, opts, false); },
    confirm: () => { if (!resting) again.current?.(); },
    clear: () => { setError(null); setQuestion(null); },
    fail: (message) => { setQuestion(null); setError(message); },
  };
}
