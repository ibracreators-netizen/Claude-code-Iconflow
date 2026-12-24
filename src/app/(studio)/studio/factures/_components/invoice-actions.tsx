"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowUpRight, Ban, CheckCircle2, Copy, MoreHorizontal, PencilLine, Plus, Printer, Send, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { createInvoice, deleteInvoice, issueCheck, setInvoiceStatus } from "@/lib/actions/invoices";
import { useAction } from "@/lib/hooks/use-action";
import { pieceName, statusEvent, type PieceActions } from "@/lib/data/invoices";
import { INVOICE_TYPE, MONTHS_FR, type Client, type Invoice, type InvoiceStatus, type InvoiceType } from "@/lib/data/types";
import { addDays, dayOf } from "@/lib/finance/calc";
import { isProvisional } from "@/lib/finance/rules";
import { uid } from "@/lib/utils";

/** Champ plus haut sur téléphone, où l'on vise au doigt. */
export const TOUCH = "h-11 sm:h-9";

export function CreateInvoiceDialog({ clients, autoOpen, defaultClient, finance }: { finance?: boolean; clients: Pick<Client, "id" | "name" | "retainer">[]; autoOpen?: boolean; defaultClient?: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(!!autoOpen);
  const [type, setType] = React.useState<InvoiceType>("facture");
  const [client, setClient] = React.useState(defaultClient ?? clients[0]?.id ?? "");
  const [issue, setIssue] = React.useState(() => dayOf(new Date()));
  const [due, setDue] = React.useState(() => addDays(dayOf(new Date()), 30));
  const [prefill, setPrefill] = React.useState(true);
  const { exec, pending } = useAction();
  const close = (o: boolean) => { setOpen(o); if (!o && autoOpen) router.replace("/studio/factures"); };
  const submit = () => {
    const c = clients.find((x) => x.id === client);
    const month = MONTHS_FR[new Date(issue).getMonth()].toLowerCase();
    const lines = prefill && c && c.retainer > 0 ? [{ id: uid("il"), label: `Retainer · ${month}`, qty: 1, unit_price: c.retainer, vat_pct: 20 }] : [];
    exec(() => createInvoice({ type, client_id: client, issue_date: issue, due_date: type === "avoir" ? issue : due, lines }), { success: "Brouillon créé", refresh: false, onSuccess: (i) => router.push(`/studio/factures/${i.id}`) });
  };
  return (
    <>
      <Button className="h-11 sm:h-9" onClick={() => setOpen(true)}><Plus />Nouvelle facture</Button>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent title="Nouvelle pièce" description="Facture, devis ou avoir, créée en brouillon. Le numéro est attribué automatiquement.">
          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Type"><NativeSelect className={TOUCH} value={type} onChange={(e) => setType(e.target.value as InvoiceType)}>{(Object.keys(INVOICE_TYPE) as InvoiceType[]).map((t) => <option key={t} value={t}>{INVOICE_TYPE[t]}</option>)}</NativeSelect></Field>
              <Field label="Client" required><NativeSelect className={TOUCH} value={client} onChange={(e) => setClient(e.target.value)}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect></Field>
              <Field label="Date d'émission"><Input className={TOUCH} type="date" value={issue} onChange={(e) => setIssue(e.target.value)} /></Field>
              {type === "avoir" ? null : <Field label={type === "devis" ? "Valable jusqu'au" : "Échéance"}><Input className={TOUCH} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
            </div>
            {type === "avoir" && finance ? <p className="text-[13px] leading-relaxed text-fg-2">Un avoir créé ici n&apos;est déduit d&apos;aucune facture. Pour qu&apos;il le soit, ouvre la facture à corriger <a href={`/finance/factures${client ? `?client=${client}` : ""}`} className="font-medium text-accent-2 underline underline-offset-2">dans Finance</a> et fais l&apos;avoir depuis sa fiche.</p> : null}
            <label className="flex min-h-10 items-center gap-2 text-[13px]"><input type="checkbox" checked={prefill} onChange={(e) => setPrefill(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />Pré-remplir avec le retainer du client</label>
          </div>
          <DialogFooter><Button className="h-11 sm:h-9" variant="ghost" onClick={() => close(false)}>Annuler</Button><Button className="h-11 sm:h-9" loading={pending} disabled={!client || !issue || !due} onClick={submit}>Créer</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Une facture se paie, un devis s'accepte, un avoir se règle. */
export const ACTION_WORDS: Record<InvoiceType, { send: string; settle: string; back: string; cancel: string }> = {
  facture: { send: "Marquer envoyée", settle: "Marquer payée", back: "Remettre à encaisser", cancel: "Marquer annulée" },
  devis: { send: "Marquer envoyé", settle: "Marquer accepté", back: "Remettre en attente", cancel: "Marquer refusé" },
  avoir: { send: "Marquer émis", settle: "Marquer réglé", back: "Remettre en attente", cancel: "Marquer annulé" },
};
const he = (type: InvoiceType) => (type === "facture" ? { it: "Elle", got: "l'a déjà reçue" } : { it: "Il", got: "l'a déjà reçu" });
/** Comment corriger une pièce que le client a déjà : une facture par un avoir, le reste par une nouvelle pièce. */
export const otherwise = (type: InvoiceType) => (type === "facture" ? "fais un avoir" : "duplique-le et corrige la copie");

type Ask = "reopen" | "cancel" | "remove";
type Edit = Partial<Pick<Invoice, "lines" | "notes" | "issue_date" | "due_date">>;

/** Les gestes sur une pièce, communs au menu de la liste et à la fiche : mêmes mots, mêmes confirmations. `dialog` est à placer dans la page. */
export function usePiece(invoice: Invoice) {
  const router = useRouter();
  const { exec, pending } = useAction();
  const [ask, setAsk] = React.useState<Ask | null>(null);
  /** Ce que Finance fait aussi confirmer avant d'émettre (date avant la dernière pièce émise, ou à venir). */
  const [doubt, setDoubt] = React.useState<{ phrases: string[]; patch?: Edit } | null>(null);
  const { type, number } = invoice, { it, got } = he(type), numbered = !isProvisional(number);
  const write = (status: InvoiceStatus, patch?: Edit) =>
    exec(() => setInvoiceStatus(invoice.id, status, patch), { onSuccess: (i) => { toast.success(statusEvent({ status: invoice.status }, i)?.summary ?? "Pièce enregistrée"); } });
  const move = async (status: InvoiceStatus, patch?: Edit): Promise<{ ok: boolean }> => {
    if (invoice.status === "brouillon" && status === "envoyee") {
      const check = await exec(() => issueCheck(invoice.id, patch?.issue_date), { refresh: false });
      if (!check.ok) return check;
      if (check.data.length) { setDoubt({ phrases: check.data, patch }); return { ok: true }; }
    }
    return write(status, patch);
  };
  const text: Record<Ask, { title: string; description: string; confirmLabel: string; danger?: boolean; run: () => Promise<{ ok: boolean }> }> = {
    reopen: {
      title: `Repasser ${pieceName(invoice)} en brouillon ?`, confirmLabel: "Repasser en brouillon",
      description: `${it} garde son numéro et disparaît de l'espace de ton client le temps de la correction. Si ton client ${got}, ${otherwise(type)}.`,
      run: () => move("brouillon"),
    },
    cancel: {
      title: `Marquer ${pieceName(invoice)} comme ${type === "facture" ? "annulée" : "annulé"} ?`, confirmLabel: ACTION_WORDS[type].cancel, danger: true,
      description: `${it} garde son numéro et reste visible. On ne revient pas en arrière.${type === "facture" ? " Si ton client l'a déjà reçue, fais plutôt un avoir." : ""}`,
      run: () => move("annulee"),
    },
    remove: {
      title: "Supprimer ce brouillon ?", confirmLabel: "Supprimer", danger: true,
      description: numbered ? `Il porte déjà le numéro ${number} : le supprimer peut laisser un trou dans ta numérotation. Pour l'éviter, corrige-le et envoie-le.` : "Il est effacé définitivement.",
      run: () => exec(() => deleteInvoice(invoice.id), { success: "Brouillon supprimé", onSuccess: () => router.push("/studio/factures") }),
    },
  };
  const t = ask ? text[ask] : null;
  const dialog = <>
    <ConfirmDialog open={!!doubt} onOpenChange={(o) => { if (!o) setDoubt(null); }} title="Vérifie la date d'émission" loading={pending} confirmLabel={type === "avoir" ? "Émettre quand même" : "Envoyer quand même"}
      description={doubt ? `${doubt.phrases.join(" ")} Tu peux annuler et changer la date, ou continuer.` : undefined} onConfirm={async () => { if ((await write("envoyee", doubt?.patch)).ok) setDoubt(null); }} />
    <ConfirmDialog open={!!t} onOpenChange={(o) => { if (!o) setAsk(null); }} title={t?.title ?? ""} description={t?.description} confirmLabel={t?.confirmLabel} danger={t?.danger} loading={pending} onConfirm={async () => { if ((await t?.run())?.ok) setAsk(null); }} />
  </>;
  return { move, setAsk, dialog, pending, exec, router };
}

const ITEM = "min-h-10 sm:min-h-0"; // cible assez haute au doigt

export function InvoiceMenu({ invoice, can, finance }: { invoice: Invoice; can: PieceActions; finance?: boolean }) {
  const { move, setAsk, dialog, exec, router } = usePiece(invoice), words = ACTION_WORDS[invoice.type], { back } = can;
  // Finance est une autre application : un vrai chargement de page.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  const toFinance = () => window.location.assign(`/finance/factures/${invoice.id}`);
  const dup = () => exec(() => createInvoice({ type: invoice.type, client_id: invoice.client_id, lines: invoice.lines.map((l) => ({ ...l, id: uid("il") })), notes: invoice.notes }), { success: "Pièce dupliquée en brouillon", refresh: false, onSuccess: (i) => router.push(`/studio/factures/${i.id}`) });
  return (
    <>
      <Dropdown>
        <DropdownTrigger asChild><Button variant="ghost" size="icon-sm" className="size-10 sm:size-8" aria-label={`Actions : ${pieceName(invoice)}`}><MoreHorizontal /></Button></DropdownTrigger>
        <DropdownContent className="min-w-[210px]">
          {can.edit ? <DropdownItem className={ITEM} onSelect={() => move("envoyee")}><Send />{words.send}</DropdownItem> : null}
          {can.settle ? <DropdownItem className={ITEM} onSelect={() => move("payee")}><CheckCircle2 />{words.settle}</DropdownItem> : null}
          {can.cancel && invoice.type === "devis" ? <DropdownItem className={ITEM} onSelect={() => move("annulee")}><Ban />{words.cancel}</DropdownItem> : null}
          {back ? <DropdownItem className={ITEM} onSelect={() => move(back)}><Undo2 />{back === "brouillon" ? "Reprendre le brouillon" : words.back}</DropdownItem> : null}
          {can.reopen ? <DropdownItem className={ITEM} onSelect={() => setAsk("reopen")}><PencilLine />Repasser en brouillon</DropdownItem> : null}
          <DropdownItem className={ITEM} onSelect={() => window.open(`/print/factures/${invoice.id}`, "_blank")}><Printer />Aperçu PDF</DropdownItem>
          {finance ? <DropdownItem className={ITEM} onSelect={toFinance}><ArrowUpRight />Ouvrir dans Finance</DropdownItem> : null}
          <DropdownItem className={ITEM} onSelect={dup}><Copy />Dupliquer</DropdownItem>
          {can.remove || (can.cancel && invoice.type !== "devis") ? <DropdownSeparator /> : null}
          {can.remove ? <DropdownItem className={ITEM} danger onSelect={() => setAsk("remove")}><Trash2 />Supprimer le brouillon</DropdownItem> : null}
          {can.cancel && invoice.type !== "devis" ? <DropdownItem className={ITEM} danger onSelect={() => setAsk("cancel")}><Ban />{words.cancel}</DropdownItem> : null}
        </DropdownContent>
      </Dropdown>
      {dialog}
    </>
  );
}
