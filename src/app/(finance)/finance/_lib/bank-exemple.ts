import "server-only";
import { cookies } from "next/headers";
import type { Bank, BankSummary, Movement, MovementMatch, Suggestion } from "@/lib/finance/bank-types";
import { addDays } from "@/lib/finance/calc";

/**
 * PROVISOIRE : une banque écrite à la main, pour voir les écrans avant l'assemblage. Branchée à deux endroits de _lib/load.ts (chercher
 * « exemple »), en démo seulement ; elle s'efface dès que la démo du magasin rend la sienne. Le cookie `banque_exemple` montre les autres
 * états : aucune, vide, jamais, panne, coupee. Noms et montants inventés, sauf les clients de la démo.
 */
export async function bankExample(today: string): Promise<{ bank: Bank | null; summary: BankSummary | null; configured: boolean }> {
  const state = (await cookies()).get("banque_exemple")?.value ?? "", D = (n: number) => addDays(today, n), now = Date.now(), ago = (min: number) => new Date(now - min * 60000).toISOString();
  const empty: Bank = { state: null, balances: [], movements: [] };
  if (state === "aucune") return { bank: empty, summary: null, configured: false };
  if (state === "base") return { bank: null, summary: null, configured: true };
  const never = state === "jamais", down = state === "panne", quiet = never || state === "vide", readAt = never ? null : ago(down ? 60 * 26 : 6);
  const movements = quiet ? [] : list(D), balances: Bank["balances"] = never ? [] : [["EUR", quiet ? 0 : 12840.55], ...(quiet ? [] : [["USD", 650] as const])].map(([currency, amount]) => ({ provider: "airwallex" as const, currency: currency as string, amount: amount as number, day: today, read_at: readAt! }));
  const error = down ? "Airwallex refuse la clé. Refais-en une, puis remplace AIRWALLEX_API_KEY chez ton hébergeur." : null;
  const open = movements.filter((m) => m.status === "recu" && m.currency === "EUR" && !m.reason && m.left > 0);
  return {
    configured: state !== "coupee",
    bank: { state: { provider: "airwallex", last_sync_at: readAt, last_try_at: ago(6), last_error: error, read_from: never ? null : D(-365) }, balances, movements },
    summary: {
      provider: "airwallex", label: "Airwallex", balance: never ? null : { amount: quiet ? 0 : 12840.55, day: today }, others: quiet ? [] : [{ currency: "USD", amount: 650 }],
      waiting: { count: open.length, amount: open.reduce((a, m) => a + m.left, 0), oldest: open.map((m) => m.received_on).sort()[0] ?? null }, taken: movements.filter((m) => m.status === "annule" && m.matches.length).length, readAt, error,
    },
  };
}

const paid = (payment_id: string, invoice_id: string, amount: number, auto = false): MovementMatch => ({ payment_id, invoice_id, amount, auto });
const list = (D: (n: number) => string): Movement[] => {
  const move = (id: string, day: number, amount: number, payer: string | null, reference: string | null, over: Partial<Movement> = {}): Movement => {
    const m = { id, provider: "airwallex" as const, external_id: id, status: "recu" as const, amount, currency: "EUR", received_on: D(day), payer, reference, reason: null, decided_at: null, hands_off: false, matches: [], ...over };
    return { ...m, left: over.left ?? (m.reason || m.status === "annule" ? 0 : amount - m.matches.reduce((a, x) => a + x.amount, 0)) };
  };
  return [
    move("ex-exact", 0, 2000, "LASHEA SAS", "VIR LASHEA SOLDE NOVEMBRE"),
    move("ex-acompte", -1, 1800, "NOVASKIN SARL", "ACPTE FACT.F20260039"),
    move("ex-deux", -2, 7240, "NOVASKIN SARL", null),
    move("ex-saisi", -1, 1000, "LASHEA SAS", "ACOMPTE"),
    move("ex-choix", -3, 500, "C. DORVAL", "REGLEMENT"),
    move("ex-moi", -4, 1500, "ICONFLOW (EXEMPLE)", "VIREMENT INTERNE"),
    move("ex-aucune", -5, 1200, "MAISON OREE", "PRESTATION VIDEO DECEMBRE ACOMPTE CONTRAT SIGNE LE 12"),
    move("ex-devise", -6, 650, "NORTHWIND STUDIO INC", "INVOICE 0043", { currency: "USD" }),
    move("ex-attente", 0, 900, "BLOOM FORMATION", "F-2026-0031"),
    move("ex-repris", -15, 2000, "NOVASKIN SARL", "F-2026-0039 ACOMPTE", { status: "annule", matches: [paid("fp-6", "i-3", 2000)] }),
    move("ex-auto", -58, 1440, "LASHEA SAS", "VIR LASHEA 2/2 F-2026-0033", { matches: [paid("fp-2", "fi-1", 1440, true)] }),
    move("ex-main", -66, 1440, "LASHEA SAS", "VIR LASHEA 1/2", { matches: [paid("fp-1", "fi-1", 1440)] }),
    move("ex-rembourse", -20, 89.9, "MAGASIN PHOTO (EXEMPLE)", "RETOUR BATTERIE", { reason: "remboursement", decided_at: `${D(-19)}T09:00:00.000Z` }),
    move("ex-refuse", -31, 300, null, "TEST", { status: "annule" }),
  ].map((m) => (m.id === "ex-attente" ? { ...m, status: "en_attente" as const } : m));
};

/** Ce que `suggest` rendra pour ces virements. */
export function exampleSuggestion(m: Movement): Suggestion {
  switch (m.id) {
    case "ex-exact": return { kind: "probable", invoice_id: "i-2", amount: 2000, why: "LASHEA SAS doit exactement ce montant sur F-2026-0042." };
    case "ex-acompte": return { kind: "probable", invoice_id: "i-3", amount: 1800, why: "Le libellé cite F-2026-0039 : après ce virement, il restera 1 840 € à recevoir." };
    case "ex-deux": return { kind: "choix", invoice_ids: ["i-3", "i-4"], why: "F-2026-0039 et F-2026-0043 font ensemble 7 240 €." };
    case "ex-saisi": return { kind: "deja_saisi", payment_id: "fp-5", invoice_id: "i-2", amount: 1000, why: "Un paiement de 1 000 € est déjà saisi sur F-2026-0042. Relie-le : il ne comptera qu'une fois." };
    case "ex-choix": return { kind: "choix", invoice_ids: ["i-2", "i-3", "i-4"], why: "Plusieurs factures sont possibles." };
    case "ex-moi": return { kind: "moi", why: "On dirait un virement de toi à toi." };
    default: return { kind: "aucune", why: "Aucune facture de 1 200 €. Crée-la, puis reviens ici." };
  }
}
