"use client";
import * as React from "react";
import { ChevronRight, Plus } from "lucide-react";
import { AmountField, DateField, SelectField, TextField } from "@/app/(finance)/finance/_components/fields";
import { ActionForm } from "@/app/(finance)/finance/_components/action-form";
import { FormSheet } from "@/app/(finance)/finance/_components/sheet";
import { useFinanceAction } from "@/app/(finance)/finance/_components/use-action";
import { amountText } from "@/app/(finance)/finance/_lib/amount";
import { BTN_GHOST, BTN_LIGHT, CARD } from "@/components/marketing/kit";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { InfoTip } from "@/components/shared/info-tip";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions/result";
import { closeAccount, deleteAccount, saveAccount, saveCockpitPrefs, saveMeasure } from "@/lib/actions/cockpit";
import { ACCOUNT_KINDS, type AccountKind, type CockpitView } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { AGENCY_NOTE, BankAccount } from "./bank";
import { kindName, since, type AccountRow } from "./balances";
import { fieldText, valueText } from "./format";

const KINDS = (Object.keys(ACCOUNT_KINDS) as AccountKind[]).map((value) => ({ value, label: ACCOUNT_KINDS[value] }));
const GROUPS: { title: string; note?: string; kinds: AccountKind[] }[] = [
  { title: "Disponible tout de suite", kinds: ["courant", "epargne"] }, { title: "Placé et possédé", kinds: ["placement", "crypto", "immobilier", "autre"] },
  { title: "Ce que tu dois", kinds: ["dette"] }, { title: "Compte de l'agence", note: AGENCY_NOTE, kinds: ["pro"] },
];

/** Les comptes, par famille. Un compte se touche pour changer son nom, son solde, le fermer ou l'effacer. `bank` : le compte de l'agence relié à Finance, lui, se lit tout seul. */
export function AccountList({ rows, today, bank }: { rows: AccountRow[]; today: string; bank?: CockpitView["bank"] }) {
  const [edit, setEdit] = React.useState<AccountRow | "new" | null>(null), open = rows.filter((r) => !r.account.closed_on), closed = rows.filter((r) => r.account.closed_on);
  const line = (r: AccountRow) => (
    <li key={r.account.id}>
      <button type="button" aria-haspopup="dialog" onClick={() => setEdit(r)} className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-mk-chip/70 active:bg-mk-chip">
        <span className="min-w-0 flex-1"><span className="block text-[16px] font-medium leading-5 text-mk-strong [overflow-wrap:anywhere]">{r.account.name}</span><span className="block text-[13px] leading-5 text-mk-sub">{r.replaced && !r.account.closed_on ? "Remplacé par le compte relié, plus compté" : `${kindName(r.account.kind)}. ${r.account.closed_on ? "Fermé" : since(r.day)}`}</span></span>
        <span className={cn("shrink-0 whitespace-nowrap text-[17px] font-semibold tabular-nums", r.replaced ? "text-mk-sub" : "text-mk-strong")}>{r.account.kind === "dette" && r.amount ? "− " : ""}{valueText(r.amount, "eur")}</span>
        <ChevronRight className="size-5 shrink-0 text-mk-icon" aria-hidden />
      </button>
    </li>
  );
  return (
    <div className="space-y-6">
      {GROUPS.map((g) => { const list = open.filter((r) => g.kinds.includes(r.account.kind)), linked = g.kinds.includes("pro") ? bank : null; return list.length || linked ? (
        <section key={g.title}><h2 className="mb-2 flex items-center gap-2 text-[16px] font-semibold text-mk-strong">{g.title}{g.note ? <InfoTip label={g.note} /> : null}</h2><ul className={cn(CARD, "divide-y divide-mk-line overflow-hidden")}>{linked ? <li><BankAccount bank={linked} /></li> : null}{list.map(line)}</ul></section>
      ) : null; })}
      <Button type="button" variant="outline" className={cn(BTN_LIGHT, "h-11 max-sm:w-full")} onClick={() => setEdit("new")}><Plus />Ajouter un compte</Button>
      {closed.length ? <details><summary className="inline-flex min-h-10 items-center text-[14px] font-medium text-mk-sub">{closed.length > 1 ? `${closed.length} comptes fermés` : "1 compte fermé"}</summary><ul className={cn(CARD, "mt-1 divide-y divide-mk-line overflow-hidden")}>{closed.map(line)}</ul></details> : null}
      {edit ? <AccountSheet key={edit === "new" ? "new" : edit.account.id} row={edit === "new" ? null : edit} today={today} close={() => setEdit(null)} /> : null}
    </div>
  );
}

function AccountSheet({ row, today, close }: { row: AccountRow | null; today: string; close: () => void }) {
  const a = useFinanceAction(), [name, setName] = React.useState(row?.account.name ?? ""), [kind, setKind] = React.useState<AccountKind | "">(row?.account.kind ?? "courant"), was = amountText(row?.amount), [amount, setAmount] = React.useState(was), [day, setDay] = React.useState(today), [ask, setAsk] = React.useState(false);
  const id = row?.account.id ?? a.id, closed = row?.account.closed_on ?? null;
  return (
    <>
      <FormSheet open onOpenChange={(o) => { if (!o) close(); }} title={row ? "Modifier le compte" : "Ajouter un compte"} action={a} submitLabel="Enregistrer" disabled={!name.trim() || !kind}
        // Le solde ne part que s'il a changé : ouvrir la fiche pour corriger un nom ne date pas un vieux solde d'aujourd'hui.
        onSubmit={() => a.run(() => saveAccount({ id, name: name.trim(), kind: kind as AccountKind, ...(amount.trim() && (amount !== was || day !== today) ? { amount, day } : {}) }), { success: row ? "Compte modifié" : "Compte ajouté", refresh: true, onDone: close })}>
        <TextField label="Nom" value={name} onChange={setName} placeholder="Ex. Compte courant, Livret A, PEA" maxLength={80} />
        <SelectField label="Type" value={kind} onChange={setKind} options={KINDS} />
        <div className="grid grid-cols-2 gap-3">
          <AmountField label={kind === "dette" ? "Reste à rembourser" : "Solde"} value={amount} onChange={setAmount} />
          <DateField label="À la date du" value={day} max={today} onChange={setDay} />
        </div>
        {row ? (
          <div className="flex flex-wrap items-center gap-x-1 border-t border-mk-line pt-2">
            <Button type="button" variant="ghost" className={cn(BTN_GHOST, "-ml-3")} disabled={a.pending} onClick={() => a.run(() => closeAccount({ id, closed_on: closed ? null : today }), { success: closed ? "Compte rouvert" : "Compte fermé", refresh: true, onDone: close })}>{closed ? "Rouvrir ce compte" : "Fermer ce compte"}</Button>
            <InfoTip label="Un compte fermé ne compte plus à partir d'aujourd'hui. Il reste dans ta courbe d'avant." />
            <Button type="button" variant="ghost" className={cn(BTN_GHOST, "ml-auto -mr-3 text-mk-logout hover:text-mk-logout")} disabled={a.pending} onClick={() => setAsk(true)}>Effacer</Button>
          </div>
        ) : null}
      </FormSheet>
      <ConfirmDialog open={ask} onOpenChange={setAsk} title={`Effacer « ${name} » ?`} description="Le compte et tous ses soldes disparaissent, ta courbe change. Pour garder l'historique, ferme-le plutôt." confirmLabel="Effacer" danger loading={a.pending}
        onConfirm={() => { setAsk(false); a.run(() => deleteAccount({ id }), { success: "Compte effacé", refresh: true, onDone: close }); }} />
    </>
  );
}

const START: { name: string; kind: AccountKind; hint: string }[] = [
  { name: "Compte courant", kind: "courant", hint: "Ton compte de tous les jours" }, { name: "Épargne", kind: "epargne", hint: "Livret A, LDD…" }, { name: "Placements", kind: "placement", hint: "PEA, assurance-vie…" },
  { name: "Crypto", kind: "crypto", hint: "Sa valeur aujourd'hui" }, { name: "Crédit", kind: "dette", hint: "Ce qu'il te reste à rembourser" }, { name: "Compte de l'agence", kind: "pro", hint: "Pour la trésorerie, pas pour ta fortune" },
];
/** Premier passage : les comptes les plus courants, déjà nommés. Il ne reste qu'à taper les montants qu'on a. `linked` : le compte de l'agence se lit déjà tout seul. */
export function StarterAccounts({ linked = false }: { linked?: boolean }) {
  const a = useFinanceAction(), [text, setText] = React.useState<string[]>(START.map(() => "")), ids = React.useRef<string[]>([]);
  const filled = START.map((s, i) => ({ ...s, i, amount: text[i] })).filter((s) => s.amount.trim());
  // Un identifiant par ligne, gardé d'un essai à l'autre : une coupure au milieu ne crée rien en double.
  const send = async (): Promise<ActionResult<{ count: number }>> => {
    if (!ids.current.length) ids.current = START.map(() => crypto.randomUUID());
    for (const s of filled) { const r = await saveAccount({ id: ids.current[s.i], name: s.name, kind: s.kind, amount: s.amount }); if (!r.ok) return { ok: false, error: filled.length > 1 ? `${s.name} : ${r.error}` : r.error }; }
    return { ok: true, data: { count: filled.length } };
  };
  return (
    <section className={cn(CARD, "p-5 lg:p-6")}>
      <h2 className="text-[19px] font-semibold tracking-[-0.01em] text-mk-strong">Combien as-tu, là, aujourd&apos;hui ?</h2>
      <p className="mt-1 text-[15px] leading-relaxed text-mk-text">Remplis seulement ce que tu as. Tu pourras renommer et ajouter le reste après.</p>
      <ActionForm action={a} className="mt-3" submitLabel="Voir ma fortune" disabled={!filled.length} onSubmit={() => a.run(send, { success: ({ count }) => (count > 1 ? `${count} comptes ajoutés` : "Compte ajouté"), refresh: true })}>
        <ul className="divide-y divide-mk-line">
          {START.map((s, i) => linked && s.kind === "pro" ? null : (
            <li key={s.name} className="grid grid-cols-[minmax(0,1fr)_148px] items-center gap-3 py-2.5">
              <span className="min-w-0"><span className="block text-[16px] font-medium leading-5 text-mk-strong">{s.name}</span><span className="block text-[13px] leading-[18px] text-mk-sub">{s.hint}</span></span>
              <AmountField label={s.name} hideLabel value={text[i]} onChange={(v) => setText((t) => t.map((x, k) => (k === i ? v : x)))} placeholder="" />
            </li>
          ))}
        </ul>
      </ActionForm>
    </section>
  );
}

/** Ce qu'Ibra s'est versé : une date, un montant. */
export function PaidToMe({ today }: { today: string }) {
  const a = useFinanceAction(), [amount, setAmount] = React.useState(""), [day, setDay] = React.useState(today);
  return (
    <ActionForm action={a} submitLabel="Noter ce versement" disabled={!amount.trim()} onSubmit={() => a.run(() => saveMeasure({ key: "verse", day, value: amount }), { success: "Versement noté", refresh: true, onDone: () => setAmount("") })}>
      <div className="grid grid-cols-2 gap-3"><AmountField label="Montant reçu" value={amount} onChange={setAmount} /><DateField label="Reçu le" value={day} max={today} onChange={setDay} /></div>
      <p className="-mt-1 text-[13.5px] leading-snug text-mk-sub">Un montant par jour. Tu t&apos;es trompé ? Note le bon, à la même date : il remplace l&apos;autre.</p>
    </ActionForm>
  );
}
/** Dépenses de la vie courante, par mois : elles donnent les mois de liberté. */
export function MonthlySpend({ value }: { value: number | null }) {
  const a = useFinanceAction(), first = amountText(value), [text, setText] = React.useState(first);
  return (
    <ActionForm action={a} submitLabel="Enregistrer" disabled={text === first || text === fieldText(value)} onSubmit={() => a.run(() => saveCockpitPrefs({ monthly_spend: text.trim() || null }), { success: "C'est enregistré", refresh: true })}>
      <AmountField label="Tes dépenses perso par mois" value={text} onChange={setText} hint="Loyer, courses, abonnements, sorties. Un ordre de grandeur suffit." />
    </ActionForm>
  );
}
