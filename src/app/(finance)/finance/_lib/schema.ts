import "server-only";
import type { Session } from "@/lib/data/store";
import { FINANCE_SCHEMA } from "@/lib/finance/types";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

/**
 * La base est-elle en retard sur cette version de Finance ? (clé « schema » de finance_settings, écrite par la migration.)
 * Une table absente veut dire que la migration n'est pas appliquée. Une panne passagère n'est pas un retard : on ne dit rien,
 * la page affichera elle-même son erreur. Sans base (démonstration) : rien à vérifier.
 */
export async function financeOutdated(session: Session): Promise<boolean> {
  if (session.demo || !isSupabaseConfigured()) return false;
  const { data, error } = await (await createClient()).from("finance_settings").select("value").eq("key", "schema").maybeSingle();
  if (error) return /^(42P01|42703|PGRST20[0-9])$/.test(error.code ?? "") || /does not exist|schema cache/i.test(error.message);
  return Number((data?.value as { version?: unknown } | null)?.version ?? 0) < FINANCE_SCHEMA;
}
