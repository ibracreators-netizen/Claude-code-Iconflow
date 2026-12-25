import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { canRead } from "@/lib/finance/access";
import { bankGap } from "@/lib/finance/bank-server";
import { definitiveNumber, lastNumber } from "@/lib/finance/rules";
import { requireFinance } from "@/lib/finance/session";
import { hasFullAccess } from "@/lib/permissions";
import { loadFinance } from "../_lib/load";
import { problem } from "../_lib/part";
import { ReadError } from "../_components/read-error";
import { BankSection } from "./_components/bank-section";
import { SettingsView, type Series } from "./_components/settings-view";

export const metadata: Metadata = { title: "Réglages" };
const TYPES = [["facture", "Factures"], ["devis", "Devis"], ["avoir", "Avoirs"]] as const;

/** L'IBAN et le reste ne partent au navigateur qu'ici, derrière le droit finance_reglages. */
export default async function SettingsPage() {
  const store = await requireFinance("finance_reglages");
  const { today, settings, pieces, bank } = await loadFinance(store, { settings: true, pieces: true, bank: true }), year = today.slice(0, 4);
  if (!settings.ok) return <><PageHeader title="Réglages" /><ReadError message={settings.message} /></>;
  const numbers = pieces.ok ? pieces.data.views.map((v) => v.invoice.number) : [], numbering = settings.data.numbering;
  // La numérotation se règle en voyant les pièces : sans ce droit, la section n'apparaît pas.
  const series: Series[] | null = pieces.ok && canRead(store.session.profile, "factures") ? TYPES.map(([type, label]) => {
    const last = lastNumber(type, year, numbers), next = definitiveNumber(type, today, numbers, numbering), prefix = next.slice(0, next.lastIndexOf("-") + 1);
    return { type, label, last, lastNumber: last ? `${prefix}${String(last).padStart(4, "0")}` : null, next, nextRank: Number(next.slice(prefix.length)), chosen: (numbering[type]?.[year] ?? 0) > last + 1 };
  }) : null;
  return (
    <>
      <PageHeader title="Réglages" />
      {problem(pieces) ? <ReadError className="mb-4" title="Numérotation : lecture impossible" message={problem(pieces)!} /> : null}
      <SettingsView settings={settings.data} series={series} year={year} today={today} bank={hasFullAccess(store.session.profile) ? <BankSection part={bank} gap={store.session.demo ? null : await bankGap()} /> : undefined} />
    </>
  );
}
