/**
 * Outils MCP du cockpit fondateur (studio_*), servis par /api/mcp quand l'appel porte le jeton du cockpit. Ils appellent
 * exactement la même couche que l'API REST (resources.ts) et renvoient la même réponse JSON ({ data, pagination… }).
 * Sans dépendance serveur : vérifiable hors ligne.
 */
import { BriefInputError } from "./brief-create";
import { ApiError, RESOURCES, RESOURCE_NAMES, apiAction, apiCreate, apiGet, apiIndex, apiList, apiResumeResult, apiUpdate, badRequest, toApiError, type ApiContext, type ApiResult } from "./resources";

const listable = RESOURCE_NAMES.filter((n) => RESOURCES[n].list || RESOURCES[n].read);
const readable = RESOURCE_NAMES.filter((n) => RESOURCES[n].get);
const creatable = RESOURCE_NAMES.filter((n) => RESOURCES[n].create);
const updatable = RESOURCE_NAMES.filter((n) => RESOURCES[n].update);
const withActions = RESOURCE_NAMES.filter((n) => RESOURCES[n].actions);
const actionsDoc = withActions.map((n) => `${n} : ${Object.keys(RESOURCES[n].actions!).join(", ")}`).join(" ; ");
const resource = (names: string[]) => ({ type: "string", enum: names, description: "Ressource visée (voir studio_aide)." });

export const COCKPIT_TOOLS = [
  {
    name: "studio_aide",
    description: "Ce que le cockpit peut faire : qui est connecté, chaque ressource (Studio et Marketing), ses filtres, ses champs d'écriture et ses actions. Même contenu que GET /api/v1. À appeler en premier.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "studio_resume",
    description: "Tableau de bord du fondateur en un appel, uniquement à partir des vraies données : clients, facturation (encaissé ce mois-ci, à encaisser, en retard), revenus récurrents, validations en attente, tâches, prospects par étape, KPI déclarés des 30 derniers jours, appels des 7 prochains jours. Chaque bloc indique sa période.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "studio_lister",
    description: `Liste une ressource, avec filtres et pagination (limit ≤ 200, offset). Ressources : ${listable.join(", ")}. Pour « kpi », « filtres.jours » choisit la période.`,
    inputSchema: {
      type: "object",
      properties: {
        ressource: resource(listable),
        filtres: { type: "object", description: "Filtres de la ressource (voir studio_aide), ex. { \"statut\": \"active\" }.", additionalProperties: { type: ["string", "number", "boolean"] } },
        limit: { type: "integer", minimum: 1, maximum: 200 },
        offset: { type: "integer", minimum: 0 },
      },
      required: ["ressource"],
      additionalProperties: false,
    },
  },
  {
    name: "studio_lire",
    description: `Lit la fiche complète d'un élément (ex. un brief avec ses concepts, un prospect avec sa chronologie). Ressources : ${readable.join(", ")}.`,
    inputSchema: { type: "object", properties: { ressource: resource(readable), id: { type: "string" } }, required: ["ressource", "id"], additionalProperties: false },
  },
  {
    name: "studio_creer",
    description: `Crée un élément. Ressources : ${creatable.join(", ")}. Les champs acceptés sont listés par studio_aide (champs_creation) ; un champ inconnu est refusé. Un brief naît en rédaction, une facture en brouillon : rien n'est envoyé au client.`,
    inputSchema: { type: "object", properties: { ressource: resource(creatable), donnees: { type: "object", description: "Champs de l'élément (voir studio_aide)." } }, required: ["ressource", "donnees"], additionalProperties: false },
  },
  {
    name: "studio_modifier",
    description: `Modifie un élément (seulement les champs envoyés). Ressources : ${updatable.join(", ")}. Champs : studio_aide (champs_modification). Aucune suppression possible.`,
    inputSchema: { type: "object", properties: { ressource: resource(updatable), id: { type: "string" }, donnees: { type: "object" } }, required: ["ressource", "id", "donnees"], additionalProperties: false },
  },
  {
    name: "studio_action",
    description: `Action sur un élément : transition de statut, archivage, déplacement, note. Actions : ${actionsDoc}.`,
    inputSchema: {
      type: "object",
      properties: { ressource: resource(withActions), id: { type: "string" }, action: { type: "string", description: "Nom de l'action (voir studio_aide)." }, donnees: { type: "object", description: "Champs de l'action, ex. { \"statut\": \"attente_ibra\" }." } },
      required: ["ressource", "id", "action"],
      additionalProperties: false,
    },
  },
] as const;

export const COCKPIT_TOOL_NAMES: ReadonlySet<string> = new Set(COCKPIT_TOOLS.map((t) => t.name));

const str = (v: unknown, name: string): string => { if (typeof v !== "string" || !v.trim()) throw badRequest(`« ${name} » est obligatoire.`); return v.trim(); };
const obj = (v: unknown, name: string): Record<string, unknown> => {
  if (v === undefined) return {};
  if (!v || typeof v !== "object" || Array.isArray(v)) throw badRequest(`« ${name} » doit être un objet.`);
  return v as Record<string, unknown>;
};
const strict = (args: Record<string, unknown>, allowed: string[]) => {
  const extra = Object.keys(args).filter((k) => !allowed.includes(k));
  if (extra.length) throw badRequest(`Champ non autorisé : ${extra.map((k) => `« ${k} »`).join(", ")}.`);
};

/** Exécute un outil studio_* : la même réponse que l'API REST. Les erreurs sont des ApiError (message en français). */
export async function callCockpitTool(ctx: ApiContext, name: string, args: Record<string, unknown>): Promise<ApiResult> {
  switch (name) {
    case "studio_aide": strict(args, []); return apiIndex(ctx);
    case "studio_resume": strict(args, []); return apiResumeResult(ctx);
    case "studio_lister": {
      strict(args, ["ressource", "filtres", "limit", "offset"]);
      const q: Record<string, unknown> = { ...obj(args.filtres, "filtres") };
      if (args.limit !== undefined) q.limit = args.limit;
      if (args.offset !== undefined) q.offset = args.offset;
      return apiList(ctx, str(args.ressource, "ressource"), q);
    }
    case "studio_lire": strict(args, ["ressource", "id"]); return apiGet(ctx, str(args.ressource, "ressource"), str(args.id, "id"));
    case "studio_creer": strict(args, ["ressource", "donnees"]); return apiCreate(ctx, str(args.ressource, "ressource"), obj(args.donnees, "donnees"));
    case "studio_modifier": strict(args, ["ressource", "id", "donnees"]); return apiUpdate(ctx, str(args.ressource, "ressource"), str(args.id, "id"), obj(args.donnees, "donnees"));
    case "studio_action": strict(args, ["ressource", "id", "action", "donnees"]); return apiAction(ctx, str(args.ressource, "ressource"), str(args.id, "id"), str(args.action, "action"), obj(args.donnees, "donnees"));
    default: throw badRequest(`Outil inconnu : ${name}`);
  }
}

/**
 * Message d'erreur d'un outil appelé avec le jeton du cockpit (outils studio_* comme outils de briefs) : toujours en
 * français, jamais un détail technique. Une erreur inattendue est écrite au journal du serveur.
 */
export function cockpitToolError(ctx: ApiContext, tool: string, e: unknown): string {
  // Erreur de saisie d'un brief (titre, type, mois, client) : déjà une phrase en français.
  if (e instanceof BriefInputError) return e.message;
  const err = toApiError(e);
  // Les erreurs des outils studio_* (ApiError) sont déjà journalisées par la couche ressources.
  if (err.status >= 500 && !(e instanceof ApiError)) ctx.logError?.(`[api cockpit] outil ${tool} : ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`.slice(0, 500));
  return err.message;
}
