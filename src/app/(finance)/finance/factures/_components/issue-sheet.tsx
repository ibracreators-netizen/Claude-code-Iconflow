"use client";
import * as React from "react";
import { issueInvoice } from "@/lib/actions/finance";
import type { ActionResult } from "@/lib/actions/result";
import type { InvoiceType } from "@/lib/data/types";
import { addDays, daysBetween } from "@/lib/finance/calc";
import { DateField } from "../../_components/fields";
import { FormSheet } from "../../_components/sheet";
import { useFinanceAction } from "../../_components/use-action";
import { euros } from "../../_lib/format";

export interface IssueInfo { type: InvoiceType; client: string; ttc: number | null; /** Écart entre les deux dates du brouillon. */ delay: number; /** Date proposée. */ day: string; /** Numéro déjà donné (pièce reprise en brouillon). */ number: string | null; missing: string[] }
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const WORD: Record<InvoiceType, { title: string; done: string }> = { facture: { title: "Émettre la facture", done: "Facture émise" }, devis: { title: "Émettre le devis", done: "Devis émis" }, avoir: { title: "Émettre l'avoir", done: "Avoir émis" } };

/**
 * Émettre : date et échéance, puis le numéro définitif. `prepare` enregistre d'abord la saisie en cours et rend la version de la fiche :
 * on émet toujours ce qu'on voit. Les avertissements du serveur (date en arrière, date à venir) s'affichent ici.
 */
export function IssueSheet({ id, info, open, onOpenChange, prepare, onDone }: { id: string; info: IssueInfo; open: boolean; onOpenChange: (open: boolean) => void; prepare: () => Promise<ActionResult<{ updated_at: string }>>; onDone: () => void }) {
  return open ? <Form {...{ id, info, open, onOpenChange, prepare, onDone }} /> : null;
}
function Form({ id, info, open, onOpenChange, prepare, onDone }: React.ComponentProps<typeof IssueSheet>) {
  const a = useFinanceAction(), word = WORD[info.type], [day, setDay] = React.useState(info.day), [due, setDue] = React.useState(addDays(info.day, info.delay)), delay = React.useRef(info.delay);
  const moveDay = (d: string) => { setDay(d); if (isDay(d)) setDue(addDays(d, delay.current)); a.clear(); };
  const moveDue = (d: string) => { setDue(d); if (isDay(d) && isDay(day)) delay.current = Math.max(0, daysBetween(day, d)); a.clear(); };
  const send = () => a.run(async (confirm) => {
    const saved = await prepare();
    return saved.ok ? issueInvoice({ id, updated_at: saved.data.updated_at, issue_date: day, due_date: info.type === "avoir" ? day : due, confirm }) : saved;
  }, { success: (d) => `${word.done} : ${d.piece.number}`, onDone: () => { onOpenChange(false); onDone(); } });
  return (
    <FormSheet open={open} onOpenChange={onOpenChange} action={a} onSubmit={send} submitLabel="Émettre" confirmLabel="Émettre quand même" title={word.title} description={`${info.client}${info.ttc === null ? "" : ` · ${euros(info.ttc)} TTC`}`}>
      <div className="grid grid-cols-2 gap-3">
        <DateField label="Date d'émission" value={day} onChange={moveDay} className={info.type === "avoir" ? "col-span-2" : undefined} />
        {info.type === "avoir" ? null : <DateField label={info.type === "devis" ? "Valable jusqu'au" : "À payer avant le"} value={due} min={day} onChange={moveDue} />}
      </div>
      <p className="text-[14px] leading-relaxed text-mk-text">{info.number ? `Cette pièce garde son numéro, ${info.number}.` : "Son numéro définitif lui sera donné maintenant."} Une fois émise, son contenu ne change plus.</p>
      {info.missing.length ? <p className="rounded-[10px] bg-mk-warn-soft px-3.5 py-3 text-[14px] leading-relaxed text-mk-warn-strong">Il manque encore : {info.missing.join(" ; ")}. Tu peux émettre, mais le document sera incomplet.</p> : null}
    </FormSheet>
  );
}
