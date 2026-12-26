import "server-only";
import type { DataStore } from "@/lib/data/store";
import { checkMonth, createBriefWithConcepts } from "@/lib/api/brief-create";
import { APP_URL } from "@/lib/supabase/env";

/** Déclaration des outils exposés à Claude (tools/list). */
export const MCP_TOOLS = [
  {
    name: "lister_clients",
    description:
      "Liste les espaces clients de l'agence (id, nom, secteur). À appeler d'abord pour retrouver l'identifiant du bon client avant de créer un brief.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "lister_briefs",
    description:
      "Liste les briefs existants, éventuellement filtrés par client et par mois (YYYY-MM). Utile pour éviter les doublons avant d'en créer un.",
    inputSchema: {
      type: "object",
      properties: {
        client_id: { type: "string", description: "Filtrer sur un espace client (id)." },
        mois: { type: "string", description: "Filtrer sur un mois au format YYYY-MM." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "creer_brief",
    description:
      "Crée un brief dans l'espace d'un client. Le brief naît en « rédaction » (brouillon agence, invisible du client tant qu'il n'est pas proposé). Fournir soit client_id, soit client (nom). Les concepts sont optionnels : chacun devient une page du brief.",
    inputSchema: {
      type: "object",
      properties: {
        client_id: { type: "string", description: "Id de l'espace client (recommandé, via lister_clients)." },
        client: { type: "string", description: "Nom du client si tu n'as pas l'id (correspondance exacte, insensible à la casse)." },
        titre: { type: "string", description: "Titre du brief (ex. « 03 · Routine du soir »)." },
        type: { type: "string", enum: ["video", "statique"], description: "Type de brief." },
        mois: { type: "string", description: "Mois cible au format YYYY-MM." },
        concepts: {
          type: "array",
          description: "Pages du brief. Pour un brief vidéo : concept, hooks[], corps, ctas[], acting. Pour un statique : reference, angle, overlay. « texte » alimente le champ principal si tu ne détailles pas.",
          items: {
            type: "object",
            properties: {
              titre: { type: "string" },
              texte: { type: "string", description: "Contenu principal libre (concept vidéo ou angle statique)." },
              concept: { type: "string" },
              hooks: { type: "array", items: { type: "string" } },
              corps: { type: "string" },
              ctas: { type: "array", items: { type: "string" } },
              acting: { type: "string" },
              reference: { type: "string" },
              angle: { type: "string" },
              overlay: { type: "string" },
            },
            additionalProperties: false,
          },
        },
      },
      required: ["titre", "type", "mois"],
      additionalProperties: false,
    },
  },
] as const;

/** Exécute un outil et renvoie une valeur sérialisable (objet ou texte). */
export async function callTool(store: DataStore, name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "lister_clients": {
      const clients = await store.clients();
      return clients.map((c) => ({ id: c.id, nom: c.name, secteur: c.sector, statut: c.status }));
    }
    case "lister_briefs": {
      const clientId = typeof args.client_id === "string" ? args.client_id : undefined;
      const month = args.mois ? checkMonth(args.mois) : undefined;
      const briefs = await store.briefs({ clientId, month });
      return briefs.map((b) => ({ id: b.id, titre: b.title, type: b.kind, statut: b.status, mois: b.month.slice(0, 7), client_id: b.client_id }));
    }
    case "creer_brief": {
      // Même logique que l'API du cockpit (POST /api/v1/briefs) : src/lib/api/brief-create.ts.
      const r = await createBriefWithConcepts(store, args);
      return {
        ok: true,
        id: r.brief.id,
        titre: r.brief.title,
        client: r.clientName,
        type: r.kind,
        mois: r.month,
        statut: "redaction (brouillon agence)",
        concepts: r.concepts,
        url: `${APP_URL}/studio/briefs/${r.brief.id}`,
        message: `Brief « ${r.brief.title} » créé dans l'espace ${r.clientName}, en rédaction. Ouvre-le dans le studio pour le relire puis le proposer au client.`,
      };
    }
    default:
      throw new Error(`Outil inconnu : ${name}`);
  }
}
