"use client";
import * as React from "react";
import { Camera, FileText, Loader2, Paperclip, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { BTN, BTN_GHOST, BTN_LIGHT, Panel } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { attachReceipt, discardReceipt, removeReceipt } from "@/lib/actions/finance";
import type { ActionResult } from "@/lib/actions/result";
import { sendReceipt, viewReceipt } from "@/lib/finance/receipt-file";
import { RECEIPT_ACCEPT } from "@/lib/finance/receipts";
import { cn } from "@/lib/utils";
import { ActionButton } from "../../_components/action-button";
import { ActionMessage } from "../../_components/action-form";
import { useFinanceAction } from "../../_components/use-action";

type Sent = ActionResult<{ path: string; name: string }>;
interface Picked { name: string; preview: string | null; state: "envoi" | "pret" | "erreur"; error?: string }

/**
 * Le justificatif d'une dépense en cours de saisie. Il part dès qu'il est choisi, pendant qu'on remplit le reste ; `settle()` attend la
 * fin de l'envoi au moment d'enregistrer. Un fichier remplacé, retiré ou abandonné avec la page est effacé du stockage.
 */
export function useReceiptFile() {
  const [picked, setPicked] = React.useState<Picked | null>(null), sending = React.useRef<Promise<Sent> | null>(null);
  const drop = React.useCallback(() => { const p = sending.current; sending.current = null; void p?.then((r) => { if (r.ok) void discardReceipt({ path: r.data.path }); }); }, []);
  React.useEffect(() => drop, [drop]);
  const preview = picked?.preview;
  React.useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const choose = (file: File | null) => {
    drop();
    if (!file) return setPicked(null);
    const show = { name: file.name, preview: /^image\/(jpeg|png|webp)$/.test(file.type) ? URL.createObjectURL(file) : null }, job = sendReceipt(file);
    sending.current = job; setPicked({ ...show, state: "envoi" });
    void job.then((r) => { if (sending.current === job) setPicked({ ...show, state: r.ok ? "pret" : "erreur", error: r.ok ? undefined : r.error }); });
  };
  const settle = async (): Promise<ActionResult<{ path: string; name: string } | null>> => (sending.current ? sending.current : { ok: true, data: null });
  /** La dépense est enregistrée : le fichier lui appartient, on ne l'efface plus. */
  const keep = () => { sending.current = null; };
  return { picked, choose, settle, keep };
}

/** Champ fichier caché dans un bouton : appareil photo, photothèque ou fichiers, au choix du téléphone. */
function FileButton({ onFile, children, className, disabled }: { onFile: (f: File) => void; children: React.ReactNode; className?: string; disabled?: boolean }) {
  return (
    <label className={cn("relative inline-flex cursor-pointer items-center justify-center gap-2 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent", disabled && "pointer-events-none opacity-50", className)}>
      <input type="file" accept={RECEIPT_ACCEPT} disabled={disabled} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
      {children}
    </label>
  );
}

/** « D'abord la photo » : la grande case en haut du formulaire. */
export function ReceiptPicker({ file }: { file: ReturnType<typeof useReceiptFile> }) {
  const p = file.picked;
  if (!p) return (
    <FileButton onFile={file.choose} className="min-h-[76px] w-full rounded-xl border border-dashed border-mk-input bg-surface-2 px-4 py-3 text-left hover:border-accent">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-mk-pill text-mk-ink"><Camera className="size-[22px]" strokeWidth={1.8} aria-hidden /></span>
      <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold leading-snug text-mk-strong lg:text-[15px]">Ajouter le justificatif</span><span className="block text-[13px] leading-snug text-mk-sub">Photo ou PDF. Tu peux aussi le faire plus tard.</span></span>
    </FileButton>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-mk-line bg-surface-2 p-3">
      {p.preview
        // eslint-disable-next-line @next/next/no-img-element -- fichier local, pas encore en ligne
        ? <a href={p.preview} target="_blank" rel="noreferrer" aria-label="Voir la photo en grand" className="shrink-0"><img src={p.preview} alt="" className="h-16 w-12 rounded-[8px] border border-mk-line object-cover" /></a>
        : <span className="flex size-12 shrink-0 items-center justify-center rounded-[8px] bg-mk-chip text-mk-icon"><FileText className="size-[22px]" strokeWidth={1.7} aria-hidden /></span>}
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate text-[15px] font-medium text-mk-strong lg:text-[14px]">{p.name}</p>
        <p role="status" className={cn("flex items-start gap-1.5 text-[13px] leading-snug", p.state === "erreur" ? "text-mk-logout" : "text-mk-sub")}>
          {p.state === "envoi" ? <><Loader2 className="mt-px size-3.5 animate-spin" aria-hidden />Envoi en cours, tu peux continuer</> : p.state === "pret" ? "Justificatif prêt" : <><TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />{p.error}</>}
        </p>
      </div>
      <div className="flex shrink-0 gap-1">
        <FileButton onFile={file.choose} className={cn(BTN_GHOST, "text-accent-2")}>Changer</FileButton>
        <Button type="button" variant="ghost" className={BTN_GHOST} onClick={() => file.choose(null)}>Retirer</Button>
      </div>
    </div>
  );
}

/** « Voir » dans la liste et sur la fiche. L'erreur, s'il y en a une, s'affiche en message. */
export function ViewReceipt({ expenseId, children = "Voir", className }: { expenseId: string; children?: React.ReactNode; className?: string }) {
  const [busy, setBusy] = React.useState(false);
  return <Button type="button" variant="ghost" loading={busy} className={cn(BTN_GHOST, "text-accent-2", className)} onClick={async () => { setBusy(true); const error = await viewReceipt(expenseId); setBusy(false); if (error) toast.error(error, { duration: 8000 }); }}>{children}</Button>;
}

/** Le justificatif sur la fiche d'une dépense : le voir, le remplacer, le retirer ; ou l'ajouter. */
export function ReceiptPanel({ expense: e }: { expense: { id: string; receipt_path: string | null; receipt_name: string | null } }) {
  const a = useFinanceAction();
  const attach = (file: File) => a.run(async () => { const sent = await sendReceipt(file); return sent.ok ? attachReceipt({ expense_id: e.id, ...sent.data }) : sent; }, { success: e.receipt_path ? "Justificatif remplacé" : "Justificatif ajouté" });
  return (
    <Panel title="Justificatif">
      {e.receipt_path ? (
        <div className="flex flex-col gap-3">
          <p className="flex items-center gap-2.5 text-[15px] text-mk-strong lg:text-[14px]"><Paperclip className="size-[18px] shrink-0 text-mk-icon" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{e.receipt_name ?? "Fichier joint"}</span></p>
          <div className="flex flex-wrap gap-2">
            <ViewReceipt expenseId={e.id} className={cn(BTN_LIGHT, "border text-mk-text")}>Voir</ViewReceipt>
            <FileButton onFile={attach} disabled={a.pending} className={cn(BTN_LIGHT, "border")}>{a.pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}Remplacer</FileButton>
            <ActionButton variant="ghost" run={() => removeReceipt({ id: e.id })} success="Justificatif retiré" danger ask={{ title: "Retirer ce justificatif ?", description: "Le fichier est effacé pour de bon. La dépense, elle, reste.", confirmLabel: "Retirer" }}>Retirer</ActionButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-[14px] leading-relaxed text-mk-sub">Aucun justificatif pour l&apos;instant.</p>
          <FileButton onFile={attach} disabled={a.pending} className={cn(BTN, "bg-accent text-accent-fg hover:brightness-110")}>{a.pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Camera className="size-4" aria-hidden />}Ajouter une photo ou un PDF</FileButton>
        </div>
      )}
      <ActionMessage action={a} className="mt-3" />
    </Panel>
  );
}
