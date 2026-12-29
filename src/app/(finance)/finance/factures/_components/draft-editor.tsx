"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Eye, Plus, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { deleteDraft, duplicateInvoice, saveDraft } from "@/lib/actions/finance";
import type { ActionResult } from "@/lib/actions/result";
import { joinNote, type SavedLink } from "@/lib/finance/paylink";
import { MkHeaderActions } from "@/components/marketing/chrome";
import { BTN, BTN_ICON, BTN_LIGHT, CARD, INPUT, Notice } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ActionButton } from "../../_components/action-button";
import { ActionMessage, FORM_BTN, FORM_BTN_LIGHT } from "../../_components/action-form";
import { AmountField, ClientField, DateField, FormField, NoteField, QuantityField, SaleField, VatField, type PickableSale } from "../../_components/fields";
import { useFinanceAction } from "../../_components/use-action";
import { rateText } from "../../_lib/amount";
import { euros, NONE, rate } from "../../_lib/format";
import { blankRow, draftOf, draftPayload, draftTotals, printOf, rowHt, type Draft, type Row, type SavedPiece } from "../_lib/draft";
import { IssueSheet, type IssueInfo } from "./issue-sheet";
import { PayLinkField } from "./pay-link-field";

interface Saved { updated_at: string; warnings: string[] }
const keyOf = (id: string) => `iconflow-brouillon:${id}`;

/**
 * Brouillon modifiable. La saisie ne se perd pas :
 *  - elle est gardée dans l'onglet à chaque frappe, et reprise si on revient sur la fiche sans avoir enregistré ;
 *  - si la fiche change ailleurs (autre onglet, autre personne), on le dit et on laisse choisir ; rien n'est écrasé en silence.
 * `base` : la dernière version enregistrée que cette saisie connaît. `rates` : taux de TVA proposé par client.
 */
export function DraftEditor({ piece, clients, sales, rates, issue, removable, pay }: {
  piece: SavedPiece; clients: { id: string; name: string; contact_email: string | null }[] | null; sales: PickableSale[] | null;
  rates: { base: number; byClient: Record<string, number> }; issue: Omit<IssueInfo, "ttc" | "client" | "delay"> & { delay: number }; removable: boolean;
  /** Paiement par lien : attendu sur chaque facture (`expected`), avec les liens enregistrés dans Marketing. */
  pay: { expected: boolean; links: SavedLink[] };
}) {
  const router = useRouter(), a = useFinanceAction(), vatFor = (client: string) => rateText(rates.byClient[client] ?? rates.base);
  const stored = () => { const d = draftOf(piece, vatFor(piece.client_id)); return { d, at: piece.updated_at, print: printOf(d) }; };
  const [draft, setDraft] = React.useState<Draft>(() => stored().d), [base, setBase] = React.useState(() => { const s = stored(); return { at: s.at, print: s.print }; });
  const [seen, setSeen] = React.useState(piece.updated_at), [conflict, setConflict] = React.useState(false), [back, setBack] = React.useState(false), [warnings, setWarnings] = React.useState<string[]>([]), [issuing, setIssuing] = React.useState(false);
  const print = printOf(draft), dirty = print !== base.print, credit = piece.type === "avoir", bill = piece.type === "facture", totals = draftTotals(draft.rows), busy = a.pending;

  // La page vient d'être relue. Notre propre enregistrement, ou une saisie intacte : on suit. Sinon, quelqu'un d'autre a changé la fiche.
  if (piece.updated_at !== seen) {
    setSeen(piece.updated_at);
    const s = stored();
    if (piece.updated_at !== base.at) {
      if (!dirty || print === s.print) { setDraft(s.d); setBase({ at: s.at, print: s.print }); setConflict(false); }
      else if (s.print === base.print) setBase({ at: s.at, print: s.print });
      else setConflict(true);
    }
  }
  const takeStored = () => { const s = stored(); setDraft(s.d); setBase({ at: s.at, print: s.print }); setConflict(false); setBack(false); a.clear(); };
  const keepMine = () => { const s = stored(); setBase({ at: s.at, print: s.print }); setConflict(false); a.clear(); };

  // Saisie laissée en plan (retour arrière, page rechargée) : on la reprend, une seule fois, à l'ouverture.
  const opened = React.useRef(false);
  React.useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    try {
      const kept = JSON.parse(sessionStorage.getItem(keyOf(piece.id)) ?? "null") as { at: string; draft: Draft } | null;
      if (!kept?.draft?.rows || printOf({ ...kept.draft, link: kept.draft.link ?? "" }) === base.print) return;
      React.startTransition(() => { setDraft({ ...kept.draft, link: kept.draft.link ?? "" }); if (kept.at === piece.updated_at) setBack(true); else setConflict(true); });
    } catch { /* stockage fermé (navigation privée) : on s'en passe */ }
  }, [piece.id, piece.updated_at, base.print]);
  React.useEffect(() => {
    if (!opened.current) return;
    const t = window.setTimeout(() => { try { if (dirty) sessionStorage.setItem(keyOf(piece.id), JSON.stringify({ at: base.at, draft })); else sessionStorage.removeItem(keyOf(piece.id)); } catch { /* idem */ } }, 150);
    return () => window.clearTimeout(t);
  }, [dirty, draft, base.at, piece.id]);
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  // Retour sur cet onglet : la fiche a pu changer dans un autre.
  React.useEffect(() => {
    const look = () => { if (document.visibilityState === "visible") router.refresh(); };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [router]);
  const forget = () => { try { sessionStorage.removeItem(keyOf(piece.id)); } catch { /* idem */ } };

  const set = (patch: Partial<Draft>) => { setDraft((d) => ({ ...d, ...patch })); if (a.error) a.clear(); };
  const setRow = (id: string, patch: Partial<Row>) => set({ rows: draft.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const move = (n: number, by: number) => { const rows = [...draft.rows]; [rows[n], rows[n + by]] = [rows[n + by], rows[n]]; set({ rows }); };
  const add = (minus = false) => set({ rows: [...draft.rows, blankRow(crypto.randomUUID(), draft.rows.at(-1)?.vat || vatFor(draft.client_id), minus)] });
  const remove = (n: number) => {
    const row = draft.rows[n], rows = draft.rows.filter((_, k) => k !== n);
    set({ rows: rows.length ? rows : [blankRow(crypto.randomUUID(), row.vat)] });
    if (row.label.trim() || row.price.trim()) toast("Ligne retirée", { action: { label: "Annuler", onClick: () => setDraft((d) => ({ ...d, rows: [...d.rows.slice(0, n), row, ...d.rows.slice(n)] })) } });
  };

  /** Enregistre si besoin et rend la version de la fiche. Une version dépassée fait relire la page : l'encadré de choix apparaît. */
  const save = async (): Promise<ActionResult<Saved>> => {
    if (conflict) return { ok: false, error: "Cette fiche a changé ailleurs : choisis d'abord quelle version garder." };
    if (!dirty) return { ok: true, data: { updated_at: base.at, warnings: [] } };
    const p = draftPayload(draft);
    if (p.error !== null) return { ok: false, error: p.error };
    const r = await saveDraft({ id: piece.id, updated_at: base.at, issue_date: draft.issue_date, due_date: credit ? draft.issue_date : draft.due_date, notes: bill ? joinNote(draft.notes, draft.link) : draft.notes, lines: p.lines, ...(credit ? {} : { ...(clients ? { client_id: draft.client_id } : {}), ...(sales ? { prospect_id: draft.prospect_id } : {}) }) });
    if (!r.ok) { router.refresh(); return r; }
    setBase({ at: r.data.piece.updated_at, print }); setBack(false); setWarnings(r.data.warnings);
    return { ok: true, data: { updated_at: r.data.piece.updated_at, warnings: r.data.warnings } };
  };
  const send = () => a.run(save, { success: "Brouillon enregistré" });
  /** L'aperçu montre la version enregistrée : on enregistre d'abord. L'onglet s'ouvre dans le clic, sinon le navigateur le bloque. */
  const preview = () => {
    const url = `/print/factures/${piece.id}`, tab = window.open("", "_blank");
    a.run(async () => { const r = await save(); if (!r.ok) tab?.close(); else if (tab) tab.location.href = url; else router.push(url); return r; });
  };
  const client = clients?.find((c) => c.id === draft.client_id)?.name ?? NONE;

  return (
    <form noValidate className="min-w-0" onSubmit={(e) => { e.preventDefault(); if (!busy && dirty) send(); }}>
      <MkHeaderActions>{dirty ? <Button type="button" className={cn(BTN, "h-10")} loading={busy} disabled={conflict} onClick={send}>Enregistrer</Button> : <span className="pr-1 text-[14px] text-mk-sub">Enregistré</span>}</MkHeaderActions>
      {conflict ? (
        <div ref={(el) => el?.scrollIntoView({ block: "center" })}><Notice tone="warn" icon={TriangleAlert} role="alert" className="mb-4" title={<span className="text-mk-strong">Cette fiche a changé ailleurs</span>}>
          <p className="text-mk-text">Elle a été enregistrée dans un autre onglet ou par quelqu&apos;un d&apos;autre pendant ta saisie. Rien n&apos;est perdu : choisis la version à garder.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="outline" className={BTN_LIGHT} onClick={takeStored}>Voir la version enregistrée</Button>
            <Button type="button" variant="outline" className={BTN_LIGHT} onClick={keepMine}>Garder ma saisie</Button>
          </div>
        </Notice></div>
      ) : back && dirty ? (
        <Notice className="mb-4" title="Ta saisie a été reprise">
          Tu avais quitté cette fiche sans l&apos;enregistrer.
          <div className="mt-3"><Button type="button" variant="outline" className={BTN_LIGHT} onClick={takeStored}>Annuler mes modifications</Button></div>
        </Notice>
      ) : null}
      {warnings.map((w) => <Notice key={w} tone="warn" icon={TriangleAlert} role="status" className="mb-4"><span className="text-mk-text">{w}</span></Notice>)}

      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4 lg:gap-5">
        <section className={cn(CARD, "grid gap-4 p-4 sm:grid-cols-2 sm:p-5")}>
          {credit || !clients ? null : <ClientField clients={clients} value={draft.client_id} onChange={(id) => { if (id) set({ client_id: id }); }} />}
          {credit || !sales?.length ? null : <SaleField sales={sales} clientId={draft.client_id} value={draft.prospect_id} onChange={(id) => set({ prospect_id: id })} none="Aucune vente" optional />}
          <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:gap-4">
            <DateField label="Date prévue" value={draft.issue_date} onChange={(d) => set({ issue_date: d })} />
            {credit ? null : <DateField label={piece.type === "devis" ? "Valable jusqu'au" : "Échéance"} value={draft.due_date} min={draft.issue_date} onChange={(d) => set({ due_date: d })} />}
          </div>
        </section>

        <section aria-label="Lignes" className={cn(CARD, "min-w-0 overflow-hidden")}>
          <h2 className="border-b border-mk-line px-4 py-3.5 text-[16px] font-semibold text-mk-strong sm:px-5">Lignes</h2>
          <div aria-hidden className="hidden border-b border-mk-line bg-surface-2 px-5 py-2.5 text-[12.5px] font-medium text-mk-sub lg:grid lg:grid-cols-[minmax(0,1fr)_76px_132px_112px_112px_104px] lg:gap-3"><span>Désignation</span><span>Quantité</span><span>Prix HT</span><span>TVA</span><span className="text-right">Total HT</span><span /></div>
          <ol className="divide-y divide-mk-line">
            {draft.rows.map((r, n) => (
              <li key={r.id} className="grid grid-cols-[76px_minmax(0,1fr)] gap-3 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_76px_132px_112px_112px_104px] lg:items-start lg:py-3">
                <FormField label={draft.rows.length > 1 ? `Désignation, ligne ${n + 1}` : "Désignation"} hideLabel="lg" className="col-span-2 lg:col-span-1">
                  <Textarea rows={1} maxLength={500} value={r.label} placeholder="Creative Sprint, forfait mensuel…" onChange={(e) => setRow(r.id, { label: e.target.value })} className={cn(INPUT, "h-auto min-h-12 resize-none py-3 leading-snug [field-sizing:content] lg:h-auto lg:min-h-10 lg:py-2.5")} />
                </FormField>
                <QuantityField hideLabel="lg" value={r.qty} onChange={(qty) => setRow(r.id, { qty })} />
                <AmountField label={r.minus ? "Remise HT" : "Prix HT"} hideLabel={r.minus ? undefined : "lg"} value={r.price} onChange={(price) => setRow(r.id, { price: r.minus ? price.replace(/[-\u2212\u2013]/g, "") : price })} />
                <VatField hideLabel="lg" value={r.vat} onChange={(vat) => setRow(r.id, { vat })} className="col-span-2 lg:col-span-1" />
                <p className="self-center text-[14px] text-mk-sub lg:flex lg:h-10 lg:items-center lg:justify-end lg:self-start"><span className="lg:hidden">Total HT<br /></span><span className="whitespace-nowrap text-[16px] font-semibold text-mk-strong tabular-nums lg:text-[14px] lg:font-medium">{euros(rowHt(r))}</span></p>
                <div className="flex items-center justify-end gap-1 lg:h-10 lg:gap-0.5">
                  <Button type="button" variant="ghost" size="icon-sm" className={cn(BTN_ICON, "size-11 lg:size-8")} aria-label={`Monter la ligne ${n + 1}`} disabled={n === 0} onClick={() => move(n, -1)}><ArrowUp /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" className={cn(BTN_ICON, "size-11 lg:size-8")} aria-label={`Descendre la ligne ${n + 1}`} disabled={n === draft.rows.length - 1} onClick={() => move(n, 1)}><ArrowDown /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" className={cn(BTN_ICON, "size-11 hover:text-mk-logout lg:size-8")} aria-label={`Retirer la ligne ${n + 1}`} onClick={() => remove(n)}><Trash2 /></Button>
                </div>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-2 border-t border-mk-line px-4 py-3.5 sm:px-5">
            <Button type="button" variant="outline" className={cn(BTN_LIGHT, "flex-1 sm:flex-none")} onClick={() => add()}><Plus aria-hidden />Ajouter une ligne</Button>
            {credit ? null : <Button type="button" variant="outline" className={cn(BTN_LIGHT, "flex-1 sm:flex-none")} aria-label="Ajouter une remise" onClick={() => add(true)}><Plus aria-hidden />Remise</Button>}
          </div>
          <dl aria-live="polite" className="ml-auto grid w-full max-w-[420px] grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-2 border-t border-mk-line px-4 py-4 text-[14px] tabular-nums sm:px-5 lg:border-t-0 lg:pt-1">
            <dt className="text-mk-sub">Total HT</dt><dd className="text-right font-medium text-mk-strong">{euros(totals?.ht)}</dd>
            {(totals?.groups ?? []).map((g) => <React.Fragment key={g.pct}><dt className="text-mk-sub">TVA {rate(g.pct)}{totals!.groups.length > 1 ? ` sur ${euros(g.ht)}` : ""}</dt><dd className="text-right font-medium text-mk-strong">{euros(g.tva)}</dd></React.Fragment>)}
            <dt className="text-[16px] font-semibold text-mk-strong">Total TTC</dt><dd className="text-right text-[18px] font-semibold text-mk-strong">{euros(totals?.ttc)}</dd>
          </dl>
        </section>

        <section className={cn(CARD, "space-y-4 p-4 sm:p-5")}>
          {bill && (pay.expected || pay.links.length || draft.link) ? <PayLinkField value={draft.link} onChange={(link) => set({ link })} links={pay.links} due={totals?.ttc ?? null} /> : null}
          <NoteField label="Note sur le document" value={draft.notes} onChange={(notes) => set({ notes })} placeholder="Visible par ton client" rows={3} />
        </section>
      </fieldset>

      <div className="mt-4 lg:mt-5">
        {conflict ? <p className="mb-3 text-[14px] text-mk-text">Choisis d&apos;abord la version à garder, en haut de la fiche.</p> : <ActionMessage action={a} className="mb-3" />}
        <div className="flex gap-3 lg:justify-end">
          <Button type="submit" variant="outline" className={FORM_BTN_LIGHT} loading={busy} disabled={!dirty || conflict}>Enregistrer</Button>
          <Button type="button" className={FORM_BTN} disabled={busy || conflict} onClick={() => { const p = draftPayload(draft); if (p.error !== null) a.fail(p.error); else setIssuing(true); }}>Émettre</Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 lg:justify-end">
          <Button type="button" variant="outline" className={cn(BTN_LIGHT, "flex-1 sm:flex-none")} disabled={busy || conflict} onClick={preview}><Eye aria-hidden />Aperçu PDF</Button>
          {credit ? null : <ActionButton className="flex-1 sm:flex-none" disabled={busy || conflict} run={async (_, new_id) => { const s = await save(); return s.ok ? duplicateInvoice({ id: piece.id, new_id }) : s; }} success="Copie créée : tu es dessus" onDone={(d) => router.push(`/finance/factures/${d.piece.id}`)}>Dupliquer</ActionButton>}
          {removable ? <ActionButton className="flex-1 text-mk-logout sm:flex-none" danger disabled={busy} run={() => deleteDraft({ id: piece.id })} success="Brouillon supprimé" onDone={() => { forget(); router.replace("/finance/factures"); }} ask={{ title: "Supprimer ce brouillon ?", description: "Il disparaît pour de bon.", confirmLabel: "Supprimer" }}>Supprimer</ActionButton> : null}
        </div>
      </div>
      <IssueSheet id={piece.id} open={issuing} onOpenChange={setIssuing} prepare={save} onDone={forget} info={{ ...issue, client, ttc: totals?.ttc ?? null, missing: bill && pay.expected && !draft.link.trim() ? [...issue.missing, "le lien de paiement"] : issue.missing }} />
    </form>
  );
}
