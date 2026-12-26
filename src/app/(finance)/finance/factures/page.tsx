import type { Metadata } from "next";
import { FileText, Plus } from "lucide-react";
import { MkFab } from "@/components/marketing/chrome";
import { PageHeader } from "@/components/ui/misc";
import { pieceState, stateLabel, STATES_OF, type PieceState } from "@/lib/data/invoices";
import type { InvoiceType } from "@/lib/data/types";
import { canWrite } from "@/lib/finance/access";
import { monthLabel, pieceTotals, retainersToInvoice, type InvoiceView } from "@/lib/finance/calc";
import { displayNumber } from "@/lib/finance/rules";
import { requireFinance } from "@/lib/finance/session";
import { ChipFilter, FilterBar, SearchFilter, SelectFilter, TabFilter } from "../_components/filters";
import { DataList, type Column } from "../_components/list";
import { PeriodNav } from "../_components/period-nav";
import { ReadErrors } from "../_components/read-error";
import { StatCard, StatGrid } from "../_components/stat";
import { StatePill } from "../_components/state-pill";
import { dateFr, euros, NONE, plural } from "../_lib/format";
import { loadFinance } from "../_lib/load";
import { choice, inPeriod, matches, param, posed, readPeriodOrAll, readShown, type Params } from "../_lib/params";
import { problem } from "../_lib/part";
import { ButtonLink } from "./_components/button-link";
import { Retainers } from "./_components/retainers";

export const metadata: Metadata = { title: "Factures et devis" };

const TABS: { value: InvoiceType; label: string }[] = [{ value: "facture", label: "Factures" }, { value: "devis", label: "Devis" }, { value: "avoir", label: "Avoirs" }];
const WORDS: Record<InvoiceType, { one: string; many: string; issued: string; none: string; help: string }> = {
  facture: { one: "facture émise", many: "factures émises", issued: "Aucune facture", none: "Toutes", help: "Crée ta première facture : elle reste un brouillon tant que tu ne l'émets pas." },
  devis: { one: "devis envoyé", many: "devis envoyés", issued: "Aucun devis", none: "Tous", help: "Un devis accepté se transforme en facture en un geste." },
  avoir: { one: "avoir émis", many: "avoirs émis", issued: "Aucun avoir", none: "Tous", help: "Un avoir se fait depuis la fiche d'une facture émise, pour l'annuler en tout ou en partie." },
};

export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const store = await requireFinance("finance_factures"), params = await searchParams, write = canWrite(store.session.profile, "factures");
  const { today, pieces, clients } = await loadFinance(store, { pieces: true, clients: true });
  const type = choice(params, "type", ["devis", "avoir"] as const) ?? "facture", words = WORDS[type], p = readPeriodOrAll(params, today), q = param(params, "q"), client = param(params, "client");
  const states: PieceState[] = ["brouillon", ...STATES_OF[type]], etat = choice(params, "etat", states);
  const names = new Map(clients.ok ? clients.data.map((c) => [c.id, c.name]) : []), nameOf = (v: InvoiceView) => names.get(v.invoice.client_id) ?? NONE;
  const views = pieces.ok ? pieces.data.views : [], ledger = pieces.ok ? pieces.data : null;
  const found = views.filter((v) => v.invoice.type === type && inPeriod(v.invoice.issue_date, p) && (!client || v.invoice.client_id === client) && matches(q, displayNumber(v.invoice), nameOf(v), euros(v.ttc), euros(v.ht), v.invoice.lines.map((l) => l.label).join(" ")));
  const stateOf = new Map(ledger ? found.map((v) => [v.invoice.id, pieceState(v, ledger)]) : []), state = (v: InvoiceView) => stateOf.get(v.invoice.id)!;
  const rows = found.filter((v) => !etat || state(v).key === etat).sort((a, b) => b.invoice.issue_date.localeCompare(a.invoice.issue_date) || b.invoice.number.localeCompare(a.invoice.number));
  const t = pieceTotals(rows), only = t.count === 0 && t.drafts > 0; // rien que des brouillons : ce sont eux qu'on additionne
  const month = p?.kind === "mois" ? p.key : today.slice(0, 7), due = write && type === "facture" && clients.ok && pieces.ok ? retainersToInvoice(clients.data, views.map((v) => v.invoice), month) : [];
  const origin = (v: InvoiceView) => (v.invoice.origin_id && ledger?.byId.get(v.invoice.origin_id)?.invoice.number) || NONE;
  const late = (v: InvoiceView) => (v.lateDays > 0 ? `, ${plural(v.lateDays, "jour")} de retard` : ""), kind = type === "devis" ? "devis" : "facture";

  const columns: Column<InvoiceView>[] = [
    { key: "numero", head: "Numéro", cell: (v) => displayNumber(v.invoice), className: "whitespace-nowrap" }, { key: "client", head: "Client", cell: nameOf }, { key: "date", head: "Date", cell: (v) => dateFr(v.invoice.issue_date), className: "whitespace-nowrap" },
    ...(type === "avoir" ? [{ key: "origine", head: "Facture corrigée", cell: origin, className: "whitespace-nowrap" }] : [{ key: "echeance", head: type === "devis" ? "Valable jusqu'au" : "Échéance", wide: true, cell: (v: InvoiceView) => dateFr(v.invoice.due_date), className: "whitespace-nowrap" }]),
    { key: "etat", head: "État", cell: (v) => <StatePill state={state(v)} /> }, { key: "ht", head: "Total HT", align: "right", cell: (v) => euros(v.ht) }, { key: "ttc", head: "Total TTC", align: "right", cell: (v) => euros(v.ttc) },
    ...(type === "facture" ? [{ key: "due", head: "Reste dû", align: "right" as const, cell: (v: InvoiceView) => (v.invoice.status === "brouillon" || v.invoice.status === "annulee" ? NONE : euros(v.due)) }] : []),
  ];
  const label = only ? plural(t.drafts, "brouillon") : plural(t.count, words.one, words.many);
  const total = !only && !t.count ? undefined : { label, cells: { ht: euros(only ? t.draftHt : t.ht), ttc: euros(only ? t.draftTtc : t.ttc), ...(type === "facture" && !only ? { due: euros(t.due) } : {}) } };
  const error = problem(pieces), shown = (n: number) => (error ? { error } : { amount: n });

  return (
    <>
      <PageHeader title="Factures et devis" className="max-lg:!mb-0" actions={write ? <div className="hidden gap-2 lg:flex"><ButtonLink href="/finance/factures/nouvelle?type=devis">Nouveau devis</ButtonLink><ButtonLink primary href="/finance/factures/nouvelle"><Plus aria-hidden />Nouvelle facture</ButtonLink></div> : null} />
      <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
        <TabFilter param="type" label="Type de pièce" reset={["etat"]} options={TABS.map((x) => ({ value: x.value === "facture" ? "" : x.value, label: x.label }))} />
        <PeriodNav period={p} today={today} all />
      </div>
      <ReadErrors parts={[clients]} className="mb-4" />
      {due.length ? <Retainers clients={due} month={month} label={monthLabel(month)} /> : null}
      {type === "facture" ? (
        <StatGrid className="mb-4 lg:mb-5">
          <StatCard label="Facturé TTC" info="Factures émises de la liste ci-dessous. Les brouillons et les factures annulées ne comptent pas, et les avoirs ne sont pas déduits." {...shown(t.ttc)} />
          <StatCard label="Encaissé TTC" info="Ce que tes clients ont déjà payé sur ces factures." {...shown(t.paid)} />
          <StatCard label="À encaisser TTC" info="Ce qu'il reste à recevoir sur ces factures, avoirs déduits." {...shown(t.due)} />
          <StatCard label="En retard" info="La part du reste dû dont l'échéance est dépassée." tone={t.late > 0 ? "danger" : undefined} {...shown(t.late)} detail={t.lateCount ? plural(t.lateCount, "facture") : undefined} />
        </StatGrid>
      ) : null}
      <FilterBar className="mb-4">
        <SearchFilter placeholder="Numéro, client, montant…" />
        {names.size ? <SelectFilter param="client" label="Client" all="Tous les clients" options={[...names].sort((a, b) => a[1].localeCompare(b[1], "fr")).map(([value, name]) => ({ value, label: name }))} /> : null}
        <ChipFilter param="etat" label="État" options={[{ value: "", label: words.none, count: found.length }, ...states.map((k) => ({ value: k, label: stateLabel(k), count: found.filter((v) => state(v).key === k).length })).filter((o) => o.count || o.value === etat)]} />
      </FilterBar>
      <DataList label={TABS.find((x) => x.value === type)!.label} rows={rows} columns={columns} rowKey={(v) => v.invoice.id} href={(v) => `/finance/factures/${v.invoice.id}`} error={error} shown={readShown(params)} total={total}
        phone={(v) => ({ title: nameOf(v), sub: <>{displayNumber(v.invoice)} · {dateFr(v.invoice.issue_date)}{late(v)}{type === "avoir" && v.invoice.origin_id ? <><br />Sur {origin(v)}</> : null}{v.due > 0 && v.due !== v.ttc ? <><br />Reste dû {euros(v.due)}</> : null}</>, value: euros(v.ttc), note: <StatePill state={state(v)} /> })}
        filters={posed(params, ["etat", "client", "q", ...(p ? ["p"] : [])])} empty={{ icon: FileText, title: words.issued, description: words.help, action: write && type !== "avoir" ? <ButtonLink primary href={`/finance/factures/nouvelle?type=${kind}`}>{type === "devis" ? "Nouveau devis" : "Nouvelle facture"}</ButtonLink> : undefined }} />
      {write ? <MkFab href={`/finance/factures/nouvelle${kind === "devis" ? "?type=devis" : ""}`} label={kind === "devis" ? "Nouveau devis" : "Nouvelle facture"} /> : null}
    </>
  );
}
