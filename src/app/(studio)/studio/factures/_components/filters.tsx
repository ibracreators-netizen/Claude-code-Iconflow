"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { NativeSelect } from "@/components/ui/input";
import { STATES_OF, stateLabel } from "@/lib/data/invoices";
import { INVOICE_TYPE, type InvoiceType } from "@/lib/data/types";

const GROUPS: Record<InvoiceType, string> = { facture: "Factures", devis: "Devis", avoir: "Avoirs" };

/** « État » filtre sur l'état calculé (payée en partie, en retard…), avec les mots de chaque type de pièce. */
export function InvoiceFilters({ clients, status, client, type }: { clients: Array<{ id: string; name: string }>; status: string; client: string; type: string }) {
  const router = useRouter(); const pathname = usePathname(); const sp = useSearchParams();
  const types = Object.keys(INVOICE_TYPE) as InvoiceType[], shown = types.filter((t) => !type || t === type);
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp.toString());
    if (v) n.set(k, v); else n.delete(k);
    // Un état propre aux devis n'a pas de sens parmi les factures : changer de type le retire.
    if (k === "type" && v && status && status !== "brouillon" && !STATES_OF[v as InvoiceType]?.some((s) => s === status)) n.delete("status");
    n.delete("new"); router.push(`${pathname}?${n.toString()}`, { scroll: false });
  };
  const box = "h-11 sm:h-9 sm:w-[180px]";
  return (
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      <NativeSelect value={status} onChange={(e) => set("status", e.target.value)} className={box} aria-label="État">
        <option value="">Tous les états</option>
        <option value="brouillon">{stateLabel("brouillon")}</option>
        {shown.map((t) => <optgroup key={t} label={GROUPS[t]}>{STATES_OF[t].map((s) => <option key={s} value={s}>{stateLabel(s)}</option>)}</optgroup>)}
      </NativeSelect>
      <NativeSelect value={type} onChange={(e) => set("type", e.target.value)} className={box} aria-label="Type"><option value="">Tous les types</option>{types.map((s) => <option key={s} value={s}>{INVOICE_TYPE[s]}</option>)}</NativeSelect>
      <NativeSelect value={client} onChange={(e) => set("client", e.target.value)} className={`col-span-2 ${box}`} aria-label="Client"><option value="">Tous les clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
    </div>
  );
}
