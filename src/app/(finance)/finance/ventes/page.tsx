import type { Metadata } from "next";
import { Handshake, UsersRound } from "lucide-react";
import { InfoTip } from "@/components/shared/info-tip";
import { PageHeader } from "@/components/ui/misc";
import { compareDeclared, dayOf, declaredGap, SALE_STATE, salesByCloser, salesToInvoice, salesTotals, saleView, type CloserRow, type Ledger, type Range, type SaleState } from "@/lib/finance/calc";
import { declaredFigures, type Declared } from "@/lib/finance/marketing-server";
import { requireFinance } from "@/lib/finance/session";
import { saleName, type Sale } from "@/lib/finance/types";
import { ChipFilter, FilterBar, SearchFilter, SelectFilter } from "../_components/filters";
import { DataList } from "../_components/list";
import { PeriodNav } from "../_components/period-nav";
import { StatCard, StatGrid } from "../_components/stat";
import { saleStateOf, StatePill } from "../_components/state-pill";
import { dateFr, euros, NONE, plural } from "../_lib/format";
import { loadFinance } from "../_lib/load";
import { choice, inPeriod, matches, param, periodTitle, posed, readPeriodOrAll, readShown, type Params } from "../_lib/params";
import { figure, mapPart, problem, together } from "../_lib/part";

export const metadata: Metadata = { title: "Ventes signées" };

const STATES: SaleState[] = ["a_facturer", "sans_montant", "en_cours", "facturee", "encaissee"], NO_CLOSER = "sans";
/** « Tout » : aucune borne pour nos chiffres ; ceux des KPI se lisent jusqu'à aujourd'hui. */
const EVER: Range = { from: "0000-01-01", to: "9999-12-31" };
const WHY = "Déclaré : le « cash collecté » que chaque closer saisit chaque jour dans les KPI de Marketing. Reçu : les paiements enregistrés ici, TTC, sur les factures reliées à ses ventes. Un écart vient souvent d'un paiement pas encore saisi, d'une facture pas reliée à sa vente, ou d'un montant déclaré HT.";

const signed = (n: number): string => (n > 0 ? `+${euros(n)}` : euros(n));
function gapPhrase(cash: number, { received, gap }: { received: number; gap: number }): string {
  const said = `${euros(cash)} déclarés, ${euros(received)} reçus`;
  return gap === 0 ? `${said} : les deux chiffres sont les mêmes.` : gap < 0 ? `${said} : il manque ${euros(-gap)} de paiements.` : `${said} : ${euros(gap)} de plus que déclaré.`;
}

export default async function SalesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const store = await requireFinance("finance_ventes"), params = await searchParams;
  const { today, sales, pieces } = await loadFinance(store, { sales: true, pieces: true });
  const p = readPeriodOrAll(params, today), range = p ?? EVER, etat = choice(params, "etat", STATES), closer = param(params, "closer"), q = param(params, "q");
  const declared: Declared = p && p.from > today ? { available: false, reason: "Cette période n'a pas commencé : rien n'est encore déclaré." }
    : await declaredFigures(p ? { from: p.from, to: p.to } : { from: "2020-01-01", to: today });

  const both = together<[Sale[], Ledger]>(sales, pieces), closers = new Map(sales.ok ? sales.data.map((s) => [s.closer_id ?? NO_CLOSER, s.closer_name ?? "Sans closer"]) : []);
  const views = mapPart(both, ([list, ledger]) => list.filter((s) => inPeriod(dayOf(s.signed_at), p) && (!closer || (s.closer_id ?? NO_CLOSER) === closer) && matches(q, saleName(s), s.contact_name, s.email, s.client_name, s.closer_name, s.setter_name, euros(s.amount_ht)))
    .map((s) => saleView(s, ledger)).sort((a, b) => b.sale.signed_at.localeCompare(a.sale.signed_at)));
  // « À facturer » : tout ce qui a encore une part à facturer, même une vente déjà commencée.
  const inState = (k: SaleState) => (!views.ok ? [] : k === "a_facturer" ? salesToInvoice(views.data) : views.data.filter((v) => v.state === k));
  const rows = etat ? inState(etat) : views.ok ? views.data : [], total = mapPart(views, () => salesTotals(rows));
  const byCloser = mapPart(both, ([list, ledger]) => salesByCloser(list, ledger, range)), team = byCloser.ok ? compareDeclared(byCloser.data, declared.available ? declared.closers : null) : [];
  const verdict = byCloser.ok && declared.available && declared.total.days ? gapPhrase(declared.total.cash, declaredGap(byCloser.data, declared.total.cash)) : null;
  const nobody = declared.available ? "Rien de déclaré sur cette période." : declared.reason;
  const said = (r: CloserRow, read: (r: CloserRow) => number | null, show: (n: number) => string) => { const n = read(r); return n === null ? <span className="inline-flex items-center justify-end gap-1.5 text-mk-sub">{NONE}<InfoTip label={declared.available ? "Cette personne n'a rien déclaré sur la période." : declared.reason} /></span> : show(n); };

  return (
    <>
      <PageHeader title="Ventes signées" />
      <div className="space-y-4 lg:space-y-5">
        <PeriodNav period={p} today={today} all />
        <StatGrid>
          <StatCard label="Signé HT" info="Montant signé des ventes affichées ci-dessous, hors taxes. Une vente sans montant n'est pas comptée." {...figure(total, (t) => t.amountHt)} detail={total.ok ? (total.data.withoutAmount ? `${plural(total.data.withoutAmount, "vente")} sans montant` : total.data.count ? plural(total.data.count, "vente") : undefined) : undefined} />
          <StatCard label="À facturer HT" info="Ce qui n'est ni facturé, ni préparé en brouillon, sur les ventes affichées." {...figure(total, (t) => t.leftHt)} detail={total.ok && total.data.draftHt ? `${euros(total.data.draftHt)} en brouillon` : undefined} />
          <StatCard label="Encaissé TTC" info="Paiements reçus à ce jour sur les factures de ces ventes." {...figure(total, (t) => t.collectedTtc)} />
          <StatCard label="À encaisser TTC" info="Reste dû aujourd'hui sur les factures déjà émises de ces ventes." {...figure(total, (t) => t.due)} />
        </StatGrid>
        <FilterBar>
          <SearchFilter placeholder="Client, contact, closer…" />
          {closers.size ? <SelectFilter param="closer" label="Closer" all="Tous les closers" options={[...closers].map(([value, label]) => ({ value, label }))} /> : null}
          <ChipFilter param="etat" label="État" options={[{ value: "", label: "Toutes", count: views.ok ? views.data.length : undefined }, ...STATES.map((k) => ({ value: k, label: SALE_STATE[k], count: views.ok ? inState(k).length : undefined }))]} />
        </FilterBar>
        <DataList label="Ventes signées" rows={rows} rowKey={(v) => v.sale.prospect_id} href={(v) => `/finance/ventes/${v.sale.prospect_id}`} error={problem(both)} shown={readShown(params)}
          columns={[
            { key: "vente", head: "Vente", cell: (v) => saleName(v.sale) }, { key: "date", head: "Signée le", className: "whitespace-nowrap", cell: (v) => dateFr(v.sale.signed_at) }, { key: "closer", head: "Closer", wide: true, cell: (v) => v.sale.closer_name ?? NONE },
            { key: "ht", head: "Montant HT", align: "right", cell: (v) => euros(v.sale.amount_ht) }, { key: "facture", head: "Facturé HT", align: "right", cell: (v) => euros(v.invoicedHt) }, { key: "encaisse", head: "Encaissé TTC", align: "right", cell: (v) => euros(v.collectedTtc) },
            { key: "reste", head: "À facturer HT", align: "right", cell: (v) => (v.sale.amount_ht === null ? NONE : euros(v.leftHt)) }, { key: "etat", head: "État", cell: (v) => <StatePill state={saleStateOf(v)} /> },
          ]}
          phone={(v) => ({ title: saleName(v.sale), sub: [dateFr(v.sale.signed_at), v.sale.closer_name].filter(Boolean).join(" · "), value: v.sale.amount_ht === null ? NONE : `${euros(v.sale.amount_ht)} HT`, note: <StatePill state={saleStateOf(v)} /> })}
          total={total.ok ? { label: plural(rows.length, "vente"), cells: { ht: euros(total.data.amountHt), facture: euros(total.data.invoicedHt), encaisse: euros(total.data.collectedTtc), reste: euros(total.data.leftHt) } } : undefined}
          filters={posed(params, ["etat", "closer", "q"])} empty={{ icon: Handshake, title: p ? "Aucune vente signée sur cette période" : "Aucune vente signée", description: p ? "Choisis une autre période, ou « Tout »." : "Une vente apparaît ici dès qu'un prospect est signé dans Marketing." }} />
        <DataList label={`Par closer, ${periodTitle(p)}`} title={<span className="inline-flex items-center gap-2">Par closer<InfoTip label={WHY} className="text-mk-sub" /></span>} aside={verdict ? <p className="max-w-xl text-[14px] leading-5 text-mk-text tabular-nums">{verdict}</p> : <span className="inline-flex items-center gap-1.5 text-[14px] text-mk-sub">Déclaré dans les KPI : {NONE}<InfoTip label={nobody} /></span>}
          rows={team} rowKey={(r) => r.key} error={problem(both)}
          columns={[
            { key: "nom", head: "Closer", cell: (r) => r.name ?? "Sans closer" }, { key: "n", head: "Ventes", align: "right", cell: (r) => (r.sales ? r.sales.count : NONE) },
            { key: "signe", head: "Signé HT", align: "right", cell: (r) => euros(r.sales?.signedHt) }, { key: "facture", head: "Facturé HT", align: "right", cell: (r) => euros(r.sales?.invoicedHt) },
            { key: "recu", head: "Reçu TTC", align: "right", cell: (r) => euros(r.sales?.collectedTtc) }, { key: "dit", head: "Déclaré (KPI)", align: "right", cell: (r) => said(r, (x) => x.declared, euros) }, { key: "ecart", head: "Écart", align: "right", cell: (r) => said(r, (x) => x.gap, signed) },
          ]}
          phone={(r) => ({ title: r.name ?? "Sans closer", sub: r.sales ? `${plural(r.sales.count, "vente")} · ${euros(r.sales.signedHt)} signés · ${euros(r.sales.invoicedHt)} facturés` : "Aucune vente dans Finance", value: r.sales ? `${euros(r.sales.collectedTtc)} reçus` : NONE, note: <span className="text-[13px] text-mk-sub tabular-nums">{r.declared === null ? `Déclaré ${NONE}` : `Déclaré ${euros(r.declared)}`}</span> })}
          empty={{ icon: UsersRound, title: "Rien par closer sur cette période", description: "Ni vente signée, ni facture, ni paiement." }} />
        {declared.available && declared.warning ? <p className="text-[14px] text-mk-sub">{declared.warning}</p> : null}
      </div>
    </>
  );
}
