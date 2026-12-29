import "server-only";
import { demoFinanceTables } from "@/lib/data/demo-store";
import type { Session } from "@/lib/data/store";
import type { InvoiceType } from "@/lib/data/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { uid } from "@/lib/utils";
import { canWrite } from "./access";
import type { Ctx } from "./operations";

/** Les mots du journal, selon le type de pièce : une facture se paie, un devis s'accepte, un avoir s'émet. */
const WORDS: Record<InvoiceType, Record<"invoice.sent" | "invoice.paid", string>> = {
  facture: { "invoice.sent": "envoyée", "invoice.paid": "payée" }, devis: { "invoice.sent": "envoyé", "invoice.paid": "accepté" }, avoir: { "invoice.sent": "émis", "invoice.paid": "réglé" },
};

/**
 * Le journal d'activité de Studio (activity_log), tenu aussi depuis Finance : la fiche du client raconte la même histoire,
 * que la facture soit envoyée dans Studio ou ici. La base n'y laisse écrire qu'un membre de l'agence : pour un comptable, la
 * ligne passe par la clé service, à son nom, une fois son droit vérifié. Un journal en panne n'annule jamais une facture :
 * l'erreur est écrite dans les journaux du serveur, et c'est tout.
 */
export function studioJournal(session: Session): NonNullable<Ctx["journal"]> {
  const { profile, user } = session;
  return async (kind, invoice) => {
    try {
      if (!canWrite(profile, "factures") && !canWrite(profile, "paiements")) return;
      const row = { kind, actor_id: user.id, client_id: invoice.client_id, entity_id: invoice.id, summary: `${invoice.number} ${WORDS[invoice.type][kind]}` };
      if (session.demo || !isSupabaseConfigured()) { demoFinanceTables().activity.unshift({ id: uid("ac"), ...row, created_at: new Date().toISOString() }); return; }
      const sb = profile.role === "agency" ? await createClient() : createAdminClient();
      if (!sb) { console.error("[finance] journal non écrit : la clé service n'est pas configurée sur le serveur."); return; }
      const { error } = await sb.from("activity_log").insert(row);
      if (error) console.error(`[finance] journal non écrit : ${error.code ?? ""} ${error.message}`);
    } catch (e) { console.error("[finance] journal non écrit", e); }
  };
}
