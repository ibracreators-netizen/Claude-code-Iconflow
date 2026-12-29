import type { Metadata } from "next";
import { BackLink } from "@/components/marketing/kit";
import { PageHeader } from "@/components/ui/misc";
import { saleView } from "@/lib/finance/calc";
import { invoiceDefaults } from "@/lib/finance/operations";
import { requireFinance } from "@/lib/finance/session";
import { ReadErrors } from "../../_components/read-error";
import { loadFinance } from "../../_lib/load";
import { choice, param, type Params } from "../../_lib/params";
import { NewPieceForm } from "../_components/new-piece-form";

export const metadata: Metadata = { title: "Nouvelle facture" };

/** Nouveau brouillon. Un lien peut tout préparer : ?type=devis, ?client=<id>, ?vente=<prospect_id>. */
export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const store = await requireFinance("finance_factures"), params = await searchParams;
  const { pieces, clients, sales, settings, billing } = await loadFinance(store, { pieces: true, clients: true, sales: true, settings: true, billing: true });
  const signed = sales.ok ? sales.data : [], asked = signed.find((s) => s.prospect_id === param(params, "vente")) ?? null, client = param(params, "client") || asked?.client_id || "";
  const left = pieces.ok ? Object.fromEntries(signed.map((s) => [s.prospect_id, saleView(s, pieces.data).leftHt])) : {};
  const rates = settings.ok && billing.ok ? { base: invoiceDefaults(settings.data.prefs, null).vat_pct, byClient: Object.fromEntries(billing.data.map((b) => [b.client_id, invoiceDefaults(settings.data.prefs, b).vat_pct])) } : null;
  return (
    <div className="mx-auto max-w-[640px]">
      <BackLink href="/finance/factures" label="Factures et devis" title="Revenir aux factures" />
      <PageHeader title="Nouveau brouillon" />
      <ReadErrors parts={[clients, sales]} className="mb-4" />
      <NewPieceForm type={choice(params, "type", ["devis"] as const) ?? "facture"} clients={clients.ok ? clients.data.filter((c) => c.status !== "archived" || c.id === client).map(({ id, name, contact_email }) => ({ id, name, contact_email })) : []} client={client || null}
        sales={signed.map(({ prospect_id, contact_name, company, email, client_name, client_id, amount_ht, signed_at }) => ({ prospect_id, contact_name, company, email, client_name, client_id, amount_ht, signed_at }))} sale={asked?.prospect_id ?? null} left={left} rates={rates} />
    </div>
  );
}
