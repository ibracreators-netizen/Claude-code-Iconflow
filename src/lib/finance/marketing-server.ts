import "server-only";
import { marketingTeam, type TeamProfile } from "@/lib/api/resources";
import { members, systemDb } from "@/lib/marketing/crm-server";
import { isMissingTable } from "@/lib/marketing/kpi-links";
import type { Db } from "@/lib/marketing/db";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { canAccess } from "@/lib/permissions";
import type { Profile } from "@/lib/data/types";
import { parseLinks, PAYMENT_LINKS_KEY } from "@/lib/marketing/payments";
import type { Range } from "./calc";
import { readDeclared, type DeclaredFigures } from "./declared";
import type { SavedLink } from "./paylink";
import { getFinanceStoreFor } from "./session";

/** Les chiffres déclarés, ou la raison (à afficher telle quelle) pour laquelle on ne peut pas les montrer : jamais un 0 à la place. */
export type Declared = ({ available: true } & DeclaredFigures) | { available: false; reason: string };

/** L'équipe de l'espace Marketing, lue comme le reste avec la clé service (sa fonction SQL ne répond qu'aux membres de Marketing). */
const teamOf = async (db: Db) => (isSupabaseConfigured()
  ? marketingTeam(await db.list<TeamProfile>("profiles", { where: [["in", "role", ["agency", "marketing"]], ["null", "disabled_at"]], columns: "id,display_name,email,role,permissions,disabled_at,marketing_role", order: ["id", "asc"] }))
  : members());

/**
 * Encaissé et chiffre signé déclarés dans les KPI de Marketing sur une période (jours inclus), au total et par closer.
 * Un comptable n'a pas accès à Marketing : la lecture se fait avec la clé service, une fois vérifié qu'il a le droit de voir
 * les ventes ou le tableau de bord de Finance (sinon StoreError « forbidden_module »).
 */
export async function declaredFigures(range: Range): Promise<Declared> {
  await getFinanceStoreFor("finance_ventes", "finance_accueil");
  const db = systemDb();
  if (!db) return { available: false, reason: "Les chiffres déclarés dans Marketing ne peuvent pas être lus : la clé service n'est pas configurée sur le serveur." };
  try { return { available: true, ...(await readDeclared(db, await teamOf(db), range)) }; }
  catch (e) {
    if (isMissingTable(e)) return { available: false, reason: "Le suivi des KPI de Marketing n'est pas encore en place dans la base." };
    console.error("[finance] KPI de Marketing illisibles", e);
    return { available: false, reason: "Les chiffres déclarés dans Marketing n'ont pas pu être lus. Recharge la page." };
  }
}

/** Les liens actifs de Marketing › Paiements, proposés sur une facture à qui les voit déjà là-bas. Illisibles : on colle le sien. */
export async function savedLinks(profile: Pick<Profile, "role" | "permissions">): Promise<SavedLink[]> {
  if (profile.role !== "agency" || !canAccess(profile, "marketing_prospects")) return [];
  const raw = await systemDb()?.setting<unknown>(PAYMENT_LINKS_KEY).catch(() => null);
  return parseLinks(raw).filter((l) => l.active).map(({ name, url, price }) => ({ name, url, price }));
}
