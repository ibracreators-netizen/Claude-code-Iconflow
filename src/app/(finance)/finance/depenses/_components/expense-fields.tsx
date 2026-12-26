"use client";
import * as React from "react";
import { ChevronDown } from "lucide-react";
import { INPUT } from "@/components/marketing/kit";
import { Input } from "@/components/ui/input";
import { EXPENSE_CATEGORIES, RECURRENCES, type ExpenseCategory, type Recurrence } from "@/lib/finance/types";
import { cn } from "@/lib/utils";
import { amountText, readRate } from "../../_lib/amount";
import { euros } from "../../_lib/format";
import { matches } from "../../_lib/params";
import { AmountField, ClientField, DateField, FormField, MethodField, NoteField, SegmentField, SelectField, SwitchField, TextField, VatField } from "../../_components/fields";
import { habitOf, paidDay, splitOf, type ExpenseDraft, type Habit } from "../_lib/draft";

const CATEGORIES = Object.entries(EXPENSE_CATEGORIES).map(([value, label]) => ({ value: value as ExpenseCategory, label }));
const FREQUENCIES = Object.entries(RECURRENCES).map(([value, label]) => ({ value: value as Recurrence, label }));

/** Fournisseur : on écrit ce qu'on veut, les fournisseurs déjà saisis sont proposés dessous. */
function SupplierField({ value, habits, onChange, onPick }: { value: string; habits: readonly Habit[]; onChange: (v: string) => void; onPick: (h: Habit) => void }) {
  const [open, setOpen] = React.useState(false), [active, setActive] = React.useState(-1), id = React.useId(), box = React.useRef<HTMLDivElement>(null);
  const list = habits.filter((h) => matches(value, h.supplier)).slice(0, 5), shown = open && list.length > 0 && !(list.length === 1 && list[0].supplier === value.trim());
  const pick = (h: Habit) => { onPick(h); setOpen(false); setActive(-1); box.current?.dispatchEvent(new Event("input", { bubbles: true })); };
  const keys = (e: React.KeyboardEvent) => {
    if (!shown) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setActive((i) => (e.key === "ArrowDown" ? (i + 1) % list.length : (i <= 0 ? list.length : i) - 1)); }
    else if (e.key === "Enter" && active >= 0) { e.preventDefault(); pick(list[active]); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
  };
  return (
    <div ref={box} data-picker={shown ? "" : undefined} className="min-w-0">
      <FormField label="Fournisseur">
        <Input value={value} role="combobox" aria-expanded={shown} aria-controls={id} aria-autocomplete="list" aria-activedescendant={shown && active >= 0 ? `${id}-${active}` : undefined} autoComplete="off" maxLength={160} placeholder="Nom sur le ticket ou la facture"
          onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(-1); }} onFocus={() => setOpen(true)} onKeyDown={keys} className={INPUT}
          onBlur={() => { setOpen(false); const h = habitOf(habits, value); if (h && h.supplier !== value) onChange(h.supplier); }} />
      </FormField>
      {shown ? (
        <ul id={id} role="listbox" aria-label="Fournisseurs déjà saisis" className="mt-1.5 overflow-hidden rounded-[10px] border border-mk-line bg-surface-2 p-1">
          {list.map((h, i) => (
            // L'appui ne prend pas le curseur au champ : la liste reste là jusqu'à la fin du geste.
            <li key={h.supplier} id={`${id}-${i}`} role="option" aria-selected={i === active} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(h)}
              className={cn("flex min-h-11 cursor-pointer flex-col justify-center rounded-[8px] px-3 py-1.5 hover:bg-mk-chip lg:min-h-10", i === active && "bg-mk-chip")}>
              <span className="text-[15px] font-medium leading-snug text-mk-strong [overflow-wrap:anywhere] lg:text-[14px]">{h.supplier}</span>
              <span className="text-[13px] leading-snug text-mk-sub">{EXPENSE_CATEGORIES[h.category]}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Tous les champs d'une dépense, dans l'ordre du ticket. Le rare (objet, fréquence, client, note, avoir) est replié. */
export function ExpenseFields({ draft: d, set, habits, clients, today, exempt, outside, open }: {
  draft: ExpenseDraft; set: (patch: Partial<ExpenseDraft>) => void; habits: readonly Habit[]; clients: readonly { id: string; name: string; contact_email: string | null }[]; today: string; exempt: boolean; /** Société hors de France : pas d'autoliquidation à noter. */ outside?: boolean;
  /** Le repli est ouvert d'office quand il contient déjà quelque chose. */
  open?: boolean;
}) {
  const [more, setMore] = React.useState(open ?? false), [byHand, setByHand] = React.useState(false);
  const split = splitOf(d), paid = d.status === "payee", noVat = d.reverse || (d.known ? split?.tva === 0 : readRate(d.rate) === 0);
  const pick = (h: Habit) => set({ supplier: h.supplier, category: h.category, method: d.method || h.method, ...(h.rate !== null ? { rate: h.rate, reverse: h.reverse, known: null } : {}) });
  const supplier = (v: string) => { const h = habitOf(habits, v); set({ supplier: v, ...(h && !d.category ? { category: h.category } : {}) }); };
  return (
    <>
      <SupplierField value={d.supplier} habits={habits} onChange={supplier} onPick={pick} />
      <div>
        <div className="grid grid-cols-2 items-start gap-3">
          <AmountField label={d.kind === "avoir" ? "Montant rendu TTC" : "Montant TTC"} value={d.ttc} onChange={(ttc) => set({ ttc })} />
          <VatField label="Taux de TVA" value={d.rate} onChange={(rate) => { set({ rate, known: null, reverse: d.reverse && rate === "0" }); setByHand(false); }} />
        </div>
        {byHand && !d.reverse ? (
          <div className="mt-3 grid grid-cols-2 items-start gap-3">
            <AmountField label="Dont HT" value={d.known?.field === "ht" ? d.known.text : amountText(split?.ht)} onChange={(text) => set({ known: { field: "ht", text } })} />
            <AmountField label="Dont TVA" value={d.known?.field === "tva" ? d.known.text : amountText(split?.tva)} onChange={(text) => set({ known: { field: "tva", text } })} />
          </div>
        ) : split ? (
          <div className="mt-2 flex min-h-10 flex-wrap items-center justify-between gap-x-3 rounded-[10px] bg-mk-chip pl-3.5 pr-1.5 text-[14px] text-mk-text">
            <p className="py-1.5 tabular-nums">HT <strong className="font-semibold text-mk-strong">{euros(split.ht)}</strong><span className="px-1.5 text-mk-sub" aria-hidden>·</span>TVA <strong className="font-semibold text-mk-strong">{euros(split.tva)}</strong></p>
            {d.reverse ? null : <button type="button" onClick={() => setByHand(true)} className="inline-flex h-10 items-center rounded-[8px] px-2.5 font-medium text-accent-2 underline-offset-4 hover:underline lg:h-9">Corriger</button>}
          </div>
        ) : null}
        {exempt && !noVat ? <p className="mt-2 text-[13px] leading-snug text-mk-sub">Cette TVA ne se récupère pas : la dépense compte pour son montant TTC.</p> : null}
        {noVat && !(outside && !d.reverse) ? (
          <SwitchField className="mt-3" label="Achat à l'étranger, facturé sans TVA" value={d.reverse} onChange={(reverse) => set({ reverse, rate: "0", known: null })}
            hint={exempt ? "C'est l'autoliquidation (Meta, Google…) : même en franchise, cette TVA peut être à déclarer, demande à ton comptable." : "C'est l'autoliquidation (Meta, Google…) : tu déclares la TVA toi-même et tu la récupères en même temps, elle ne te coûte rien."} />
        ) : null}
      </div>
      <SelectField label="Catégorie" empty="Choisir…" value={d.category} onChange={(category) => set({ category })} options={CATEGORIES} />
      <DateField label="Date de la dépense" value={d.day} onChange={(day) => set({ day })} />
      <SegmentField label="Paiement" value={d.status} onChange={(status) => set({ status })} options={[{ value: "payee", label: "Payée" }, { value: "a_payer", label: "À payer" }]} />
      <div className="grid grid-cols-2 items-start gap-3">
        {paid ? <DateField label="Payée le" value={paidDay(d, today)} max={today} onChange={(paidOn) => set({ paidOn })} /> : <DateField label="À payer avant le" value={d.due} onChange={(due) => set({ due })} />}
        <MethodField label="Moyen" optional value={d.method} onChange={(method) => set({ method })} />
      </div>
      <div className="border-t border-mk-line pt-1">
        <button type="button" aria-expanded={more} onClick={() => setMore((m) => !m)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-[15px] font-medium text-mk-strong lg:text-[14px]">
          <span>Plus de détails<span className="ml-1.5 font-normal text-mk-sub">objet, fréquence, client…</span></span><ChevronDown className={cn("size-5 shrink-0 text-mk-icon transition", more && "rotate-180")} aria-hidden />
        </button>
        {more ? (
          <div className="flex flex-col gap-4 pt-2">
            <TextField label="Objet" optional value={d.label} onChange={(label) => set({ label })} maxLength={300} autoComplete="off" placeholder="Abonnement, montage de 4 vidéos…" />
            <SelectField label="Revient" value={d.recurrence} onChange={(r) => set({ recurrence: r || "aucune" })} options={FREQUENCIES} hint={d.recurrence === "aucune" ? undefined : "À la prochaine date, tu la ressaisiras d'un seul geste."} />
            <ClientField clients={clients} optional none="Aucun client" value={d.client} onChange={(client) => set({ client })} />
            <SegmentField label="Type" value={d.kind} onChange={(kind) => set({ kind })} options={[{ value: "achat", label: "Achat" }, { value: "avoir", label: "Avoir du fournisseur" }]} />
            <NoteField value={d.note} onChange={(note) => set({ note })} />
          </div>
        ) : null}
      </div>
    </>
  );
}
