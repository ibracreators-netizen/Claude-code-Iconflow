import "server-only";
import { MCP_TOOLS, callTool } from "./tools";
import { mcpAgencyStore } from "./server-store";
import { COCKPIT_TOOLS, COCKPIT_TOOL_NAMES, callCockpitTool, cockpitToolError } from "@/lib/api/mcp-tools";
import type { ApiContext } from "@/lib/api/resources";

const SERVER_INFO = { name: "iconflow-briefs", version: "1.0.0" };
const DEFAULT_PROTOCOL = "2025-06-18";

type RpcId = string | number | null;
export interface RpcMessage { jsonrpc?: string; id?: RpcId; method?: string; params?: Record<string, unknown> }

const ok = (id: RpcId, result: unknown) => ({ jsonrpc: "2.0", id, result });
const fail = (id: RpcId, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

/**
 * Traite un message JSON-RPC MCP. Renvoie l'objet réponse, ou null pour une notification (pas de réponse).
 * `cockpit` : l'appel porte le jeton du cockpit fondateur ; les outils studio_* et cockpit_* s'ajoutent, et tout agit comme le
 * compte administrateur du jeton (les outils de briefs compris). Sans lui, rien ne change.
 */
export async function handleRpc(msg: RpcMessage, cockpit?: ApiContext): Promise<object | null> {
  const id: RpcId = msg?.id ?? null;
  const method = msg?.method;
  const params = msg?.params ?? {};
  if (typeof method !== "string") return fail(id, -32600, "Requête invalide.");
  if (method.startsWith("notifications/")) return null; // notification

  switch (method) {
    case "initialize":
      return ok(id, {
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : DEFAULT_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: cockpit
          ? "Cockpit fondateur d'IconFlow : lire, créer et mettre à jour Studio (clients, briefs, livrables, tâches, factures, documents, planning) et Marketing (prospects, contacts, KPI, appels) comme l'administrateur du jeton. Commence par studio_aide ou studio_resume. Aucune suppression, aucun envoi au client. IconFlow Cockpit (outils cockpit_*) : cockpit_lire donne le score du jour et chaque chiffre, de la publicité à l'argent personnel ; cockpit_enregistrer et cockpit_soldes y notent des valeurs réelles ; cockpit_mot_du_jour écrit la lecture du jour."
          : "Outils pour créer et lister des briefs dans les espaces clients d'IconFlow Studio.",
      });
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: cockpit ? [...MCP_TOOLS, ...COCKPIT_TOOLS] : MCP_TOOLS });
    case "tools/call": {
      const name = params.name;
      if (typeof name !== "string") return fail(id, -32602, "tools/call : « name » manquant.");
      const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>;
      try {
        if (cockpit && COCKPIT_TOOL_NAMES.has(name)) {
          const value = await callCockpitTool(cockpit, name, args);
          return ok(id, { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
        }
        const store = cockpit ? cockpit.store : await mcpAgencyStore();
        const value = await callTool(store, name, args);
        const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
        return ok(id, { content: [{ type: "text", text }] });
      } catch (e) {
        // Avec le jeton du cockpit : message en français, sans détail technique (le détail va au journal du serveur).
        const message = cockpit ? cockpitToolError(cockpit, name, e) : e instanceof Error ? e.message : String(e);
        return ok(id, { content: [{ type: "text", text: `Erreur : ${message}` }], isError: true });
      }
    }
    default:
      return fail(id, -32601, `Méthode inconnue : ${method}`);
  }
}
