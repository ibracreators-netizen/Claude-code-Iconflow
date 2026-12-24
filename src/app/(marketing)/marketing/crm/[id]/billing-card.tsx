import { ArrowUpRight, TriangleAlert } from "lucide-react";
import { StatePill } from "@/app/(finance)/finance/_components/state-pill";
import { InfoTip } from "@/components/shared/info-tip";
import type { SaleBilling } from "@/lib/finance/sync-server";
import type { NextDue } from "@/lib/finance/calc";
import { cn, fmt } from "@/lib/utils";
import { BTN_SECONDARY } from "./fiche-ui";

const day = (d: string) => fmt.date(d, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const NEXT: Record<NextDue["kind"], string> = { due: "à encaisser", late: "en retard", draft: "facture à émettre" };

/** « Facturation » : où en est l'argent de cette vente, lu en direct dans Finance. Administrateur seulement (sync-server.ts). */
export function BillingCard({ billing }: { billing: SaleBilling }) {
  return (
    <section aria-label="Facturation" className="mb-4 rounded-xl border border-mk-line bg-surface p-4 lg:shadow-soft">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h2 className="text-[16px] font-semibold text-mk-strong">Facturation</h2>
        {billing.ok ? <StatePill state={billing.state} /> : null}
      </div>
      {!billing.ok ? <p role="alert" className="mt-2 flex items-start gap-2 text-[14px] text-mk-text"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-mk-warn" aria-hidden />{billing.message}</p> : (
        <>
          <dl className="mt-3 space-y-2.5 text-[14px]">
            {billing.pieces ? <>
              <Row label="Facturé HT" info="Factures émises pour cette vente, avoirs déduits. Un brouillon ne compte pas encore.">{fmt.eurCents(billing.invoicedHt)}</Row>
              <Row label="Encaissé TTC" info="Paiements reçus sur les factures de cette vente, remboursements déduits.">{fmt.eurCents(billing.collectedTtc)}</Row>
              <Row label="Reste dû TTC" info="Ce que le client doit encore sur les factures émises. Paiements et avoirs sont déduits." strong>{fmt.eurCents(billing.due)}</Row>
              <Row label="Prochaine échéance" note={billing.next ? `${fmt.eurCents(billing.next.amount)} TTC, ${NEXT[billing.next.kind]}` : undefined} late={billing.next?.kind === "late"}>{billing.next ? day(billing.next.day) : "—"}</Row>
              {billing.leftHt > 0 ? <Row label="Reste à facturer HT" info="Montant signé, moins les factures émises et les brouillons déjà préparés.">{fmt.eurCents(billing.leftHt)}</Row> : null}
            </> : <>
              <Row label="Montant signé HT">{billing.amountHt === null ? "À compléter" : fmt.eurCents(billing.amountHt)}</Row>
              <p className="text-mk-text">Aucune facture n&apos;est encore reliée à cette vente.</p>
            </>}
          </dl>
          {/* Finance est une autre application : un vrai chargement de page, pas une navigation interne. */}
          <a href={billing.href} className={cn(BTN_SECONDARY, "mt-4 h-11 w-full text-[15px] lg:h-9 lg:text-[14px]")}>{billing.pieces ? "Ouvrir la vente dans Finance" : "Facturer dans Finance"}<ArrowUpRight /></a>
        </>
      )}
    </section>
  );
}

function Row({ label, info, note, strong, late, children }: { label: string; info?: string; note?: string; strong?: boolean; late?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="flex items-center gap-1.5 text-mk-sub">{label}{info ? <InfoTip label={info} /> : null}</dt>
      <dd className={cn("text-right tabular", strong ? "font-semibold text-mk-strong" : "font-medium text-mk-strong")}>{children}{note ? <span className={cn("block text-[13px] font-normal", late ? "text-mk-logout" : "text-mk-sub")}>{note}</span> : null}</dd>
    </div>
  );
}
