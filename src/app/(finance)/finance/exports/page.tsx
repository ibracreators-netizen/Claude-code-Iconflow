import type { Metadata } from "next";
import { Info } from "lucide-react";
import { Notice, Panel } from "@/components/marketing/kit";
import { InfoTip } from "@/components/shared/info-tip";
import { PageHeader } from "@/components/ui/misc";
import { vatReport, type VatReport } from "@/lib/finance/calc";
import { canExport, EXPORTS, receiptNames, type ExportKey } from "@/lib/finance/exports";
import { requireFinance } from "@/lib/finance/session";
import { euros, rate } from "../_lib/format";
import { loadFinance } from "../_lib/load";
import { periodTitle, readPeriod, type Params } from "../_lib/params";
import { problem, together } from "../_lib/part";
import { PeriodNav } from "../_components/period-nav";
import { ReadError } from "../_components/read-error";
import { Downloads, type DownloadItem } from "./_components/downloads";

export const metadata: Metadata = { title: "TVA et exports" };

export default async function ExportsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const store = await requireFinance("finance_exports"), params = await searchParams, me = store.session.profile;
  const { today, pieces, expenses, settings } = await loadFinance(store, { pieces: true, expenses: true, settings: true });
  const p = readPeriod(params, today), books = together(pieces, expenses, settings), vat = books.ok ? vatReport(books.data[0], books.data[1], p, books.data[2].prefs) : null;
  const noReceipt = expenses.ok && receiptNames(expenses.data, p).size === 0;
  const items: DownloadItem[] = (Object.keys(EXPORTS) as ExportKey[]).filter((k) => canExport(me, k)).map((k) => ({ key: k, label: EXPORTS[k].label, hint: EXPORTS[k].hint, zip: k === "justificatifs", off: k === "justificatifs" && noReceipt ? "Aucun justificatif sur cette période." : undefined }));
  return (
    <>
      <PageHeader title="TVA et exports" />
      <div className="space-y-4 lg:space-y-5">
        <PeriodNav period={p} today={today} />
        <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5">
          <Panel title={<>TVA<span className="font-medium text-mk-sub">{periodTitle(p)}</span></>}>
            {vat ? <Vat vat={vat} /> : problem(books) ? <ReadError message={problem(books)!} /> : <p className="text-[14px] text-mk-sub">Ton compte ne lit pas toutes les données nécessaires au calcul.</p>}
          </Panel>
          {items.length ? <Panel flush title="Fichiers à télécharger"><Downloads items={items} period={p.key} /></Panel> : null}
        </div>
      </div>
    </>
  );
}

const CHECK = "Calcul fait à partir de tes saisies : ton comptable valide.";
function Vat({ vat }: { vat: VatReport }) {
  const abroad = vat.reverseHt !== 0;
  // En franchise, une colonne de zéros ferait croire à un calcul. S'il reste de la TVA sur d'anciennes factures, elle se montre.
  if (vat.outside && vat.salesVat === 0) return <p className="text-[15px] leading-relaxed text-mk-text lg:text-[14px]"><strong className="font-semibold text-mk-strong">Ta société est établie hors de France.</strong> Tu ne factures pas de TVA et tu n&apos;en récupères pas : il n&apos;y a rien à calculer ici.</p>;
  if (vat.exempt && vat.salesVat === 0) return (
    <div className="space-y-3 text-[15px] leading-relaxed text-mk-text lg:text-[14px]">
      <p><strong className="font-semibold text-mk-strong">Ton agence est en franchise de TVA.</strong> Tu n&apos;en factures pas et tu n&apos;en récupères pas{abroad ? "." : " : il n'y a rien à calculer ici."}</p>
      {abroad ? <Notice tone="warn" icon={Info} className="text-mk-warn-strong">Tu as payé {euros(vat.reverseHt)} HT à des fournisseurs étrangers, sans TVA. Même en franchise, cette TVA reste à payer : {euros(vat.reverseVat)} au taux de 20 %, à faire valider par ton comptable.</Notice> : null}
    </div>
  );
  const credit = vat.net < 0;
  return (
    <>
      <div className="rounded-xl bg-mk-chip px-4 py-3.5">
        <p className="flex items-center gap-1.5 text-[14px] font-medium text-mk-sub">{credit ? "Crédit de TVA" : "TVA à prévoir"}<InfoTip label={credit ? "Tu as payé plus de TVA à tes fournisseurs que tu n'en as reçu de tes clients : la différence est en ta faveur." : "La TVA reçue de tes clients, moins celle payée à tes fournisseurs."} /></p>
        <p className="mt-0.5 text-[28px] font-semibold leading-9 text-mk-strong tabular-nums">{euros(Math.abs(vat.net))}</p>
      </div>
      {vat.exempt ? <Notice tone="warn" icon={Info} className="mt-3 text-mk-warn-strong">Ton agence est réglée sans TVA, mais des factures de cette période portent de la TVA : vois avec ton comptable.</Notice> : null}

      <Block title="TVA collectée" tip={vat.basis === "debits" ? "La TVA de tes factures, comptée à la date de la facture (option pour les débits, dans Réglages)." : "La TVA de tes factures, comptée à la date où tes clients te paient."} total={vat.salesVat}>
        {vat.sales.map((g) => <Line key={g.pct} label={rate(g.pct)} base={g.ht} vat={g.tva} />)}
        {vat.sales.length ? null : <p className="py-2.5 text-[14px] text-mk-sub">{vat.basis === "debits" ? "Aucune facture sur cette période." : "Aucun paiement reçu sur cette période."}</p>}
      </Block>
      {vat.exempt ? null : <Block title="TVA récupérable" tip="La TVA de tes dépenses, comptée à la date où tu les paies." total={-vat.purchasesVat}><Line label="Dépenses payées" base={vat.purchasesHt} vat={-vat.purchasesVat} /></Block>}
      {abroad ? (
        <Block title="Achats à l'étranger, sans TVA" tip={`C'est l'autoliquidation : ton fournisseur étranger ne facture pas la TVA, tu la déclares à sa place${vat.exempt ? ". En franchise, tu ne la récupères pas : elle reste à payer" : " et tu la récupères en même temps"}. Estimée ici au taux de 20 %.`} total={vat.exempt ? vat.reverseVat : 0}>
          <Line label="Montant des achats" base={vat.reverseHt} /><Line label="TVA à déclarer" vat={vat.reverseVat} />{vat.exempt ? null : <Line label="Récupérée en même temps" vat={-vat.reverseVat} />}
        </Block>
      ) : null}
      <p className="mt-4 flex items-start gap-2 border-t border-mk-line pt-3 text-[14px] leading-relaxed text-mk-text"><Info className="mt-[3px] size-4 shrink-0 text-mk-icon" aria-hidden />{CHECK}</p>
    </>
  );
}
function Block({ title, tip, total, children }: { title: string; tip: string; total: number | null; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <div className="flex items-center justify-between gap-3 border-b border-mk-line pb-2"><h3 className="flex items-center gap-1.5 text-[15px] font-semibold text-mk-strong lg:text-[14px]">{title}<InfoTip label={tip} /></h3>{total === null ? null : <span className="whitespace-nowrap text-[16px] font-semibold text-mk-strong tabular-nums lg:text-[15px]">{euros(total || 0)}</span>}</div>
      <dl className="divide-y divide-mk-line">{children}</dl>
    </section>
  );
}
/** Une ligne : la base HT sous le libellé, la TVA à droite. */
function Line({ label, base, vat }: { label: string; base?: number; vat?: number }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-[15px] lg:text-[14px]">
      <dt className="min-w-0 text-mk-text">{label}{base !== undefined && vat !== undefined ? <span className="text-mk-sub"> sur {euros(base)} HT</span> : null}</dt>
      <dd className="whitespace-nowrap font-medium text-mk-strong tabular-nums">{vat !== undefined ? euros(vat || 0) : `${euros(base)} HT`}</dd>
    </div>
  );
}
