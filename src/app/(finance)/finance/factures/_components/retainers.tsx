import { ChevronDown } from "lucide-react";
import { CARD } from "@/components/marketing/kit";
import { retainersTotal } from "@/lib/finance/calc";
import type { FinanceClient, FinanceInvoice } from "@/lib/finance/types";
import { cn } from "@/lib/utils";
import { euros, plural } from "../../_lib/format";
import { RetainerButton } from "./create-buttons";

/** « À facturer en décembre 2026 » : les clients au forfait sans facture ce mois-là, un brouillon en un geste. Replié s'ils sont nombreux. */
export function Retainers({ clients, month, label }: { clients: (FinanceClient & { others: FinanceInvoice[] })[]; month: string; label: string }) {
  if (!clients.length) return null;
  return (
    <details open={clients.length <= 3} className={cn(CARD, "group mb-4 min-w-0 overflow-hidden lg:mb-5")}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent sm:px-5 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-semibold leading-6 text-mk-strong">À facturer en {label}</h2>
          <p className="text-[14px] text-mk-sub">{plural(clients.length, "forfait")} · {euros(retainersTotal(clients))} HT</p>
        </div>
        <ChevronDown className="size-5 shrink-0 text-mk-icon transition group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="divide-y divide-mk-line border-t border-mk-line">
        {clients.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-medium leading-snug text-mk-strong [overflow-wrap:anywhere]">{c.name}</p>
              <p className="text-[14px] text-mk-sub tabular-nums">{euros(c.retainer)} HT{c.others.length ? `, en plus de ${plural(c.others.length, "autre facture", "autres factures")} ce mois-là` : ""}</p>
            </div>
            <RetainerButton client={{ id: c.id, name: c.name }} month={month} />
          </li>
        ))}
      </ul>
    </details>
  );
}
