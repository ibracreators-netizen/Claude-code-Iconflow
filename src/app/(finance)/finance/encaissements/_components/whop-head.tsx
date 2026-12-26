import Link from "next/link";
import { CreditCard, TriangleAlert } from "lucide-react";
import { CARD, EmptyBlock } from "@/components/marketing/kit";
import { euros, NONE, plural } from "../../_lib/format";
import type { WhopView } from "../../_lib/load";
import { readMoment } from "../../_lib/transfers";
import { RefreshWhopButton } from "./transfer-actions";

/** En tête de l'onglet Whop : le mois en cours (payé par les clients, gardé par Whop, ce qui te revient), l'heure de la lecture, et « Actualiser ». */
export function WhopHead({ view: { summary: s }, admin }: { view: WhopView; admin: boolean }) {
  if (!s) return null;
  // Des frais inconnus ne valent pas zéro : la case reste vide.
  const { month: m } = s, read = !!s.readAt, figures: [string, string][] = [["Payé ce mois-ci", read ? euros(m.amount) : NONE], ["Frais Whop", read && !m.unknown ? euros(m.fee) : NONE], ["Il te reste", read && !m.unknown ? euros(m.net) : NONE]];
  return (
    <section aria-label="Whop" className={`${CARD} overflow-hidden`}>
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 px-4 py-3.5 sm:px-5 sm:py-4">
        <dl className="grid min-w-0 flex-1 basis-72 grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">{figures.map(([label, value], n) => <div key={label} className={n ? "min-w-0" : "min-w-0 max-sm:col-span-2"}><dt className="text-[13px] font-medium leading-5 text-mk-sub sm:text-[14px]">{label}</dt><dd className={`mt-0.5 font-semibold leading-8 tracking-[-0.01em] text-mk-strong tabular-nums ${n ? "text-[17px] sm:text-[20px]" : "text-[24px]"}`}>{value}</dd></div>)}</dl>
        <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between"><span className="text-[13px] leading-5 text-mk-sub">{s.readAt ? `Lu ${readMoment(s.readAt, true)}` : s.error ? "Pas encore lu" : "Lecture en cours"}</span><RefreshWhopButton /></div>
      </div>
      {s.error ? (
        <div role="status" className="flex items-start gap-2.5 border-t border-mk-line bg-mk-warn-soft/60 px-4 py-3 text-[14px] leading-relaxed text-mk-warn-strong sm:px-5">
          <TriangleAlert className="mt-[3px] size-4 shrink-0" aria-hidden />
          <p className="min-w-0">{s.error} {admin ? <Link href="/finance/reglages/connexions" className="font-semibold underline underline-offset-4">Ouvrir Connexions</Link> : null}</p>
        </div>
      ) : null}
      {s.dispute ? <p className="flex items-start gap-2.5 border-t border-mk-line px-4 py-3 text-[14px] leading-relaxed text-mk-text sm:px-5"><TriangleAlert className="mt-[3px] size-4 shrink-0 text-mk-warn-strong" aria-hidden />{plural(s.dispute, "paiement contesté", "paiements contestés")} : réponds dans Whop.</p> : null}
    </section>
  );
}
export function WhopNothing({ view }: { view: WhopView }) {
  const { readAt, error } = view.summary ?? { readAt: null, error: null };
  return <div className={CARD}><EmptyBlock icon={CreditCard} title={readAt ? "Aucune vente pour l'instant" : error ? "Whop ne se lit pas encore" : "Première lecture en cours"} description={readAt ? "Dès qu'un client paie par un de tes liens, son paiement arrive ici." : error ? "Tes ventes arriveront ici dès que la clé marche." : "Tes ventes arrivent dans un instant."} /></div>;
}
