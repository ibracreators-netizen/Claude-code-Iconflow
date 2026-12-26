/**
 * Justificatifs, côté navigateur : déposer un fichier, l'ouvrir. À appeler depuis un composant client.
 * Le fichier va directement du navigateur au stockage, avec un jeton à usage unique : une server action refuse les envois de
 * plus de 1 Mo, et une photo de ticket en fait souvent 3. Le serveur relit ensuite le fichier avant de le rattacher.
 */
import type { ActionResult } from "@/lib/actions/result";
import { openReceipt, prepareReceipt, uploadReceipt } from "@/lib/actions/finance";
import { createClient } from "@/lib/supabase/client";
import { RECEIPT_BUCKET, receiptProblem } from "./receipts";

const LOST = "Le fichier n'est pas parti : vérifie ta connexion, puis réessaie.";

/** Dépose un fichier et rend `{ path, name }`, à passer à createExpense (`receipt`) ou à attachReceipt. */
export async function sendReceipt(file: File): Promise<ActionResult<{ path: string; name: string }>> {
  const problem = receiptProblem(file); if (problem) return { ok: false, error: problem };
  try {
    const ready = await prepareReceipt({ name: file.name, type: file.type, size: file.size }); if (!ready.ok) return ready;
    const { path, name, type, token } = ready.data;
    if (!token) { // démonstration : pas de stockage, le fichier passe par le serveur
      if (file.size > 900_000) return { ok: false, error: "En démonstration, un justificatif fait 900 Ko au plus." };
      const form = new FormData(); form.set("file", file);
      return await uploadReceipt(form);
    }
    const { error } = await createClient().storage.from(RECEIPT_BUCKET).uploadToSignedUrl(path, token, file, { contentType: type });
    return error ? { ok: false, error: LOST } : { ok: true, data: { path, name } };
  } catch { return { ok: false, error: LOST }; }
}

/** Ouvre le justificatif d'une dépense dans un nouvel onglet. Rend le message d'erreur, ou null si tout va bien. */
export async function viewReceipt(expenseId: string): Promise<string | null> {
  const tab = window.open("", "_blank"); // tout de suite, pendant le clic : après une attente, Safari le bloquerait
  try {
    const r = await openReceipt({ id: expenseId }); if (!r.ok) { tab?.close(); return r.error; }
    // En démonstration, l'adresse contient le fichier : un navigateur refuse de l'ouvrir telle quelle.
    const url = r.data.url.startsWith("data:") ? URL.createObjectURL(await (await fetch(r.data.url)).blob()) : r.data.url;
    if (tab) tab.location.replace(url); else window.location.assign(url);
    return null;
  } catch { tab?.close(); return "Le justificatif ne s'ouvre pas : vérifie ta connexion, puis réessaie."; }
}
