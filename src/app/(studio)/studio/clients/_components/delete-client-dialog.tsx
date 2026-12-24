"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Receipt, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { useAction } from "@/lib/hooks/use-action";
import { deleteClient } from "@/lib/actions/clients";
import { issuedPiecesOf } from "@/lib/actions/invoices";

/**
 * Suppression définitive d'un client (administrateur à accès complet) : confirmation forte, le nom du client est retapé.
 * `redirectTo` : page ouverte après la suppression (depuis la fiche → liste des clients) ; sinon la page courante est rafraîchie.
 */
export function DeleteClientDialog({ client, open, onOpenChange, onDeleted, redirectTo }: {
  client: { id: string; name: string } | null; open: boolean; onOpenChange: (open: boolean) => void; onDeleted?: (id: string) => void; redirectTo?: string;
}) {
  const router = useRouter();
  const { exec, pending } = useAction();
  const [typed, setTyped] = useState("");
  const normalize = (s: string) => s.trim().toLocaleLowerCase("fr");
  const match = !!client && normalize(typed) === normalize(client.name);
  // Comptées à l'ouverture : on n'efface pas des factures émises sans le dire, et une lecture impossible ne vaut pas « aucune ».
  const [pieces, setPieces] = useState<Awaited<ReturnType<typeof issuedPiecesOf>> | null>(null);
  const clientId = client?.id;
  useEffect(() => {
    if (!open || !clientId) return;
    let live = true;
    issuedPiecesOf(clientId).catch(() => ({ ok: false as const, error: "" })).then((res) => { if (live) setPieces(res); });
    return () => { live = false; };
  }, [open, clientId]);
  const change = (o: boolean) => { if (!o) { setTyped(""); setPieces(null); } onOpenChange(o); };

  async function confirm() {
    if (!client || !match) return;
    const res = await exec(() => deleteClient(client.id), { success: `${client.name} a été supprimé définitivement`, refresh: !redirectTo });
    if (!res.ok) return;
    change(false); onDeleted?.(client.id);
    if (redirectTo) router.push(redirectTo);
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent title="Supprimer définitivement ce client ?" description="Aucun retour en arrière possible. Pour le mettre de côté sans rien perdre, utilise plutôt « Archiver ».">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
          <div className="flex gap-3 rounded-lg border border-danger/30 bg-danger/8 px-3.5 py-3 text-[13px] text-fg-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" />
            <p>Toutes les données de <span className="font-semibold text-fg">{client?.name}</span> disparaissent : suivi, contacts, briefs, livrables, documents, fichiers, factures, messages et Brain. Ses comptes perdent l&apos;accès à l&apos;espace client.</p>
          </div>
          {client && pieces ? <IssuedPieces clientId={client.id} pieces={pieces.ok ? pieces.data : null} /> : null}
          <Field label="Tape le nom du client pour confirmer" hint={client ? `À saisir : ${client.name}` : undefined}>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={client?.name ?? ""} autoFocus autoComplete="off" spellCheck={false} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => change(false)}>Annuler</Button>
            <Button type="submit" variant="danger" disabled={!match || !pieces} loading={pending}><Trash2 />Supprimer définitivement</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Factures et avoirs émis qui partiraient avec le client, et quoi faire à la place. `pieces` null : lecture impossible. */
function IssuedPieces({ clientId, pieces }: { clientId: string; pieces: { factures: number; avoirs: number } | null }) {
  if (pieces && !pieces.factures && !pieces.avoirs) return null;
  const { factures = 0, avoirs = 0 } = pieces ?? {}, plural = (n: number) => (n > 1 ? "s" : "");
  const what = [factures ? `${factures} facture${plural(factures)} émise${plural(factures)}` : "", avoirs ? `${avoirs} avoir${plural(avoirs)}` : ""].filter(Boolean).join(" et ");
  return (
    <div className="flex gap-3 rounded-lg border border-border bg-surface-2 px-3.5 py-3 text-[13px] text-fg-2">
      <Receipt className="mt-0.5 size-4 shrink-0 text-muted" />
      <div>
        {pieces
          ? <p><span className="font-semibold text-fg">{what}</span> {factures + avoirs > 1 ? "disparaîtraient" : "disparaîtrait"} avec ce client, paiements compris. Une entreprise garde ses factures 10 ans : exporte-les d&apos;abord (Finance › TVA et exports, ou Aperçu PDF), ou archive plutôt le client.</p>
          : <p><span className="font-semibold text-fg">Impossible de vérifier ses factures pour l&apos;instant.</span> Regarde dans Facturation avant de supprimer : les factures émises partiraient avec lui.</p>}
        <Link href={`/studio/factures?client=${clientId}`} className="mt-1 inline-flex min-h-10 items-center font-medium text-accent-2 underline-offset-4 hover:underline sm:min-h-0">Voir ses factures</Link>
      </div>
    </div>
  );
}
