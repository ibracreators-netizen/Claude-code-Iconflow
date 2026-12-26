/**
 * Création d'un brief avec ses concepts : la même logique pour l'outil MCP `creer_brief` et pour l'API du cockpit
 * (POST /api/v1/briefs, outil `studio_creer`). Le brief naît en « rédaction » (brouillon agence, invisible du client).
 * Sans dépendance serveur : vérifiable hors ligne.
 */
import type { DataStore } from "@/lib/data/store";
import type { Brief, BriefKind } from "@/lib/data/types";

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strArr = (v: unknown): string[] => (Array.isArray(v) && v.some((s) => typeof s === "string" && s.trim()) ? v.filter((s): s is string => typeof s === "string") : [""]);

export interface ConceptInput {
  titre?: string; texte?: string; concept?: string; hooks?: string[]; corps?: string; ctas?: string[];
  acting?: string; reference?: string; angle?: string; overlay?: string;
}

/** Construit le contenu d'un concept selon le type de brief (même forme que l'éditeur du studio). */
export function conceptContent(kind: BriefKind, c: ConceptInput): Record<string, unknown> {
  if (kind === "video") {
    return {
      concept: str(c.concept || c.texte),
      transcription: { hooks: strArr(c.hooks), corps: str(c.corps), ctas: strArr(c.ctas) },
      acting: str(c.acting),
    };
  }
  return { reference: str(c.reference), angle: str(c.angle || c.texte), overlay: str(c.overlay) };
}

/**
 * Contenu d'un concept existant, complété par les seuls champs envoyés : les autres (lieu, produit, avatar, vidéo de
 * référence…) sont gardés tels quels.
 */
export function mergeConceptContent(kind: BriefKind, current: Record<string, unknown>, c: ConceptInput): Record<string, unknown> {
  const out: Record<string, unknown> = { ...current };
  if (kind === "video") {
    const t = (current.transcription && typeof current.transcription === "object" ? current.transcription : {}) as Record<string, unknown>;
    if (c.concept !== undefined || c.texte !== undefined) out.concept = str(c.concept ?? c.texte);
    if (c.acting !== undefined) out.acting = str(c.acting);
    if (c.hooks !== undefined || c.corps !== undefined || c.ctas !== undefined) {
      out.transcription = {
        hooks: c.hooks !== undefined ? strArr(c.hooks) : t.hooks ?? [""],
        corps: c.corps !== undefined ? str(c.corps) : t.corps ?? "",
        ctas: c.ctas !== undefined ? strArr(c.ctas) : t.ctas ?? [""],
      };
    }
    return out;
  }
  if (c.reference !== undefined) out.reference = str(c.reference);
  if (c.angle !== undefined || c.texte !== undefined) out.angle = str(c.angle ?? c.texte);
  if (c.overlay !== undefined) out.overlay = str(c.overlay);
  return out;
}

/**
 * Erreur de saisie (titre, type, mois, client) : la seule que l'API renvoie telle quelle (400). Toute autre erreur
 * (base, réseau) suit la règle commune : 500 générique, détail au journal du serveur seulement.
 */
export class BriefInputError extends Error { constructor(message: string) { super(message); this.name = "BriefInputError"; } }

export function checkMonth(v: unknown): string {
  if (typeof v !== "string" || !/^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/.test(v)) throw new BriefInputError("mois invalide : attendu AAAA-MM.");
  return v.slice(0, 7);
}

export interface BriefCreateArgs { client_id?: unknown; client?: unknown; titre?: unknown; type?: unknown; mois?: unknown; concepts?: unknown }
export interface BriefCreated { brief: Brief; clientName: string; kind: BriefKind; month: string; concepts: number }

/** Crée le brief et ses concepts. Erreurs de saisie en français (BriefInputError : titre, type, mois, client). */
export async function createBriefWithConcepts(store: DataStore, args: BriefCreateArgs): Promise<BriefCreated> {
  const title = str(args.titre).trim();
  if (!title) throw new BriefInputError("titre requis.");
  const kind = args.type === "video" || args.type === "statique" ? (args.type as BriefKind) : null;
  if (!kind) throw new BriefInputError('type requis : "video" ou "statique".');
  const month = checkMonth(args.mois);

  // Résolution du client : id direct, ou correspondance exacte par nom.
  let clientId = typeof args.client_id === "string" ? args.client_id.trim() : "";
  const clients = await store.clients();
  if (!clientId && typeof args.client === "string" && args.client.trim()) {
    const wanted = args.client.trim().toLowerCase();
    const matches = clients.filter((c) => c.name.toLowerCase() === wanted);
    if (matches.length === 0) throw new BriefInputError(`Aucun client nommé « ${args.client} ». Vérifie le nom exact, ou donne son id (voir GET /api/v1/clients ou l'outil lister_clients).`);
    if (matches.length > 1) throw new BriefInputError(`Plusieurs clients nommés « ${args.client} » : précise client_id.`);
    clientId = matches[0].id;
  }
  if (!clientId) throw new BriefInputError("Fournis client_id ou client (nom).");
  if (!clients.some((c) => c.id === clientId)) throw new BriefInputError("client_id inconnu.");

  const brief = await store.createBrief({ client_id: clientId, month, kind, title });
  const concepts = Array.isArray(args.concepts) ? (args.concepts as ConceptInput[]) : [];
  if (concepts.length) {
    const existing = await store.concepts(brief.id); // createBrief crée déjà « Concept 1 »
    for (let i = 0; i < concepts.length; i++) {
      const c = concepts[i] ?? {};
      const ctitle = str(c.titre).trim() || `Concept ${i + 1}`;
      const content = conceptContent(kind, c);
      if (i === 0 && existing[0]) await store.updateConcept(existing[0].id, { title: ctitle, content });
      else await store.createConcept(brief.id, { title: ctitle, content });
    }
  }
  const clientName = clients.find((c) => c.id === clientId)?.name ?? clientId;
  return { brief, clientName, kind, month, concepts: concepts.length || 1 };
}
