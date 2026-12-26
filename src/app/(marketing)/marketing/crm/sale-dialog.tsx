"use client";
import * as React from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toastSaved } from "@/components/marketing/studio-notice";
import { useAction } from "@/lib/hooks/use-action";
import type { ActionResult } from "@/lib/actions/result";
import { signProspectAction, updateProspectAction } from "@/lib/actions/marketing-crm";
import { asksLostAndSigned, LOST_AND_SIGNED, type ProspectPatch } from "@/lib/marketing/crm";
import type { StudioNotice } from "@/lib/marketing/studio-client";
import type { Contact, Prospect, Stage } from "@/lib/marketing/types";
import { cn } from "@/lib/utils";
import { BTN_PRIMARY, BTN_SECONDARY, INPUT } from "./[id]/fiche-ui";

/*
 * Tout changement d'étape ou d'issue d'UN prospect passe par ici : kanban, téléphone, liste et fiche. S'il signe la vente
 * sans dire son montant, la fenêtre « Vente signée » s'ouvre avant d'enregistrer. Les actions groupées ne l'ouvrent pas.
 */

/** « 4 000 », « 4000,50 » → nombre ; vide → null ; illisible → undefined. */
export const parseAmount = (s: string): number | null | undefined => { const t = s.replace(/[\s €]/g, "").replace(",", "."); if (!t) return null; const n = Number(t); return Number.isFinite(n) && n >= 0 ? n : undefined; };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/** Ce changement signe-t-il la vente sans que son montant soit connu ? */
export function signsWithoutAmount(p: Pick<Prospect, "stage_id" | "outcome" | "signed_amount">, patch: ProspectPatch, stages: Stage[]): boolean {
  if ((patch.signed_amount !== undefined ? patch.signed_amount : p.signed_amount) != null) return false;
  const won = (id: string | null | undefined) => stages.some((s) => s.id === id && s.kind === "gagne");
  return (won(patch.stage_id) && !won(p.stage_id)) || (patch.outcome === "signe" && p.outcome !== "signe");
}

export interface ProspectChange {
  prospect: Prospect;
  contact: Contact | null;
  patch: ProspectPatch;
  /** Message une fois enregistré. Une vente passée par la fenêtre dit « Vente signée. ». */
  done: string;
  onSaved?: () => void;
  /** Rien n'est enregistré : refusé par le serveur, ou fenêtre fermée. */
  onBack?: () => void;
}
/** Un changement en cours : `ask`, il attend la fenêtre de vente ; `saving`, il part au serveur. */
interface Job { change: ProspectChange; ask: boolean; saving: boolean }
/**
 * Sur une connexion lente, plusieurs changements sont en cours à la fois : chacun a son propre état, et finir l'un ne
 * ferme ni ne bloque la fenêtre de vente d'un autre. `busy` : les prospects concernés (leur carte garde sa nouvelle place).
 */
export function useProspectChange(stages: Stage[], opts: { refresh?: boolean } = {}) {
  const { exec } = useAction();
  const [jobs, setJobs] = React.useState<Job[]>([]);
  const busy = React.useMemo(() => new Set(jobs.map((j) => j.change.prospect.id)), [jobs]);
  const leave = (c: ProspectChange) => setJobs((all) => all.filter((j) => j.change !== c));
  const setSaving = (c: ProspectChange, saving: boolean) => setJobs((all) => all.map((j) => (j.change === c ? { ...j, saving } : j)));
  const write = async (c: ProspectChange, done: string, action: () => Promise<ActionResult<{ studio: StudioNotice | null }>>) => {
    setSaving(c, true);
    try { return (await exec(action, { refresh: opts.refresh, onSuccess: (r) => { toastSaved(done, r.studio); leave(c); c.onSaved?.(); } })).ok; }
    finally { setSaving(c, false); }
  };
  const change = (c: ProspectChange) => {
    // « Perdu » et « Signé » ensemble : refusé tout de suite, sans ouvrir la fenêtre de vente. La saisie reste en place.
    if (asksLostAndSigned(c.patch, stages)) { toast.error(LOST_AND_SIGNED); c.onBack?.(); return; }
    const ask = signsWithoutAmount(c.prospect, c.patch, stages);
    setJobs((all) => [...all, { change: c, ask, saving: false }]);
    if (!ask) void write(c, c.done, () => updateProspectAction(c.prospect.id, c.patch)).then((ok) => { if (!ok) { leave(c); c.onBack?.(); } });
  };
  // Une seule fenêtre à la fois : la vente suivante attend son tour.
  const asked = jobs.find((j) => j.ask), sale = asked?.change;
  const dialog = asked && sale ? (
    <SaleDialog key={sale.prospect.id} sale={sale} pending={asked.saving}
      onSave={(v) => void write(sale, "Vente signée.", () => signProspectAction(sale.prospect.id, sale.patch, v))}
      onLater={() => void write(sale, "Vente signée.", () => updateProspectAction(sale.prospect.id, sale.patch))}
      onClose={() => { leave(sale); toast.info("Rien n'a été enregistré."); sale.onBack?.(); }} />
  ) : null;
  return { change, pending: jobs.some((j) => j.saving), busy, dialog };
}

function SaleDialog({ sale, pending, onSave, onLater, onClose }: { sale: ProspectChange; pending: boolean; onSave: (v: { amount: number | null; company?: string; email?: string }) => void; onLater: () => void; onClose: () => void }) {
  const { prospect: p, contact, patch } = sale, id = React.useId(), first = React.useRef<HTMLInputElement>(null);
  const value = patch.value ?? p.value;
  const [f, setF] = React.useState({ amount: value ? String(value).replace(".", ",") : "", company: "", email: "" });
  const nameless = !contact?.company && !contact?.name && !p.name, mailless = !contact?.email && !p.email;
  const amount = parseAmount(f.amount), email = f.email.trim(), badEmail = !!email && !EMAIL_RE.test(email);
  const empty = amount === null && !f.company.trim() && !email;
  const who = p.title?.trim() || contact?.name || p.name || contact?.company || contact?.email || p.email || undefined;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((v) => ({ ...v, [k]: e.target.value }));
  const submit = (e: React.FormEvent) => { e.preventDefault(); if (pending || amount === undefined || badEmail || empty) return; onSave({ amount, company: f.company.trim() || undefined, email: email || undefined }); };
  /** Le curseur va droit au montant, prêt à être remplacé. Redit juste après : un glisser-déposer qui se termine efface la sélection. */
  const toAmount = (e: Event) => {
    e.preventDefault(); const el = first.current, start = el?.value; el?.focus();
    window.setTimeout(() => { if (el && document.activeElement === el && el.value === start) el.select(); }, 80);
  };
  const label = "mb-1.5 block text-[14px] font-medium text-mk-text", wrong = "mt-1.5 text-[13px] text-mk-danger", bad = "border-mk-danger focus:border-mk-danger focus:ring-mk-danger/20";
  const big = "h-12 text-[16px] lg:h-10 lg:text-[14px]";
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !pending) onClose(); }}>
      {/* Toucher à côté ne ferme pas : une vente ne se perd pas sur un geste involontaire. */}
      <DialogContent title="Vente signée" description={who} onPointerDownOutside={(e) => e.preventDefault()} onOpenAutoFocus={toAmount}
        className="max-w-md max-lg:inset-x-0 max-lg:bottom-0 max-lg:left-0 max-lg:top-auto max-lg:w-full max-lg:max-w-none max-lg:translate-x-0 max-lg:translate-y-0 max-lg:rounded-b-none max-lg:rounded-t-2xl max-lg:pb-[env(safe-area-inset-bottom)]">
        <form onSubmit={submit} noValidate className="space-y-4">
          <div>
            <label htmlFor={`${id}-montant`} className={label}>Montant signé HT</label>
            <span className="relative block">
              <input ref={first} id={`${id}-montant`} onFocus={(e) => e.target.select()} inputMode="decimal" autoComplete="off" value={f.amount} onChange={set("amount")} maxLength={16} placeholder="Ex. 4000" aria-invalid={amount === undefined || undefined} className={cn(INPUT, "pr-9 tabular", amount === undefined && bad)} />
              <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[15px] text-mk-sub" aria-hidden>€</span>
            </span>
            {amount === undefined ? <p className={wrong}>Écris un montant, par exemple 4000.</p> : null}
          </div>
          {nameless ? <div><label htmlFor={`${id}-nom`} className={label}>Entreprise ou nom</label><input id={`${id}-nom`} value={f.company} onChange={set("company")} maxLength={120} autoComplete="off" className={INPUT} /></div> : null}
          {mailless ? (
            <div>
              <label htmlFor={`${id}-email`} className={label}>E-mail</label>
              <input id={`${id}-email`} type="email" inputMode="email" value={f.email} onChange={set("email")} maxLength={254} autoComplete="off" placeholder="nom@exemple.fr" aria-invalid={badEmail || undefined} className={cn(INPUT, badEmail && bad)} />
              {badEmail ? <p className={wrong}>Cet e-mail n&apos;est pas valide.</p> : null}
            </div>
          ) : null}
          <div className="flex gap-2 pt-1 lg:justify-end">
            <button type="button" onClick={onLater} disabled={pending} title="La vente est enregistrée sans son montant" className={cn(BTN_SECONDARY, big, "max-lg:flex-1")}>Plus tard</button>
            <button type="submit" disabled={pending || amount === undefined || badEmail || empty} className={cn(BTN_PRIMARY, big, "max-lg:flex-1")}>{pending ? <Loader2 className="animate-spin" /> : null}Enregistrer</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
