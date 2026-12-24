import "server-only";
/**
 * Ce que Marketing et Studio montrent de Finance, et rien de plus : la facturation d'une vente (administrateur seulement), et
 * les liens que ce compte peut ouvrir. Les chiffres viennent de finance/calc.ts, comme dans Finance. Studio et Marketing doivent
 * marcher sans Finance : tant que la migration 0030 n'est pas passée, il n'y a ni bloc ni lien, et une panne ne casse rien.
 */
import { cache } from "react";
import type { Session } from "@/lib/data/store";
import type { Profile } from "@/lib/data/types";
import { canAccess, canAccessSpace, hasFullAccess } from "@/lib/permissions";
import { buildLedger, dayOf, nextDue, SALE_STATE, saleView, type NextDue, type SaleState } from "./calc";
import { financeError } from "./errors";
import { getFinanceStoreFor } from "./session";

export type SaleBilling =
  | { ok: true; href: string; state: { key: SaleState; label: string }; pieces: number; amountHt: number | null; invoicedHt: number; leftHt: number; collectedTtc: number; due: number; next: NextDue | null }
  | { ok: false; message: string };

/**
 * Bloc « Facturation » de la fiche prospect. null : rien à montrer (pas administrateur, pas signé, Finance pas encore installée).
 * Un setter ou un closer n'obtient jamais rien ici, quoi que la page demande.
 */
export async function saleBilling(session: Session, prospectId: string): Promise<SaleBilling | null> {
  if (!hasFullAccess(session.profile)) return null;
  try {
    const store = await getFinanceStoreFor("finance_ventes");
    if (!(await store.schemaVersion())) return null;
    const [sales, invoices, payments] = await Promise.all([store.sales(), store.invoices(), store.payments()]);
    const sale = sales.find((s) => s.prospect_id === prospectId);
    if (!sale) return null;
    const v = saleView(sale, buildLedger(invoices, payments, dayOf(new Date())));
    return {
      ok: true, href: `/finance/ventes/${prospectId}`, state: { key: v.state, label: SALE_STATE[v.state] }, pieces: v.pieces.length,
      amountHt: sale.amount_ht, invoicedHt: v.invoicedHt, leftHt: v.leftHt, collectedTtc: v.collectedTtc, due: v.due, next: nextDue(v),
    };
  } catch (e) {
    const err = financeError(e);
    if (typeof err === "object" && err && "digest" in err) throw err; // une redirection de Next.js (session expirée) suit son cours
    return { ok: false, message: (err as Error).message };
  }
}

/** Pages de Finance que ce compte peut ouvrir depuis Studio. */
export interface FinanceLinks { factures: boolean; clients: boolean; ventes: boolean }
const NO_LINKS: FinanceLinks = { factures: false, clients: false, ventes: false };
const ready = cache(async (): Promise<boolean> => {
  try { return (await (await getFinanceStoreFor("finance_factures", "finance_clients", "finance_ventes")).schemaVersion()) > 0; }
  catch (e) { console.error("[finance] liens depuis Studio :", e instanceof Error ? e.message : e); return false; }
});
/** Un lien n'apparaît que s'il mène quelque part : page permise, et Finance installée (migration 0030). */
export async function financeLinks(profile: Profile): Promise<FinanceLinks> {
  if (!canAccessSpace(profile, "finance") || !(await ready())) return NO_LINKS;
  return { factures: canAccess(profile, "finance_factures"), clients: canAccess(profile, "finance_clients"), ventes: canAccess(profile, "finance_ventes") };
}
