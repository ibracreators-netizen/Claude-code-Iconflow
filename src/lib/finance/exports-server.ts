import "server-only";
import { unstable_rethrow } from "next/navigation";
import { dayOf, period } from "./calc";
import { FINANCE_ERRORS, financeError } from "./errors";
import { exportFile, isExportKey } from "./exports";
import { getFinanceStoreFor } from "./session";

const refusal = (message: string, status: number) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });

/**
 * Réponse d'un téléchargement, prête à rendre par une route (`GET`) : /finance/exports/<fichier>?periode=2026-12.
 *  - `key` : une clé d'EXPORTS (factures, encaissements, depenses, ventes, clients, tva, justificatifs) ;
 *  - `periodKey` : « 2026-12 », « 2026-T4 » ou « 2026 ».
 * Le droit est vérifié ici, puis chaque lecture passe par la base du compte. En cas de refus : un texte en français, avec le
 * bon code HTTP, jamais un fichier vide. Sans session : renvoi vers la connexion.
 */
export async function exportResponse(key: string, periodKey: string | null): Promise<Response> {
  const p = period(periodKey);
  if (!isExportKey(key)) return refusal("Cet export n'existe pas.", 404);
  if (!p) return refusal("Choisis une période : un mois (2026-12), un trimestre (2026-T4) ou une année (2026).", 400);
  try {
    const file = await exportFile(await getFinanceStoreFor("finance_exports"), key, p, dayOf(new Date()));
    return new Response(file.body, { headers: { "Content-Type": file.type, "Content-Disposition": `attachment; filename="${file.filename}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (e) {
    unstable_rethrow(e);
    const message = (financeError(e) as Error).message, forbidden = message === FINANCE_ERRORS.forbidden_module;
    return refusal(message, forbidden ? 403 : (e as { code?: string }).code === "FINANCE" ? 404 : 500);
  }
}
