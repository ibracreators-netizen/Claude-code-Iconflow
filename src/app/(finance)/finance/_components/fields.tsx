"use client";
import * as React from "react";
import { Command } from "cmdk";
import { Check, ChevronDown, ChevronsUpDown, Search } from "lucide-react";
import { INPUT, SELECT, SHADOW } from "@/components/marketing/kit";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { PAYMENT_METHODS, saleName, type PaymentMethod, type Sale } from "@/lib/finance/types";
import { cn } from "@/lib/utils";
import { amountText, rateText, readAmount, readQuantity, readRate, UNREADABLE } from "../_lib/amount";
import { dateFr, euros, plural } from "../_lib/format";
import { plain } from "../_lib/params";
import type { Payable } from "../_lib/payable";

/*
 * Champs des formulaires de Finance. Tous contrôlés : `value` et `onChange(valeur)`, la valeur directement, pas l'événement. Montants
 * et taux restent du TEXTE (« 1 234,50 ») : les actions l'acceptent tel quel, et `readAmount` le lit pour un aperçu.
 * Propriétés communes : `label`, `optional` (écrit « facultatif »), `hint` (aide grise), `error` (en rouge, à la place de l'aide),
 * `hideLabel` (libellé lu par un lecteur d'écran, pas affiché ; "lg" : caché sur ordinateur seulement, sous un titre de colonne).
 */
export interface FieldProps { label: string; hideLabel?: boolean | "lg"; optional?: boolean; hint?: React.ReactNode; error?: string | null; className?: string }

/** Libellé, champ, aide ou erreur dessous. `group` : plusieurs contrôles sous un même libellé (un <label> n'en vise qu'un). */
export function FormField({ label, hideLabel, optional, hint, error, group, className, children }: FieldProps & { group?: boolean; children: React.ReactNode }) {
  const id = React.useId(), Tag = group ? "div" : "label";
  return (
    <Tag className={cn("flex min-w-0 flex-col gap-1.5", className)} {...(group ? { role: "group", "aria-labelledby": id } : {})}>
      <span id={id} className={cn("text-[14px] font-medium text-mk-text", hideLabel === true ? "sr-only" : hideLabel && "lg:sr-only")}>{label}{optional ? <span className="font-normal text-mk-sub"> (facultatif)</span> : null}</span>
      {children}
      {error ? <span role="alert" className="text-[13px] leading-snug text-mk-logout">{error}</span> : hint ? <span className="text-[13px] leading-snug text-mk-sub">{hint}</span> : null}
    </Tag>
  );
}
/** Un choix fait avec un bouton compte comme une saisie : la fenêtre ne se ferme plus d'un appui à côté (onTouch d'ActionForm). */
const touch = (from: Element | null) => from?.dispatchEvent(new Event("input", { bubbles: true }));
const bad = (error?: string | null) => (error ? "border-mk-danger focus:border-mk-danger focus:ring-mk-danger/20" : "");

type Native = Pick<React.InputHTMLAttributes<HTMLInputElement>, "placeholder" | "autoComplete" | "inputMode" | "maxLength" | "type" | "enterKeyHint" | "list" | "disabled" | "autoCapitalize">;
export function TextField({ value, onChange, label, hideLabel, optional, hint, error, className, ...native }: FieldProps & Native & { value: string; onChange: (value: string) => void }) {
  return <FormField {...{ label, hideLabel, optional, hint, error, className }}><Input value={value} aria-invalid={!!error || undefined} onChange={(e) => onChange(e.target.value)} className={cn(INPUT, bad(error))} {...native} /></FormField>;
}
export function NoteField({ value, onChange, label = "Note", hideLabel, optional = true, hint, error, className, placeholder, rows = 2, disabled }: Partial<FieldProps> & { value: string; onChange: (value: string) => void; placeholder?: string; rows?: number; disabled?: boolean }) {
  return <FormField {...{ label, hideLabel, optional, hint, error, className }}><Textarea rows={rows} value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={cn(INPUT, "h-auto min-h-[76px] py-3 lg:h-auto lg:py-2.5", bad(error))} /></FormField>;
}
/** Liste du système, avec sa flèche (celle de NativeSelect ne se dessine pas : son image a des espaces, qu'une classe ne peut pas porter). */
function Select({ className, ...props }: React.ComponentProps<typeof NativeSelect>) {
  return (
    <span className="relative block min-w-0">
      <NativeSelect className={cn(SELECT, "truncate bg-none", className)} {...props} />
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-mk-sub" aria-hidden />
    </span>
  );
}
/** Liste courte (catégorie, fréquence…) : la roue du système sur téléphone. `empty` : libellé du choix vide. */
export function SelectField<K extends string>({ value, onChange, options, empty, label, hideLabel, optional, hint, error, className, disabled }: FieldProps & { value: K | ""; onChange: (value: K | "") => void; options: readonly { value: K; label: string }[]; empty?: string; disabled?: boolean }) {
  return (
    <FormField {...{ label, hideLabel, optional, hint, error, className }}>
      <Select value={value} disabled={disabled} aria-invalid={!!error || undefined} onChange={(e) => onChange(e.target.value as K | "")} className={bad(error)}>
        {empty !== undefined ? <option value="">{empty}</option> : null}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </Select>
    </FormField>
  );
}

/** Deux ou trois choix côte à côte : « Paiement reçu / Remboursement », « Payée / À payer », « En une fois / En plusieurs fois », « HT / TTC ». */
export function SegmentField<K extends string>({ value, onChange, options, disabled, ...field }: FieldProps & { value: K; onChange: (value: K) => void; options: readonly { value: K; label: string }[]; disabled?: boolean }) {
  return (
    <FormField {...field} group>
      <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-[10px] bg-mk-chip p-1">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} disabled={disabled} onClick={(e) => { onChange(o.value); touch(e.currentTarget); }}
            className={cn("inline-flex min-h-10 min-w-0 items-center justify-center rounded-[8px] px-2 py-1.5 text-center text-[14px] font-medium leading-tight transition focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60 lg:min-h-8", value === o.value ? cn("bg-surface text-mk-strong", SHADOW) : "text-mk-sub hover:text-mk-strong")}>{o.label}</button>
        ))}
      </div>
    </FormField>
  );
}
/** Oui ou non : autoliquidation, dépense régulière… Toute la ligne s'actionne. */
export function SwitchField({ label, hint, value, onChange, disabled, className }: Pick<FieldProps, "label" | "hint" | "className"> & { value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  const row = React.useRef<HTMLLabelElement>(null);
  return (
    <label ref={row} className={cn("flex min-h-11 cursor-pointer items-center justify-between gap-4", className)}>
      <span className="min-w-0"><span className="block text-[14px] font-medium text-mk-text">{label}</span>{hint ? <span className="block text-[13px] leading-snug text-mk-sub">{hint}</span> : null}</span>
      <Switch checked={value} onCheckedChange={(v) => { onChange(v); touch(row.current); }} disabled={disabled} />
    </label>
  );
}

/**
 * Montant en euros : « 1234,5 », « 1234.50 », « 1 234,50 € » s'écrivent « 1 234,50 » en quittant le champ. Clavier à chiffres et
 * virgule sur téléphone. Une écriture illisible est signalée ici ; le serveur la refuserait de toute façon.
 */
export function AmountField({ value, onChange, label, hideLabel, optional, hint, error, className, placeholder = "0,00", disabled }: FieldProps & { value: string; onChange: (value: string) => void; placeholder?: string; disabled?: boolean }) {
  const [left, setLeft] = React.useState(false);
  const shown = error ?? (left && value.trim() && readAmount(value) === null ? UNREADABLE : null);
  return (
    <FormField {...{ label, hideLabel, optional, hint, className }} error={shown}>
      <span className="relative block">
        <Input inputMode="decimal" autoComplete="off" value={value} placeholder={placeholder} disabled={disabled} aria-invalid={!!shown || undefined}
          onFocus={(e) => e.target.select()} onChange={(e) => { setLeft(false); onChange(e.target.value); }}
          onBlur={() => { setLeft(true); const n = readAmount(value); if (n !== null && amountText(n) !== value) onChange(amountText(n)); }}
          className={cn(INPUT, "pr-9 tabular-nums", bad(shown))} />
        <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[15px] text-mk-sub" aria-hidden>€</span>
      </span>
    </FormField>
  );
}

/** Quantité d'une ligne : « 1 », « 1,5 ». `readQuantity` la lit pour un aperçu. */
export function QuantityField({ value, onChange, label = "Quantité", error, disabled, ...field }: Partial<FieldProps> & { value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const shown = error ?? (value.trim() && readQuantity(value) === null ? "Écris un nombre, par exemple 1 ou 1,5." : null);
  return <FormField label={label} error={shown} {...field}><Input inputMode="decimal" autoComplete="off" value={value} placeholder="1" disabled={disabled} aria-invalid={!!shown || undefined} onFocus={(e) => e.target.select()} onChange={(e) => onChange(e.target.value)} className={cn(INPUT, "tabular-nums", bad(shown))} /></FormField>;
}

/** Jour (AAAA-MM-JJ). `max={today}` interdit une date à venir dans le calendrier du système ; l'action revérifie. */
export function DateField({ value, onChange, min, max, label, hideLabel, optional, hint, error, className, disabled }: FieldProps & { value: string; onChange: (value: string) => void; min?: string; max?: string; disabled?: boolean }) {
  return (
    <FormField {...{ label, hideLabel, optional, hint, error, className }}>
      {/* min-w-0 et appearance-none : sur iPhone, un champ de date déborde de sa colonne et centre son texte. */}
      <Input type="date" value={value} min={min} max={max} disabled={disabled} aria-invalid={!!error || undefined} onChange={(e) => onChange(e.target.value)} className={cn(INPUT, "min-w-0 appearance-none text-left [&::-webkit-date-and-time-value]:text-left", bad(error))} />
    </FormField>
  );
}

const RATES = ["20", "10", "5,5", "2,1", "0"];
/** Taux de TVA, en texte (« 5,5 ») : les taux français, ou « Autre taux » qui ouvre une case. `readRate` le lit pour un aperçu. */
export function VatField({ value, onChange, label = "TVA", hideLabel, optional, hint, error, className, disabled }: Partial<FieldProps> & { value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const known = RATES.find((r) => readRate(r) === readRate(value)), [picked, setOther] = React.useState(false), other = picked || (value.trim() !== "" && !known);
  const shown = error ?? (other && value.trim() && readRate(value) === null ? "Le taux de TVA est entre 0 et 100 %." : null);
  return (
    <FormField {...{ label, hideLabel, optional, hint, className }} error={shown} group>
      {/* Dans une colonne étroite (ligne de facture sur téléphone), la case du taux passe dessous. */}
      <div className="@container"><div className={cn("grid gap-2", other && "@[190px]:grid-cols-[minmax(0,1fr)_88px]")}>
        <Select aria-label={label} disabled={disabled} value={other ? "autre" : known ?? ""} className={bad(shown)}
          onChange={(e) => { const v = e.target.value; setOther(v === "autre"); onChange(v === "autre" ? "" : v); }}>
          {!known && !other ? <option value="">Choisir…</option> : null}
          {RATES.map((r) => <option key={r} value={r}>{r} %</option>)}
          <option value="autre">Autre taux</option>
        </Select>
        {other ? (
          <span className="relative block">
            <Input inputMode="decimal" autoComplete="off" aria-label="Autre taux de TVA" value={value} placeholder="8,5" disabled={disabled} onChange={(e) => onChange(e.target.value)} onBlur={() => { const n = readRate(value); if (n !== null) onChange(rateText(n)); }} className={cn(INPUT, "pr-8 tabular-nums", bad(shown))} />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[15px] text-mk-sub" aria-hidden>%</span>
          </span>
        ) : null}
      </div></div>
    </FormField>
  );
}

const METHODS = Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value: value as PaymentMethod, label }));
/** Moyen de paiement. `optional` ajoute « Non précisé » (valeur ""). */
export function MethodField({ value, onChange, label = "Moyen de paiement", optional, ...rest }: Partial<FieldProps> & { value: PaymentMethod | ""; onChange: (value: PaymentMethod | "") => void; disabled?: boolean }) {
  return <SelectField label={label} value={value} onChange={onChange} options={METHODS} empty={optional ? "Non précisé" : value === "" ? "Choisir…" : undefined} {...rest} />;
}

/* ─── Choisir dans une longue liste ────────────────────────────────────── */

export interface PickItem { id: string; label: string; sub?: string; meta?: string }
/**
 * Choix avec recherche : client, vente, facture… La liste s'ouvre à la place du champ, dans la fenêtre, sans rien recouvrir : elle
 * reste au-dessus du clavier du téléphone. Flèches et Entrée au clavier. Les accents ne comptent pas. `none` : libellé du choix vide.
 */
export function PickField({ items, value, onChange, placeholder = "Choisir…", search = "Rechercher…", none, nothing = "Rien à choisir pour l'instant.", label, hideLabel, optional, hint, error, className, disabled }: FieldProps & {
  items: readonly PickItem[]; value: string | null; onChange: (id: string | null) => void; placeholder?: string; search?: string; none?: string; nothing?: string; disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false), [back, setBack] = React.useState(false), box = React.useRef<HTMLDivElement>(null);
  const chosen = items.find((i) => i.id === value) ?? null, many = items.length > 8;
  const pick = (id: string | null) => { setOpen(false); setBack(true); if (id !== value) { onChange(id); touch(box.current); } };
  // Au doigt, une liste courte s'ouvre sans clavier : on choisit directement. Elle reste en vue quand le clavier réduit la place.
  React.useEffect(() => {
    if (!open) return;
    if (many || window.matchMedia("(pointer: fine)").matches) box.current?.querySelector("input")?.focus({ preventScroll: true });
    const view = window.visualViewport, show = () => window.setTimeout(() => box.current?.scrollIntoView({ block: view && window.innerHeight - view.height > 80 ? "start" : "nearest" }), 60), t = show();
    view?.addEventListener("resize", show);
    return () => { window.clearTimeout(t); view?.removeEventListener("resize", show); };
  }, [open, many]);
  const leave = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!e.relatedTarget || e.currentTarget.contains(e.relatedTarget as Node)) return;
    // À la souris, on attend la fin du clic : fermer dès l'appui déplacerait le bouton visé sous le pointeur.
    const close = () => window.setTimeout(() => setOpen(false));
    if (document.querySelector(":active")) window.addEventListener("pointerup", close, { once: true }); else close();
  };
  const line = "flex min-h-12 cursor-pointer items-center gap-3 rounded-[8px] px-3 py-2 text-[15px] text-mk-strong data-[selected=true]:bg-mk-chip lg:min-h-10 lg:text-[14px]";
  return (
    <FormField {...{ label, hideLabel, optional, hint, error, className }} group>
      {open ? (
        <div ref={box} data-picker="" className="scroll-mb-24 scroll-mt-2" onBlur={leave}>
          <Command label={label} loop filter={(_, q, words) => (plain(q).split(/\s+/).every((w) => plain((words ?? []).join(" ")).includes(w)) ? 1 : 0)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); setBack(true); } }} className="overflow-hidden rounded-[10px] border border-accent bg-surface ring-2 ring-accent/20 lg:rounded-[8px]">
            <div className="relative border-b border-mk-line">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-mk-sub" aria-hidden />
              <Command.Input placeholder={search} className="h-12 w-full bg-transparent pl-10 pr-20 text-[16px] text-mk-strong outline-none placeholder:text-mk-sub lg:h-10 lg:text-[14px]" />
              <button type="button" onClick={() => { setOpen(false); setBack(true); }} className="absolute right-1 top-1/2 inline-flex h-10 -translate-y-1/2 items-center rounded-[8px] px-3 text-[14px] font-medium text-mk-sub hover:text-mk-strong">Fermer</button>
            </div>
            <Command.List className="max-h-[232px] overflow-y-auto overscroll-contain p-1.5">
              <Command.Empty className="px-3 py-6 text-center text-[14px] text-mk-sub">{items.length ? "Aucun résultat" : nothing}</Command.Empty>
              {none ? <Command.Item value="aucun" keywords={[none]} onSelect={() => pick(null)} className={cn(line, "text-mk-sub")}><span className="flex-1">{none}</span>{value === null ? <Check className="size-4 text-accent-2" aria-hidden /> : null}</Command.Item> : null}
              {items.map((i) => (
                <Command.Item key={i.id} value={`id:${i.id}`} keywords={[i.label, i.sub ?? "", i.meta ?? ""]} onSelect={() => pick(i.id)} className={line}>
                  <span className="min-w-0 flex-1"><span className="block font-medium leading-snug [overflow-wrap:anywhere]">{i.label}</span>{i.sub ? <span className="block text-[13px] leading-snug text-mk-sub">{i.sub}</span> : null}</span>
                  {i.meta ? <span className="shrink-0 text-[14px] text-mk-text tabular-nums">{i.meta}</span> : null}
                  {i.id === value ? <Check className="size-4 shrink-0 text-accent-2" aria-label="Choisi" /> : null}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </div>
      ) : (
        <button type="button" autoFocus={back} disabled={disabled} aria-haspopup="listbox" aria-expanded={false} aria-label={`${label} : ${chosen?.label ?? (value === null && none ? none : placeholder)}`} onClick={() => setOpen(true)}
          className={cn(INPUT, "flex h-auto min-h-12 w-full items-center gap-2 border bg-surface py-2 text-left transition focus:outline-none focus:ring-2 disabled:opacity-50 lg:h-auto lg:min-h-10 lg:py-1.5", bad(error))}>
          <span className="min-w-0 flex-1">
            <span className={cn("block leading-snug [overflow-wrap:anywhere]", !chosen && "text-mk-sub")}>{chosen?.label ?? (value === null && none ? none : placeholder)}</span>
            {chosen?.sub ? <span className="block text-[13px] leading-snug text-mk-sub">{chosen.sub}</span> : null}
          </span>
          {chosen?.meta ? <span className="shrink-0 text-[14px] text-mk-text tabular-nums">{chosen.meta}</span> : null}
          <ChevronsUpDown className="size-4 shrink-0 text-mk-sub" aria-hidden />
        </button>
      )}
    </FormField>
  );
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" });
/** Client de Studio, avec recherche. `none` : libellé de « sans client » s'il est permis. */
export function ClientField({ clients, label = "Client", ...rest }: Omit<React.ComponentProps<typeof PickField>, "items" | "label"> & { clients: readonly { id: string; name: string; contact_email?: string | null }[]; label?: string }) {
  const items = React.useMemo(() => [...clients].sort(byName).map((c) => ({ id: c.id, label: c.name, sub: c.contact_email ?? undefined })), [clients]);
  return <PickField label={label} items={items} placeholder="Choisir un client" search="Nom du client…" nothing="Aucun client dans Studio pour l'instant." {...rest} />;
}
export type PickableSale = Pick<Sale, "prospect_id" | "contact_name" | "company" | "email" | "client_name" | "client_id" | "amount_ht" | "signed_at">;
/** Vente signée, avec recherche. `clientId` : les ventes de ce client d'abord. Une vente déjà reliée à un autre client reste proposée, plus bas. */
export function SaleField({ sales, clientId, label = "Vente", ...rest }: Omit<React.ComponentProps<typeof PickField>, "items" | "label"> & { sales: readonly PickableSale[]; clientId?: string | null; label?: string }) {
  const items = React.useMemo(() => [...sales].sort((a, b) => Number(!!clientId && b.client_id === clientId) - Number(!!clientId && a.client_id === clientId) || b.signed_at.localeCompare(a.signed_at))
    .map((s) => ({ id: s.prospect_id, label: saleName(s), sub: `Signée le ${dateFr(s.signed_at)}`, meta: s.amount_ht === null ? "Montant à saisir" : `${euros(s.amount_ht)} HT` })), [sales, clientId]);
  return <PickField label={label} items={items} placeholder="Choisir une vente" search="Entreprise, contact…" nothing="Aucune vente signée pour l'instant." {...rest} />;
}
/** Facture à encaisser, avec recherche (numéro, client, montant). Voir `payable()`. */
export function InvoiceField({ invoices, label = "Facture", ...rest }: Omit<React.ComponentProps<typeof PickField>, "items" | "label"> & { invoices: readonly Payable[]; label?: string }) {
  const items = React.useMemo(() => invoices.map((i) => ({ id: i.id, label: i.client ? `${i.number} · ${i.client}` : i.number,
    sub: i.lateDays > 0 ? `En retard de ${plural(i.lateDays, "jour")}` : i.due > 0 ? `Échéance ${dateFr(i.due_date)}` : i.undetailed > 0 ? "Payée, sans détail" : i.refund > 0 ? "Trop-perçu à rembourser" : "Soldée", meta: euros(i.due || i.undetailed || i.refund) })), [invoices]);
  return <PickField label={label} items={items} placeholder="Choisir une facture" search="Numéro, client…" nothing="Aucune facture à encaisser." {...rest} />;
}
