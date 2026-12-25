/**
 * Vérification hors ligne de l'API du cockpit fondateur (jeton, REST /api/v1, outils MCP studio_*), sur la démo :
 * DemoStore pour Studio, MemoryDb pour Marketing. Aucune base, aucun réseau, aucun serveur : le code des routes
 * (handleApiRequest) est appelé directement avec des requêtes construites ici.
 *
 * Vérifie : jeton valide, signature fausse, autre clé, version changée (« Remplacer le jeton »), accès coupé, compte
 * non administrateur, désactivé ou absent refusé, jeton dans l'adresse refusé, limite de 120 requêtes par minute (429),
 * validation stricte des écritures (champ inconnu, « id » fourni, types, tailles), une lecture et une écriture par
 * ressource principale, résumé sans valeur inventée (sans données : zéros, listes vides, taux vides), aucune fuite de
 * jeton (liens de saisie, intégrations, liens publics), journal d'activité « via le cockpit (API) », outils MCP qui
 * répondent exactement comme le REST. Puis un test par correction de la revue (section « Corrections de la revue ») :
 * réglage dans app_settings (faux client Supabase : lecture, écritures conditionnelles, table absente, ancien réglage de
 * marketing_settings ignoré), jeton réservé à son créateur, limiteurs bornés, lots MCP, identifiants, pagination au-delà
 * de 1 000 lignes, fuseau de l'espace, erreurs de la base jamais rendues, mention « via le cockpit (API) ».
 * Lancer : pnpm dlx tsx scripts/cockpit-api-selfcheck.ts
 */
import { readFileSync, readdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as tk from "../src/lib/api/token";
import { SETTINGS_TABLE, SettingUnavailable, UNAVAILABLE, appSettingsSource, unavailableReason } from "../src/lib/api/setting-source";
import { FAIL_MAX, MCP_BATCH_MAX, handleApiRequest, handleCockpitMcp, parseOrigins, type HttpDeps, type McpDeps } from "../src/lib/api/http";
import { ACTIVITY_MAX, INTERNAL, KPI_ROWS_MAX, RESOURCES, RESOURCE_NAMES, VIA, apiList, apiResume, htmlToText, marketingTeam, textToHtml, toApiError, withVia, type ApiContext } from "../src/lib/api/resources";
import { boundedLimiter } from "../src/lib/api/rate-limit";
import { BriefInputError, createBriefWithConcepts } from "../src/lib/api/brief-create";
import { allPages } from "../src/lib/data/pages";
import { StoreError } from "../src/lib/data/store";
import { DbError } from "../src/lib/marketing/db";
import { eventVia } from "../src/lib/marketing/types";
import { COCKPIT_TOOLS, callCockpitTool, cockpitToolError } from "../src/lib/api/mcp-tools";
import { DemoCockpit, demoAgency } from "../src/lib/cockpit/demo-store";
import { gatherFacts } from "../src/lib/cockpit/load-core";
import { DemoStore, demoFinanceTables, demoSyncInvoice } from "../src/lib/data/demo-store";
import type { DataStore, Session } from "../src/lib/data/store";
import type { Profile } from "../src/lib/data/types";
import { recurringRevenue } from "../src/lib/data/recurring";
import { clientActivity, invoiceTotals } from "../src/lib/data/types";
import { INVOICE_ERRORS } from "../src/lib/finance/rules";
import { MemoryDb, type MemoryTables } from "../src/lib/marketing/db";
import type { Member } from "../src/lib/marketing/types";
import { redactCockpitTokens } from "../src/instrumentation";

/** Les ressources « cockpit-… » s'écrivent seulement. */
const readable = (n: string) => !!(RESOURCES[n].list || RESOURCES[n].read);
let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = "") => { if (cond) { pass++; console.log(`  ok  ${name}`); } else { fail++; console.log(`ÉCHEC ${name} ${extra}`); } };

const ADMIN = "00000000-0000-4000-8000-000000000001"; // Ibra, accès complet dans la démo
const profile = (over: Partial<Profile> = {}): Profile => ({ id: ADMIN, role: "agency", client_id: null, display_name: "Ibra", email: "ibra@demo.invalid", avatar_url: null, title: null, permissions: null, disabled_at: null, invited_by: null, created_at: "2026-01-01T00:00:00Z", ...over });
const members: Member[] = [
  { id: ADMIN, name: "Ibra", email: null, marketing_role: null, admin: true, sales: false },
  { id: "demo-setter", name: "Setter (essai)", email: null, marketing_role: "setter", admin: false, sales: true },
  { id: "demo-closer", name: "Closer (essai)", email: null, marketing_role: "closer", admin: false, sales: true },
];

const cockpitStore = new DemoCockpit(ADMIN);
function makeCtx(opts: { store?: DataStore; tables?: MemoryTables; demo?: boolean; now?: () => Date; logError?: (l: string) => void } = {}): ApiContext {
  const session: Session = { user: { id: ADMIN, email: "ibra@demo.invalid" }, profile: profile(), demo: true };
  const tables = opts.tables ?? {}, bag: Record<string, unknown> = {};
  return {
    account: { id: ADMIN, name: "Ibra" }, demo: opts.demo ?? true, appUrl: "https://studio.exemple.fr", now: opts.now ?? (() => new Date()), logError: opts.logError,
    store: opts.store ?? new DemoStore(session, { via: VIA }), studioStore: opts.store ? undefined : (via) => new DemoStore(session, { via }),
    db: withVia(new MemoryDb(tables, ADMIN, bag)), systemDb: new MemoryDb(tables, null, bag),
    members: async () => members, upcomingCalls: async () => [], timezone: async () => "Europe/Paris",
    cockpit: { store: cockpitStore, facts: (window) => gatherFacts({ store: cockpitStore, marketing: async () => demoAgency().marketing, finance: async () => demoAgency().finance }, { window }) },
  };
}

/** Les limiteurs de l'API, neufs pour chaque essai (mêmes réglages qu'en production, src/lib/api/rate-limit.ts). */
const limits = () => ({ token: boundedLimiter(200), failures: boundedLimiter(2000) });
/** Magasin Studio vide, sauf les listes fournies (résumé, fuseau). */
const storeWith = (lists: Record<string, unknown[]>) => new Proxy({} as DataStore, {
  get: (_t, k) => (k === "session" ? { user: { id: ADMIN, email: "" }, profile: profile(), demo: true } : async () => (typeof k === "string" && lists[k]) || []),
});

/**
 * Faux client Supabase (clé service) pour le réglage : des tables clé/valeur en mémoire qui suivent les règles de
 * PostgREST utiles ici (clé primaire, filtres eq cumulés, instants comparés comme des dates et rendus en « +00:00 »,
 * mise à jour qui ne touche que les lignes filtrées). `missing` : la table n'existe pas (migration 0002 pas passée).
 */
type SettingRowDb = { key: string; value: unknown; updated_at: string };
function fakeAdmin(opts: { missing?: boolean; denied?: boolean } = {}) {
  const tables: Record<string, SettingRowDb[]> = { app_settings: [], marketing_settings: [] };
  const touched: string[] = [], updateFilters: string[][] = [];
  const from = (table: string) => {
    touched.push(table);
    let op: "select" | "insert" | "update" = "select", payload: Record<string, unknown> = {};
    const filters: Array<[string, string]> = [];
    const match = (row: SettingRowDb) => filters.every(([c, v]) => (c === "key" ? row.key === v : c === "updated_at" ? Date.parse(row.updated_at) === Date.parse(v)
      : c.startsWith("value->>") ? String((row.value as Record<string, unknown> | null)?.[c.slice(8)] ?? "") === v : false));
    const run = () => {
      if (opts.missing) return { data: null, error: { code: "PGRST205", message: `Could not find the table 'public.${table}' in the schema cache` } };
      const rows = (tables[table] ??= []);
      if (op === "insert") {
        if (opts.denied) return { data: null, error: { code: "42501", message: `new row violates row-level security policy for table "${table}"` } };
        if (rows.some((x) => x.key === payload.key)) return { data: null, error: { code: "23505", message: `duplicate key value violates unique constraint "${table}_pkey"` } };
        rows.push({ ...(payload as SettingRowDb) });
        return { data: null, error: null };
      }
      const hit = rows.filter(match);
      if (op === "update") { updateFilters.push(filters.map((f) => f[0])); for (const x of hit) Object.assign(x, payload); }
      return { data: hit[0] ? { key: hit[0].key, value: JSON.parse(JSON.stringify(hit[0].value)), updated_at: hit[0].updated_at.replace("Z", "+00:00") } : null, error: null };
    };
    const b = {
      select: () => b, eq: (c: string, v: string) => { filters.push([c, v]); return b; },
      insert: (row: Record<string, unknown>) => { op = "insert"; payload = row; return b; },
      update: (row: Record<string, unknown>) => { op = "update"; payload = row; return b; },
      maybeSingle: async () => run(),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  };
  return { admin: { from } as unknown as Pick<SupabaseClient, "from">, tables, touched, updateFilters };
}

async function main() {
  const key = tk.deriveKey("cle-service-de-test-assez-longue-0123456789"), other = tk.deriveKey("une-autre-cle-service-0123456789");
  const v1 = tk.nextSetting(null, ADMIN, new Date("2026-12-01T10:00:00Z"));
  const t1 = tk.tokenFor(key, v1);

  console.log("Jeton");
  ok("format ifc_<charge>.<signature>, sûr dans un en-tête", tk.looksLikeToken(t1) && t1.startsWith("ifc_") && !/[+/=\s]/.test(t1));
  ok("créé au nom de l'administrateur, version 1, actif", v1.version === 1 && v1.enabled && v1.created_by === ADMIN && !!v1.created_at);
  ok("jeton valide : le compte du jeton", tk.tokenSubject(key, v1, t1) === ADMIN);
  ok("toujours le même jeton pour une même version (il peut être réaffiché)", tk.tokenFor(key, v1) === t1);
  const forged = t1.slice(0, -1) + (t1.endsWith("A") ? "B" : "A");
  ok("signature fausse refusée", tk.tokenSubject(key, v1, forged) === null && tk.readToken(key, forged) === null);
  ok("charge modifiée refusée (autre compte, même signature)", tk.tokenSubject(key, v1, `ifc_${Buffer.from(JSON.stringify({ sub: "autre", v: 1 })).toString("base64url")}.${t1.split(".")[1]}`) === null);
  ok("jeton d'une autre clé serveur refusé", tk.tokenSubject(other, v1, tk.tokenFor(other, v1)) === ADMIN && tk.tokenSubject(key, v1, tk.tokenFor(other, v1)) === null);
  const v2 = tk.nextSetting(v1, ADMIN), t2 = tk.tokenFor(key, v2);
  ok("« Remplacer le jeton » : version + 1, l'ancien ne marche plus", v2.version === 2 && t2 !== t1 && tk.tokenSubject(key, v2, t1) === null && tk.tokenSubject(key, v2, t2) === ADMIN);
  const off = { ...v2, enabled: false };
  ok("accès coupé : même le bon jeton est refusé ; rallumé, il remarche", tk.tokenSubject(key, off, t2) === null && tk.tokenSubject(key, { ...off, enabled: true }, t2) === ADMIN);
  ok("aucun réglage (jamais créé) : refusé", tk.tokenSubject(key, null, t1) === null);
  const byOther = tk.nextSetting(v2, "00000000-0000-4000-8000-000000000002");
  ok("remplacé par un autre administrateur : le jeton passe à son nom, l'ancien est refusé", tk.tokenSubject(key, byOther, t2) === null && tk.tokenSubject(key, byOther, tk.tokenFor(key, byOther)) === "00000000-0000-4000-8000-000000000002");
  ok("réglage illisible ou incomplet : aucun jeton", [null, "x", {}, { version: 0, created_by: ADMIN }, { version: 2.5, created_by: ADMIN }, { version: 1 }, { version: 1, created_by: "a b" }, { version: 1, created_by: ADMIN, enabled: true }, { version: 1, created_by: ADMIN, nonce: "court" }].every((r) => tk.parseSetting(r) === null));
  ok("réglage lu : la version seule ne suffit pas à fabriquer le jeton", tk.parseSetting(JSON.parse(JSON.stringify(v2)))?.version === 2 && !JSON.stringify(v2).includes(t2.split(".")[1]));
  ok("mal formés refusés (vide, préfixe, espaces, trop long)", [undefined, "", "ifc_", "Bearer x", `${t1} `, `ifc_${"a".repeat(500)}.${"b".repeat(43)}`].every((t) => !tk.looksLikeToken(t)));
  ok("comparaison en temps constant : longueurs différentes refusées sans erreur", !tk.sameSecret("abc", "abcd") && tk.sameSecret("abc", "abc"));

  console.log("Compte du jeton");
  ok("administrateur à accès complet : accepté", tk.accountAllowed(profile()));
  ok("membre limité (liste de modules) : refusé", !tk.accountAllowed(profile({ permissions: ["dashboard", "clients"] })));
  ok("compte désactivé : refusé", !tk.accountAllowed(profile({ disabled_at: "2026-11-01T00:00:00Z" })));
  ok("compte client ou commercial : refusé", !tk.accountAllowed(profile({ role: "client" })) && !tk.accountAllowed(profile({ role: "marketing", permissions: null })));
  ok("compte absent : refusé", !tk.accountAllowed(null));

  console.log("Adresse et journaux");
  ok("jeton dans l'adresse détecté (?token=, ?jeton=, ?access_token=, valeur ifc_…)", ["?token=x", "?jeton=x", "?access_token=x", `?q=${t1}`, "?Authorization=x"].every((q) => tk.tokenInUrl(new URL(`https://x.fr/api/v1/clients${q}`))));
  ok("adresse normale acceptée", !tk.tokenInUrl(new URL("https://x.fr/api/v1/clients?statut=active&limit=10")));
  ok("jeton masqué pour l'affichage (4 derniers caractères seulement)", tk.maskToken(t1).startsWith("ifc_") && tk.maskToken(t1).endsWith(t1.slice(-4)) && !tk.maskToken(t1).includes(t1.slice(4, 20)));
  const line = `erreur POST /api/v1/clients authorization: Bearer ${t1} {"token":"${t1}"}`;
  ok("jamais le jeton dans le journal (API et instrumentation)", !tk.redactTokens(line).includes(t1.slice(4, 30)) && !redactCockpitTokens(line).includes(t1.slice(4, 30)) && redactCockpitTokens(line).includes("ifc_[jeton]"));
  ok("clé du limiteur : une empreinte, jamais le jeton", !tk.rateKey(t1).includes(t1.slice(4, 20)) && tk.rateKey(t1) === tk.rateKey(t1) && tk.rateKey(t1) !== tk.rateKey(t2));
  ok("CORS : seulement les origines listées, nettoyées", JSON.stringify(parseOrigins(" https://cockpit.exemple.fr/ ,javascript:alert(1), http://localhost:5173")) === JSON.stringify(["https://cockpit.exemple.fr", "http://localhost:5173"]) && parseOrigins(undefined).length === 0);

  console.log("Authentification complète (requête par requête)");
  const accounts: Record<string, Profile> = { [ADMIN]: profile() };
  let setting: tk.CockpitSetting | null = v2;
  const ctx = makeCtx();
  const auth = (token: string) => tk.authenticate(token, { key, setting: async () => setting, account: async (id) => accounts[id] ?? null, build: async () => ctx });
  const deps = (over: Partial<HttpDeps> = {}): HttpDeps => ({ authenticate: auth, signatureOk: (t) => tk.signatureOk(key, t), limits: limits(), allowedOrigins: [], ...over });
  let d = deps();
  const call = async (method: string, path: string, body?: unknown, token: string | null = t2, headers: Record<string, string> = {}) => {
    const res = await handleApiRequest(new Request(`https://studio.exemple.fr${path}`, {
      method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    }), d);
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null, text, headers: res.headers };
  };
  let r = await call("GET", "/api/v1");
  ok("GET /api/v1 : qui est connecté et les ressources", r.status === 200 && r.json.data.compte.nom === "Ibra" && r.json.data.ressources.length === RESOURCE_NAMES.length && r.json.demo === true, String(r.status));
  ok("réponse jamais mise en cache", r.headers.get("cache-control") === "no-store");
  r = await call("GET", "/api/v1/clients", undefined, null);
  ok("sans jeton : 401, message unique en français", r.status === 401 && r.json.error.message === tk.INVALID_TOKEN && !!r.headers.get("www-authenticate"));
  r = await call("GET", "/api/v1/clients", undefined, forged);
  ok("signature fausse : 401", r.status === 401 && r.json.error.message === tk.INVALID_TOKEN);
  r = await call("GET", "/api/v1/clients", undefined, t1);
  ok("ancien jeton (remplacé) : 401", r.status === 401);
  setting = off; r = await call("GET", "/api/v1/clients");
  ok("accès coupé : 401", r.status === 401);
  setting = v2;
  accounts[ADMIN] = profile({ permissions: ["dashboard", "parametres"] }); r = await call("GET", "/api/v1/clients");
  ok("compte qui a perdu l'accès complet : 401", r.status === 401);
  accounts[ADMIN] = profile({ disabled_at: "2026-11-30T00:00:00Z" }); r = await call("GET", "/api/v1/clients");
  ok("compte désactivé : 401", r.status === 401);
  delete accounts[ADMIN]; r = await call("GET", "/api/v1/clients");
  ok("compte supprimé : 401", r.status === 401);
  accounts[ADMIN] = profile();
  r = await call("GET", `/api/v1/clients?token=${encodeURIComponent(t2)}`);
  ok("jeton dans l'adresse : refusé (400), même avec le bon en-tête", r.status === 400 && r.json.error.code === "jeton_dans_adresse");
  r = await call("GET", "/api/v1/clients");
  ok("jeton valide : 200", r.status === 200 && Array.isArray(r.json.data));
  r = await call("DELETE", "/api/v1/clients/x");
  ok("DELETE : 405 (aucune suppression)", r.status === 405 && /suppression/i.test(r.json.error.message));
  r = await call("PUT", "/api/v1/clients/x", { nom: "x" });
  ok("PUT : 405", r.status === 405);
  r = await call("OPTIONS", "/api/v1/clients", undefined, null, { origin: "https://cockpit.exemple.fr" });
  ok("CORS absent sans API_ALLOWED_ORIGINS", r.status === 204 && !r.headers.get("access-control-allow-origin"));
  d = deps({ allowedOrigins: ["https://cockpit.exemple.fr"] });
  r = await call("OPTIONS", "/api/v1/clients", undefined, null, { origin: "https://cockpit.exemple.fr" });
  const r2 = await call("GET", "/api/v1/etapes", undefined, t2, { origin: "https://autre.exemple.fr" });
  ok("CORS : origine listée acceptée, autre origine sans en-tête", r.headers.get("access-control-allow-origin") === "https://cockpit.exemple.fr" && !r2.headers.get("access-control-allow-origin"));

  console.log("Limite de débit");
  d = deps();
  const codes: number[] = [];
  for (let i = 0; i < 121; i++) codes.push((await call("GET", "/api/v1/etapes")).status);
  ok("120 requêtes par minute passent, la 121e : 429 en français", codes.slice(0, 120).every((c) => c === 200) && codes[120] === 429, JSON.stringify(codes.slice(118)));
  r = await call("GET", "/api/v1/etapes");
  ok("429 : message français et Retry-After", r.status === 429 && /120 requêtes par minute/.test(r.json.error.message) && r.headers.get("retry-after") === "60");
  d = deps();

  console.log("Validation des écritures");
  r = await call("POST", "/api/v1/clients", { nom: "Client X", couleur: "rouge" });
  ok("champ inconnu refusé (400) avec son nom", r.status === 400 && r.json.error.code === "entree_invalide" && r.json.error.message.includes("« couleur »"));
  r = await call("POST", "/api/v1/clients", { nom: "Client X", id: "pirate" });
  ok("« id » fourni refusé (400)", r.status === 400 && r.json.error.message.includes("« id »"));
  r = await call("POST", "/api/v1/taches", { titre: "T", created_at: "2020-01-01", created_by: "x" });
  ok("champ interne (created_at, created_by) refusé", r.status === 400 && r.json.error.message.includes("created_at"));
  r = await call("POST", "/api/v1/clients", { secteur: "x" });
  ok("champ obligatoire manquant : 400 en français", r.status === 400 && r.json.error.message === "« nom » est obligatoire.", r.text);
  r = await call("POST", "/api/v1/clients", { nom: "x".repeat(121) });
  ok("texte trop long : 400", r.status === 400 && /120 caractères au plus/.test(r.json.error.message));
  r = await call("POST", "/api/v1/clients", { nom: 42 });
  ok("mauvais type : 400", r.status === 400 && /texte attendu/.test(r.json.error.message));
  r = await call("POST", "/api/v1/factures", { client_id: "x", lignes: [{ libelle: "a", quantite: 0, prix_unitaire_ht: 1, tva_pct: 20 }] });
  ok("quantité nulle refusée", r.status === 400 && /supérieur à 0/.test(r.json.error.message), r.text);
  r = await call("POST", "/api/v1/clients", "{nom:", t2);
  ok("JSON invalide : 400", r.status === 400 && r.json.error.message === "JSON invalide.");
  r = await call("POST", "/api/v1/clients", [{ nom: "x" }]);
  ok("tableau au lieu d'un objet : 400", r.status === 400);
  r = await call("GET", "/api/v1/clients?couleur=rouge");
  ok("filtre inconnu refusé", r.status === 400 && r.json.error.message.includes("« couleur »"));
  r = await call("GET", "/api/v1/clients?limit=201");
  ok("limit > 200 refusé", r.status === 400);
  r = await call("PATCH", "/api/v1/clients/inconnu", { nom: "x" });
  ok("fiche inconnue : 404 en français", r.status === 404 && r.json.error.message === "Client introuvable.");
  r = await call("GET", "/api/v1/inconnue");
  ok("ressource inconnue : 404", r.status === 404);

  console.log("Studio : une lecture et une écriture par ressource");
  for (const n of RESOURCE_NAMES) {
    const res = await call("GET", `/api/v1/${n}`), want = readable(n) ? 200 : 405;
    ok(`GET /api/v1/${n} : ${want}`, res.status === want, `${res.status} ${res.text.slice(0, 200)}`);
  }
  r = await call("POST", "/api/v1/clients", { nom: "  Maison\u0000 Test​  ", honoraires_mensuels: 3000, etape: "in_progress" });
  const cid = r.json?.data?.id;
  ok("POST /clients : 201, texte nettoyé, étape posée, statut suivi (actif)", r.status === 201 && r.json.data.nom === "Maison Test" && r.json.data.etape === "in_progress" && r.json.data.statut === "active", r.text.slice(0, 300));
  r = await call("PATCH", `/api/v1/clients/${cid}`, { sante: "attention", notes_suivi: "Relancer lundi." });
  ok("PATCH /clients/{id}", r.status === 200 && r.json.data.sante === "attention" && r.json.data.notes_suivi === "Relancer lundi.");
  r = await call("POST", `/api/v1/clients/${cid}/archiver`);
  ok("POST /clients/{id}/archiver puis désarchiver", r.status === 200 && r.json.data.statut === "archived" && (await call("POST", `/api/v1/clients/${cid}/desarchiver`)).json.data.statut === "active");
  r = await call("POST", "/api/v1/briefs", { client_id: cid, titre: "01 · Test", type: "video", mois: "2026-12", concepts: [{ titre: "Hook", concept: "Face cam", hooks: ["Tu fais ça ?"] }] });
  const bid = r.json?.data?.id;
  ok("POST /briefs : en rédaction, avec ses concepts", r.status === 201 && r.json.data.statut === "redaction" && r.json.data.concepts[0].contenu.hooks[0] === "Tu fais ça ?", r.text.slice(0, 300));
  r = await call("POST", `/api/v1/briefs/${bid}/transition`, { statut: "attente_ibra" });
  ok("POST /briefs/{id}/transition", r.status === 200 && r.json.data.statut === "attente_ibra");
  r = await call("POST", `/api/v1/briefs/${bid}/transition`, { statut: "valide" });
  ok("transition impossible : 409 expliqué", r.status === 409 && /attente_client/.test(r.json.error.message));
  r = await call("POST", "/api/v1/taches", { titre: "Bilan mensuel", priorite: "haute", client_id: cid, echeance: "2026-12-05" });
  const tid = r.json?.data?.id;
  ok("POST /taches", r.status === 201 && r.json.data.statut === "a_faire");
  r = await call("PATCH", `/api/v1/taches/${tid}`, { statut: "termine" });
  ok("PATCH /taches/{id} (terminée)", r.status === 200 && r.json.data.statut === "termine");
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10); // dates relatives : ce contrôle passe encore l'an prochain
  r = await call("POST", "/api/v1/factures", { client_id: cid, lignes: [{ libelle: "Retainer", quantite: 1, prix_unitaire_ht: 2500, tva_pct: 20 }], echeance: inDays(30) });
  const fid = r.json?.data?.id;
  ok("POST /factures : toujours en brouillon, totaux calculés, numéro provisoire jamais montré", r.status === 201 && r.json.data.statut === "brouillon" && r.json.data.total_ttc === 3000 && r.json.data.numero === "Brouillon" && r.json.data.state === "brouillon" && r.json.data.due === 0);
  r = await call("PATCH", `/api/v1/factures/${fid}`, { statut: "envoyee" });
  ok("PATCH /factures/{id} (statut) : numéro définitif, tout reste dû", r.status === 200 && r.json.data.statut === "envoyee" && /^F-\d{4}-\d{4}$/.test(r.json.data.numero) && r.json.data.state === "envoyee" && r.json.data.due === 3000 && r.json.data.paid === 0 && r.json.data.credited === 0, r.text.slice(0, 300));
  // Mêmes règles et mêmes messages que Studio : contenu figé une fois émise, notes et échéance modifiables.
  r = await call("PATCH", `/api/v1/factures/${fid}`, { lignes: [{ libelle: "Autre", quantite: 1, prix_unitaire_ht: 1, tva_pct: 20 }] });
  ok("facture émise : contenu figé, 409 avec le message de Studio", r.status === 409 && r.json.error.message === INVOICE_ERRORS.invoice_locked, r.text);
  r = await call("PATCH", `/api/v1/factures/${fid}`, { notes: "Virement sous 30 jours", echeance: inDays(60) });
  ok("facture émise : notes et échéance restent modifiables", r.status === 200 && r.json.data.notes === "Virement sous 30 jours" && r.json.data.echeance === inDays(60));
  demoFinanceTables().payments.push({ id: "pay-api", invoice_id: fid, amount: 1000, paid_on: inDays(0), method: "virement", reference: null, note: null, created_by: null, created_at: `${inDays(0)}T10:00:00Z` });
  r = await call("GET", `/api/v1/factures/${fid}`);
  ok("acompte saisi dans Finance : state, paid, due", r.json.data.state === "partielle" && r.json.data.state_libelle === "Payée en partie" && r.json.data.paid === 1000 && r.json.data.due === 2000, r.text.slice(0, 300));
  r = await call("GET", "/api/v1/factures?state=partielle");
  ok("GET /factures filtré par état calculé", r.status === 200 && r.json.pagination.total === 1 && r.json.data[0].id === fid);
  r = await call("GET", "/api/v1/factures?state=zzz");
  ok("état inconnu : 400 avec les valeurs possibles", r.status === 400 && /en_retard/.test(r.json.error.message));
  r = await call("PATCH", `/api/v1/factures/${fid}`, { statut: "brouillon" });
  ok("un paiement y est rattaché : pas de retour en brouillon (409)", r.status === 409 && r.json.error.message === INVOICE_ERRORS.invoice_has_payments);
  demoFinanceTables().payments.splice(0); demoSyncInvoice(fid);
  r = await call("POST", "/api/v1/factures", { client_id: cid });
  const vide = r.json.data.id;
  r = await call("PATCH", `/api/v1/factures/${vide}`, { statut: "envoyee" });
  ok("émettre une facture sans ligne : 400 qui dit quoi compléter", r.status === 400 && r.json.error.message === INVOICE_ERRORS.invoice_no_line, r.text);
  r = await call("PATCH", `/api/v1/factures/${vide}`, { statut: "annulee" });
  ok("un brouillon s'abandonne", r.status === 200 && r.json.data.state === "annulee" && r.json.data.numero === "Brouillon");
  r = await call("POST", "/api/v1/factures", { client_id: cid, type: "devis", lignes: [{ libelle: "Sprint", quantite: 1, prix_unitaire_ht: 1000, tva_pct: 20 }] });
  const devis = r.json.data.id;
  await call("PATCH", `/api/v1/factures/${devis}`, { statut: "envoyee" });
  r = await call("PATCH", `/api/v1/factures/${devis}`, { statut: "payee" });
  ok("un devis est « Accepté », jamais « Payée », et ne compte pas dans le reste dû", r.status === 200 && r.json.data.state_libelle === "Accepté" && r.json.data.statut_libelle === "Accepté" && r.json.data.due === 0 && /^D-/.test(r.json.data.numero), r.text.slice(0, 300));
  r = await call("POST", "/api/v1/livrables", { client_id: cid, titre: "Batch", type: "video", mois: "2026-12", elements: [{ nom: "V1", duree_sec: 30 }, { nom: "V2", duree_sec: 15 }] });
  ok("POST /livrables : durée totale des éléments", r.status === 201 && r.json.data.duree_sec === 45 && r.json.data.statut === "en_controle");
  r = await call("POST", `/api/v1/livrables/${r.json.data.id}/transition`, { statut: "attente_client" });
  ok("POST /livrables/{id}/transition", r.status === 200 && r.json.data.statut === "attente_client");
  r = await call("POST", "/api/v1/documents", { titre: "CR", contenu: "Point.\n\n<script>alert(1)</script>" });
  ok("POST /documents : contenu échappé (aucun HTML injecté)", r.status === 201 && !r.json.data.contenu_html.includes("<script>") && r.json.data.contenu_texte.includes("<script>alert(1)</script>"));
  r = await call("POST", "/api/v1/connaissances", { titre: "Objection prix", categorie: "objection", contenu: "Coût par client signé." });
  ok("POST /connaissances", r.status === 201 && r.json.data.categorie === "objection");
  r = await call("POST", "/api/v1/planning", { titre: "Tournage", type: "tournage", debut: "2026-12-08T09:00:00+01:00", fin: "2026-12-08T08:00:00+01:00" });
  ok("POST /planning : fin avant début refusée", r.status === 400);
  r = await call("POST", "/api/v1/planning", { titre: "Tournage", type: "tournage", debut: "2026-12-08T09:00:00+01:00" });
  ok("POST /planning", r.status === 201 && r.json.data.debut === "2026-12-08T08:00:00.000Z");
  const acts = (await call("GET", "/api/v1/activite?limit=60")).json.data as Array<{ resume: string }>;
  ok("journal d'activité : écritures marquées « via le cockpit (API) »", acts.some((a) => a.resume === `Maison Test créé · onboarding · ${VIA}`) && acts.some((a) => a.resume.startsWith("F-") && a.resume.endsWith(VIA)), JSON.stringify(acts.slice(0, 3)));
  ok("journal : jamais un numéro provisoire", acts.some((a) => a.resume === `Facture créée en brouillon · ${VIA}`) && acts.some((a) => a.resume === `Devis créé en brouillon · ${VIA}`) && acts.some((a) => /^D-\S+ accepté · /.test(a.resume)) && acts.every((a) => !/Brouillon-/.test(a.resume)), acts.map((a) => a.resume).join(" | ").slice(0, 600));

  console.log("Marketing : une lecture et une écriture par ressource");
  r = await call("POST", "/api/v1/prospects", { nom: "Paul Durand", email: "PAUL@exemple.fr", valeur: 4000, etape: "audit_reserve", setter_id: "demo-setter" });
  const pid = r.json?.data?.id;
  ok("POST /prospects : contact et affaire, étape, setter", r.status === 201 && r.json.data.email === "paul@exemple.fr" && r.json.data.etape_cle === "audit_reserve" && r.json.data.setter === "Setter (essai)", r.text.slice(0, 300));
  r = await call("PATCH", `/api/v1/prospects/${pid}`, { etape: "proposition", closer_id: "demo-closer", montant_signe: 3500, notes: "Proposition envoyée." });
  const chrono = r.json?.data?.chronologie ?? [];
  ok("PATCH /prospects/{id} : étape, closer, montant, notes, dans la chronologie (auteur, mention du cockpit)",
    r.status === 200 && r.json.data.etape_cle === "proposition" && r.json.data.closer === "Closer (essai)" && ["etape", "attribution", "appel", "note"].every((k) => chrono.some((e: { type: string }) => e.type === k))
    && chrono.every((e: { auteur_id: string; donnees: { via?: string } }) => e.auteur_id === ADMIN && e.donnees.via === "cockpit (API)"), r.text.slice(0, 300));
  r = await call("PATCH", `/api/v1/prospects/${pid}`, { setter_id: "inconnu" });
  ok("attribution à un inconnu refusée", r.status === 400 && /équipe/.test(r.json.error.message));
  r = await call("POST", `/api/v1/prospects/${pid}/note`, { texte: "Appel positif." });
  ok("POST /prospects/{id}/note", r.status === 200 && r.json.data.chronologie[0].donnees.texte === "Appel positif.");
  r = await call("POST", "/api/v1/contacts", { nom: "Julie", email: "julie@exemple.fr", etiquettes: ["webinar", "webinar"] });
  ok("POST /contacts (étiquettes dédoublonnées)", r.status === 201 && JSON.stringify(r.json.data.etiquettes) === '["webinar"]');
  r = await call("PATCH", `/api/v1/contacts/${r.json.data.id}`, { entreprise: "Martin & Co" });
  ok("PATCH /contacts/{id}", r.status === 200 && r.json.data.entreprise === "Martin & Co");
  r = await call("POST", "/api/v1/taches-marketing", { prospect_id: pid, type: "relance", assigne_id: "demo-closer", echeance: "2026-12-04T10:00:00Z" });
  ok("POST /taches-marketing", r.status === 201 && r.json.data.assigne === "Closer (essai)");
  r = await call("PATCH", `/api/v1/taches-marketing/${r.json.data.id}`, { statut: "faite" });
  ok("PATCH /taches-marketing/{id} (faite)", r.status === 200 && r.json.data.statut === "faite" && !!r.json.data.faite_le);
  r = await call("GET", "/api/v1/prospects?etape=proposition");
  ok("GET /prospects filtré par étape", r.status === 200 && r.json.pagination.total === 1);

  console.log("Prospect signé : client dans Studio");
  {
    const studioClients = async () => (await call("GET", "/api/v1/clients?archives=oui&limit=100")).json.pagination.total as number;
    const before = await studioClients();
    r = await call("GET", `/api/v1/prospects/${pid}`);
    ok("fiche pas encore signée : client_studio vide (null)", r.status === 200 && r.json.data.client_studio === null);
    r = await call("PATCH", `/api/v1/prospects/${pid}`, { issue: "signe", montant_signe: 4200 });
    const linked = r.json?.data?.client_studio;
    ok("PATCH « issue: signe » : client créé dans Studio, en Onboarding, rendu sur la fiche", r.status === 200 && r.json.data.etape_cle === "gagne" && r.json.data.montant_signe === 4200
      && !!linked && Object.keys(linked).join() === "id,nom,etape" && linked.nom === "Paul Durand" && linked.etape === "onboarding" && await studioClients() === before + 1, r.text.slice(0, 300));
    r = await call("GET", `/api/v1/clients/${linked.id}`);
    ok("… le même client dans GET /clients/{id}", r.status === 200 && r.json.data.nom === "Paul Durand" && r.json.data.email_contact === "paul@exemple.fr" && r.json.data.segment === "autre" && r.json.data.etape === linked.etape, r.text.slice(0, 300));
    r = await call("GET", `/api/v1/taches?client_id=${linked.id}`);
    ok("… avec ses 4 tâches d'onboarding", r.status === 200 && r.json.pagination.total === 4);
    const log = (await call("GET", "/api/v1/activite?limit=50")).json.data as Array<{ resume: string }>;
    ok("… et le journal de Studio dit d'où il vient (closer, puis cockpit)", log.some((a) => a.resume === `Paul Durand créé · onboarding · via IconFlow Marketing (signé par Closer (essai)) · ${VIA}`), JSON.stringify(log.slice(0, 4)));
    await call("PATCH", `/api/v1/prospects/${pid}`, { issue: "non_signe" });
    r = await call("PATCH", `/api/v1/prospects/${pid}`, { issue: "signe" });
    const both = await call("PATCH", `/api/v1/prospects/${pid}`, { etape: "perdu", issue: "signe" });
    ok("« perdu » et « signe » ensemble : 400, une phrase simple", both.status === 400 && both.text.includes("perdue et signée"), both.text.slice(0, 200));
    ok("signer à nouveau : même client, rien de plus", r.json.data.client_studio.id === linked.id && await studioClients() === before + 1);
    r = await call("POST", "/api/v1/prospects", { nom: "Marie Martin", email: "PAUL@Exemple.fr", etape: "gagne" });
    const other = r.json?.data;
    ok("création directe à « gagne », même e-mail : issue « signe », relié au même client", r.status < 300 && other.id !== pid && other.issue === "signe" && other.client_studio?.id === linked.id && await studioClients() === before + 1, r.text.slice(0, 300));
    r = await call("POST", "/api/v1/prospects", { nom: "Paul Durand", email: "autre@exemple.fr" });
    const twin = r.json.data.id;
    r = await call("PATCH", `/api/v1/prospects/${twin}`, { etape: "gagne" });
    ok("étape « gagne », même nom et autre e-mail : signé, rien n'est deviné (client_studio null)", r.status === 200 && r.json.data.issue === "signe" && r.json.data.client_studio === null && await studioClients() === before + 1);
    r = await call("POST", "/api/v1/prospects", { email: "sans.nom@exemple.fr", etape: "gagne" });
    const nameless = r.json.data;
    ok("sans nom ni entreprise : signé, aucun client créé", r.status === 201 && nameless.issue === "signe" && nameless.client_studio === null && await studioClients() === before + 1);
    await call("PATCH", `/api/v1/contacts/${nameless.contact_id}`, { entreprise: "Maison Sans Nom" });
    r = await call("GET", `/api/v1/prospects/${nameless.id}`);
    ok("… l'entreprise ajoutée au contact : le client est créé", r.json.data.client_studio?.nom === "Maison Sans Nom" && await studioClients() === before + 2, r.text.slice(0, 300));
    await ctx.store.deleteClient(r.json.data.client_studio.id);
    r = await call("GET", `/api/v1/prospects/${nameless.id}`);
    ok("client supprimé dans Studio : la fiche reste lisible, client_studio null", r.status === 200 && r.json.data.issue === "signe" && r.json.data.client_studio === null);
    r = await call("PATCH", `/api/v1/prospects/${pid}`, { client_studio: null });
    ok("client_studio en lecture seule : refusé à l'écriture", r.status === 400);
    // Studio en panne : la signature passe, l'erreur est notée sans rien rendre à l'appelant.
    const lines: string[] = [], down = makeCtx({ logError: (l) => lines.push(l) });
    down.studioStore = () => new Proxy({} as DataStore, { get: (_t, k) => (k === "then" ? undefined : async () => { throw new Error("Studio injoignable"); }) });
    d = deps({ authenticate: async () => down });
    r = await call("POST", "/api/v1/prospects", { nom: "Panne Studio", email: "panne@exemple.fr", etape: "gagne", valeur: 100 });
    ok("Studio en panne : la signature est enregistrée, l'erreur est notée côté serveur", r.status === 201 && r.json.data.issue === "signe" && r.json.data.client_studio === null && !r.text.includes("injoignable") && lines.some((l) => l.includes("Studio injoignable")), r.text.slice(0, 300));
    // Réglage coupé : une proposition, aucun client.
    const off2 = makeCtx();
    await off2.systemDb.saveSetting("automations", { signed: { create_client: false } });
    d = deps({ authenticate: async () => off2 });
    r = await call("POST", "/api/v1/prospects", { nom: "Réglage Coupé", email: "coupe@exemple.fr", etape: "gagne" });
    const waiting = await off2.systemDb.list<{ prospect_id: string; status: string }>("marketing_client_proposals");
    ok("réglage désactivé : une proposition en attente, aucun client", r.status === 201 && r.json.data.client_studio === null && waiting.length === 1 && waiting[0].status === "en_attente" && await studioClients() === before + 1);
    d = deps();
    r = await call("PATCH", `/api/v1/prospects/${pid}`, { etape: "proposition", issue: null });
    ok("sortir de « gagne » ne supprime pas le client", r.status === 200 && r.json.data.client_studio?.id === linked.id);
  }

  console.log("Résumé du fondateur : rien d'inventé");
  const empty = new Proxy({} as DataStore, { get: (_t, k) => (k === "session" ? { user: { id: ADMIN, email: "" }, profile: profile(), demo: true } : async () => []) });
  const bare = await apiResume(makeCtx({ store: empty, demo: false }));
  const nums: number[] = [];
  // Les chiffres des données, pas ceux de la période (« jours » : 30).
  const walk = (v: unknown) => { if (typeof v === "number") nums.push(v); else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => { if (k !== "periode") walk(x); }); };
  walk({ s: bare.studio, k: bare.marketing.kpi_declares, a: bare.marketing.appels_a_venir.nombre, p: bare.marketing.prospects.ouverts });
  ok("sans données : tous les chiffres à 0", nums.length > 20 && nums.every((n) => n === 0), JSON.stringify(nums));
  ok("sans données : taux et moyennes vides (null), jamais 0 % inventé", bare.marketing.kpi_declares.taux_closing === null && bare.studio.revenus_recurrents.honoraire_moyen === null);
  ok("sans données : listes vides", bare.marketing.appels_a_venir.prochains.length === 0 && bare.studio.clients.par_etape.length === 0);
  ok("hors démo : aucun avertissement de démonstration", !("avertissement" in bare));
  ok("chaque bloc indique sa période", [bare.studio.clients, bare.studio.facturation.encaisse_ce_mois, bare.studio.facturation.a_encaisser, bare.studio.revenus_recurrents, bare.studio.validations, bare.studio.taches, bare.marketing.prospects, bare.marketing.kpi_declares, bare.marketing.appels_a_venir].every((b) => !!b.periode));
  const demoCtx = ctx;
  const full = await apiResume(demoCtx);
  const [clientsAll, invoices] = await Promise.all([demoCtx.store.clients({ includeArchived: false }), demoCtx.store.invoices()]);
  // Rien n'est payé en partie ici : le reste dû est le total des factures émises et pas payées, retards compris.
  const pending = invoices.filter((i) => i.type === "facture" && (i.status === "envoyee" || i.status === "en_retard")), late = pending.filter((i) => i.due_date < full.studio.facturation.a_encaisser.periode.jour);
  ok("démo : marqué comme données de démonstration", typeof full.avertissement === "string" && /démonstration/.test(full.avertissement));
  ok("revenus récurrents : même calcul que Facturation › Revenus récurrents", full.studio.revenus_recurrents.mensuel === recurringRevenue(clientsAll).mrr);
  ok("à encaisser : reste dû des factures émises, en retard compris", pending.length > 0 && Math.abs(full.studio.facturation.a_encaisser.montant_ttc - pending.reduce((a, i) => a + invoiceTotals(i).ttc, 0)) < 0.01 && full.studio.facturation.a_encaisser.factures === pending.length);
  ok("en retard : échéance passée et reste dû, sans statut posé à la main", late.length > 0 && full.studio.facturation.en_retard.factures === late.length && full.studio.facturation.a_encaisser.dont_echeance_passee === late.length && Math.abs(full.studio.facturation.en_retard.montant_ttc - late.reduce((a, i) => a + invoiceTotals(i).ttc, 0)) < 0.01);
  ok("prospects ouverts comptés depuis le pipeline", full.marketing.prospects.ouverts === 1);

  console.log("KPI déclarés et fuites");
  const tables: MemoryTables = {
    marketing_kpi_entries: [{ id: "e1", profile_id: "demo-closer", day: new Date().toISOString().slice(0, 10), metrics: { rdv_prevus: 5, show_up: 4, no_show: 1, pitchs: 3, closes: 2, cash: 3000, ca_signe: 5000 }, note: null }],
    marketing_kpi_people: [{ id: "lp1", name: "Léa (lien)", email: "lea@exemple.fr", phone: "0600000000", role: "setter", token: "JETON-SECRET-DU-LIEN-0123456789abcdef", active: true, last_entry_at: null }],
    marketing_kpi_person_entries: [{ id: "pe1", person_id: "lp1", day: new Date().toISOString().slice(0, 10), metrics: { appels: 40, decroches: 12 }, note: null }],
  };
  const kctx = makeCtx({ tables });
  const k = await apiList(kctx, "kpi", { jours: 30 });
  const kd = k.data as { closers: { total: { closes: number; taux_closing: number | null; cash_collecte: number } }; setters: { total: { appels_passes: number } }; liens_de_saisie: Array<Record<string, unknown>> };
  ok("closers : closes, cash, taux de closing (closes ÷ show-up), comme closer-report", kd.closers.total.closes === 2 && kd.closers.total.cash_collecte === 3000 && kd.closers.total.taux_closing === 50);
  ok("setters : chiffres des liens de saisie comptés", kd.setters.total.appels_passes === 40);
  const kjson = JSON.stringify(k);
  ok("jamais le jeton ni les coordonnées d'un lien de saisie", !kjson.includes("JETON-SECRET") && !kjson.includes("lea@exemple.fr") && !kjson.includes("0600000000") && JSON.stringify(Object.keys(kd.liens_de_saisie[0]).sort()) === JSON.stringify(["actif", "derniere_saisie", "id", "nom", "role"]));
  const store = demoCtx.store;
  await store.saveIntegration({ client_id: cid, provider: "meta", account_id: "act_1", access_token: "JETON-META-SECRET-42" });
  const pub = await store.publishBrief(bid);
  const dump: string[] = [JSON.stringify(await apiResume(demoCtx))];
  for (const n of RESOURCE_NAMES) if (readable(n)) dump.push(JSON.stringify(await apiList(demoCtx, n, RESOURCES[n].read ? {} : { limit: 200 })));
  dump.push(JSON.stringify(await callCockpitTool(demoCtx, "studio_lire", { ressource: "briefs", id: bid })));
  const all = dump.join("\n");
  ok("aucune réponse n'expose un jeton d'intégration, un lien public ou un mot de passe", !all.includes("JETON-META-SECRET-42") && !!pub.public_token && !all.includes(pub.public_token!) && !/"(access_token|public_token|password|integrationToken|token)"\s*:/.test(all));

  console.log("MCP : les mêmes réponses que le REST");
  ok("outils studio_* déclarés (résumé, lister, lire, créer, modifier, action, aide)", ["studio_resume", "studio_lister", "studio_lire", "studio_creer", "studio_modifier", "studio_action", "studio_aide"].every((n) => COCKPIT_TOOLS.some((t) => t.name === n)));
  const rest = (await call("GET", "/api/v1/clients?limit=3")).json;
  const mcp = JSON.parse(JSON.stringify(await callCockpitTool(ctx, "studio_lister", { ressource: "clients", limit: 3 })));
  ok("studio_lister = GET /api/v1/clients", JSON.stringify(rest) === JSON.stringify(mcp));
  const restOne = (await call("GET", `/api/v1/prospects/${pid}`)).json;
  ok("studio_lire = GET /api/v1/prospects/{id}", JSON.stringify(restOne) === JSON.stringify(await callCockpitTool(ctx, "studio_lire", { ressource: "prospects", id: pid })));
  const restRes = (await call("GET", "/api/v1/resume")).json, mcpRes = JSON.parse(JSON.stringify(await callCockpitTool(ctx, "studio_resume", {})));
  delete restRes.data.genere_le; delete mcpRes.data.genere_le;
  for (const x of [restRes, mcpRes]) { delete x.data.marketing.appels_a_venir.periode; }
  ok("studio_resume = GET /api/v1/resume", JSON.stringify(restRes) === JSON.stringify(mcpRes));
  const created = await callCockpitTool(ctx, "studio_creer", { ressource: "taches", donnees: { titre: "Via MCP" } });
  ok("studio_creer : même validation et même réponse", (created.data as { titre: string }).titre === "Via MCP");
  let mcpErr = "";
  try { await callCockpitTool(ctx, "studio_creer", { ressource: "clients", donnees: { nom: "X", id: "pirate" } }); } catch (e) { mcpErr = (e as Error).message; }
  ok("studio_creer : « id » refusé avec le même message", mcpErr.includes("« id »"));
  const moved = await callCockpitTool(ctx, "studio_action", { ressource: "taches", id: (created.data as { id: string }).id, action: "deplacer", donnees: { statut: "en_cours" } });
  ok("studio_action (déplacer une tâche)", (moved.data as { statut: string }).statut === "en_cours");
  const upd = await callCockpitTool(ctx, "studio_modifier", { ressource: "prospects", id: pid, donnees: { valeur: 5000 } });
  ok("studio_modifier", (upd.data as { valeur: number }).valeur === 5000);

  console.log("Corrections de la revue");
  d = deps();
  const session0: Session = { user: { id: ADMIN, email: "ibra@demo.invalid" }, profile: profile(), demo: true };
  const authSrc = readFileSync("src/lib/api/auth-server.ts", "utf8");
  const migrations = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).map((f) => readFileSync(`supabase/migrations/${f}`, "utf8")).join("\n");
  const fakeToken = () => `ifc_${randomBytes(30).toString("base64url")}.${randomBytes(32).toString("base64url")}`;

  // 1. Réglage du jeton hors de portée d'un membre « Réglages marketing » : app_settings, écrit par la clé service seulement.
  {
    const sourceSrc = readFileSync("src/lib/api/setting-source.ts", "utf8"), tokenSrc = readFileSync("src/lib/api/token.ts", "utf8");
    const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    ok("#1 réglage du jeton dans app_settings ; marketing_settings n'est plus ni lue ni écrite (aucun db.setting / saveSetting)",
      SETTINGS_TABLE === "app_settings" && /appSettingsSource\(admin/.test(authSrc) && [authSrc, sourceSrc, tokenSrc].every((x) => !/marketing_settings|saveSetting\(|[dD]b\.setting\(/.test(code(x))));
    // Toutes les migrations : RLS activée sur app_settings, une seule politique (lecture agence), jamais d'écriture ni de RLS coupée.
    const policies = [...migrations.matchAll(/create policy\s+(\w+)\s+on\s+public\.app_settings\s+for\s+(\w+)/gi)].map((m) => `${m[1]}:${m[2].toLowerCase()}`);
    ok("#1 RLS (toutes les migrations) : app_settings en lecture seule pour l'agence, aucune politique d'écriture ; marketing_settings écrivable par module",
      /alter table public\.app_settings enable row level security/.test(migrations) && !/app_settings (disable|no force) row level security/i.test(migrations)
      && [...new Set(policies)].join() === "settings_agency_read:select" && !/\('app_settings'\s*,/.test(migrations) && !/grant[^;]*on[^;]*app_settings/i.test(migrations)
      && /create policy mkt_settings_write on public\.marketing_settings for all/.test(migrations), policies.join());

    const fake = fakeAdmin(), logs: string[] = [];
    // Ancien réglage resté dans marketing_settings (version précédente), au nom de l'administrateur, « actif ».
    const legacy = { enabled: true, version: 1, created_by: ADMIN, created_at: "2026-11-01T00:00:00.000Z" };
    fake.tables.marketing_settings.push({ key: tk.SETTING_KEY, value: { ...legacy, nonce: tk.newNonce() }, updated_at: "2026-11-01T00:00:00.000Z" });
    const src = appSettingsSource(fake.admin, (l) => logs.push(l));
    ok("#1 ancien réglage resté dans marketing_settings : jamais lu, aucun jeton accepté", (await tk.readSettingFrom(src)) === null
      && (await tk.authenticate(tk.tokenFor(key, { ...legacy, nonce: (fake.tables.marketing_settings[0].value as { nonce: string }).nonce }), { key, setting: () => tk.readSettingFrom(src), account: async () => profile(), build: async () => "ok" })) === null
      && fake.touched.every((t) => t === "app_settings"));
    const made = await tk.issueSetting(src, ADMIN);
    const stored = fake.tables.app_settings[0];
    ok("#1 « Créer le jeton » : une ligne « cockpit_api » dans app_settings, relue à l'identique", fake.tables.app_settings.length === 1 && stored.key === "cockpit_api" && JSON.stringify(await tk.readSettingFrom(src)) === JSON.stringify(made)
      && fake.touched.every((t) => t === "app_settings") && fake.tables.marketing_settings.length === 1);
    // Ce qu'un membre de l'agence peut lire (la RLS autorise la lecture de la ligne) ne suffit pas à fabriquer le jeton.
    const readable = JSON.stringify(stored), real = tk.tokenFor(key, made);
    const guesses = [tk.DEMO_SECRET, "", readable, made.nonce, ADMIN, `${made.nonce}${made.version}`, "cle-publique-anon-0123456789abcdef"].map((g) => tk.tokenFor(tk.deriveKey(g), made));
    ok("#1 valeur lisible par un membre : ni le jeton ni sa signature, et aucun jeton fabriqué sans la clé du serveur n'est accepté",
      !readable.includes(real) && !readable.includes(real.split(".")[1]) && JSON.stringify(Object.keys(stored.value as object).sort()) === JSON.stringify(["created_at", "created_by", "enabled", "nonce", "version"])
      && guesses.every((g) => g !== real && tk.tokenSubject(key, made, g) === null) && tk.tokenSubject(key, made, real) === ADMIN);
    // Jeton à l'ancien format (sans nombre aléatoire), même bien signé : refusé.
    const oldBody = Buffer.from(JSON.stringify({ sub: ADMIN, v: made.version })).toString("base64url");
    const { createHmac } = await import("node:crypto");
    const oldToken = `ifc_${oldBody}.${createHmac("sha256", key).update(`cockpit-api:${oldBody}`, "utf8").digest("base64url")}`;
    ok("#1 jeton à l'ancien format (sans nombre aléatoire), signé avec la bonne clé : refusé", tk.looksLikeToken(oldToken) && tk.readToken(key, oldToken) === null && tk.tokenSubject(key, made, oldToken) === null);

    // Table absente (migration 0002 pas passée) : message clair qui nomme la migration, jamais le texte de la base.
    const none = appSettingsSource(fakeAdmin({ missing: true }).admin, (l) => logs.push(l));
    let miss: unknown = null;
    try { await tk.readSettingFrom(none); } catch (e) { miss = e; }
    let missWrite: unknown = null;
    try { await tk.issueSetting(none, ADMIN); } catch (e) { missWrite = e; }
    ok("#1 table app_settings absente : message clair qui nomme la migration 0002, détail au journal seulement",
      miss instanceof SettingUnavailable && miss.reason === "table" && miss.message === UNAVAILABLE.table && /supabase\/migrations\/0002_studio_v2\.sql/.test(miss.message) && /« app_settings »/.test(miss.message)
      && !/schema cache|PGRST/.test(miss.message) && missWrite instanceof SettingUnavailable && missWrite.reason === "table" && logs.some((l) => l.includes("PGRST205")), String(miss));
    ok("#1 raisons d'indisponibilité : table absente (42P01, PGRST205), écriture refusée (42501), base injoignable",
      unavailableReason({ code: "42P01", message: 'relation "public.app_settings" does not exist' }) === "table" && unavailableReason({ code: "PGRST205", message: "x" }) === "table"
      && unavailableReason({ code: "42501", message: "permission denied for table app_settings" }) === "refus" && unavailableReason({ code: "", message: "TypeError: fetch failed" }) === "base"
      && Object.values(UNAVAILABLE).every((m) => m.startsWith("L'accès API n'est pas disponible")));
    let denied: unknown = null;
    try { await tk.issueSetting(appSettingsSource(fakeAdmin({ denied: true }).admin), ADMIN); } catch (e) { denied = e; }
    ok("#1 écriture refusée par la base (mauvaise clé) : expliqué, jamais le texte de la base", denied instanceof SettingUnavailable && denied.reason === "refus" && !/row-level|policy/.test(denied.message));
    const cardSrc1 = readFileSync("src/app/(studio)/studio/parametres/_cockpit-api.tsx", "utf8");
    ok("#1 carte : la raison de l'indisponibilité est affichée telle que le serveur l'explique", /card\.state === "unavailable"[\s\S]{0,400}\{card\.message\}/.test(cardSrc1) && /unavailable\(reasonOf\(e\)\)/.test(authSrc)
      && /demoSettingBag\(\)/.test(authSrc) && !/memorySettingSource\(demoBag\(\)\)/.test(authSrc));
  }

  // 2. Nombre aléatoire : une version réutilisée ne ressuscite jamais un ancien jeton.
  {
    const bag: Record<string, unknown> = {}, src = tk.memorySettingSource(bag);
    const first = await tk.issueSetting(src, ADMIN), leaked = tk.tokenFor(key, first);
    await tk.issueSetting(src, ADMIN);
    delete bag.__cockpit_api;
    const again = await tk.issueSetting(src, ADMIN);
    ok("#2 réglage effacé puis « Créer le jeton » : version 1 de nouveau, mais l'ancien jeton reste refusé",
      again.version === 1 && tk.tokenFor(key, again) !== leaked && tk.tokenSubject(key, again, leaked) === null && tk.tokenSubject(key, again, tk.tokenFor(key, again)) === ADMIN);
    ok("#2 même compte, même version, autre nombre aléatoire : refusé", tk.tokenSubject(key, { ...again, nonce: tk.newNonce() }, tk.tokenFor(key, again)) === null);
    const tAgain = tk.tokenFor(key, again);
    await tk.toggleSetting(src, false, ADMIN);
    const back = await tk.toggleSetting(src, true, ADMIN);
    ok("#2 « Accès actif » coupé puis rallumé : même nombre aléatoire, le même jeton remarche", back.nonce === again.nonce && tk.tokenSubject(key, back, tAgain) === ADMIN);
    bag.__cockpit_api = { raw: { enabled: true, version: "2", created_by: ADMIN }, stamp: "illisible" };
    const fresh = await tk.issueSetting(src, ADMIN);
    ok("#2 réglage illisible puis « Créer » : jeton neuf, les anciens refusés", fresh.version === 1 && tk.tokenSubject(key, fresh, leaked) === null && tk.tokenSubject(key, fresh, tAgain) === null);
  }

  // 3. Afficher ou copier : seulement le créateur.
  {
    const s3 = tk.nextSetting(null, ADMIN);
    let msg = "";
    try { tk.revealToken(key, s3, "00000000-0000-4000-8000-000000000002", "Ibra"); } catch (e) { msg = (e as Error).message; }
    ok("#3 « Afficher » réservé au créateur : un autre administrateur est refusé", msg === "Seul Ibra peut afficher ce jeton. Remplace-le pour qu'il passe à ton nom." && tk.revealToken(key, s3, ADMIN) === tk.tokenFor(key, s3));
    const cardSrc = readFileSync("src/app/(studio)/studio/parametres/_cockpit-api.tsx", "utf8");
    ok("#3 carte : « Afficher » et « Copier » seulement pour le créateur ; « Remplacer » pour tous", /\{mine \? \(/.test(cardSrc) && /mine: setting\.created_by === viewerId/.test(authSrc) && /tk\.revealToken\(p\.key, cur, viewerId/.test(authSrc));
    // Un autre administrateur à accès complet peut seulement couper l'accès ou remplacer le jeton.
    const OTHER = "00000000-0000-4000-8000-000000000002";
    const src = tk.memorySettingSource({});
    const mine = await tk.issueSetting(src, ADMIN), tMine = tk.tokenFor(key, mine);
    const cut = await tk.toggleSetting(src, false, OTHER);
    let back = "";
    try { await tk.toggleSetting(src, true, OTHER, async () => "Ibra"); } catch (e) { back = (e as Error).message; }
    const still = await tk.readSettingFrom(src);
    ok("#3 un autre administrateur coupe l'accès, mais ne peut pas le rallumer (le jeton d'un autre ne revient pas par lui)",
      cut.enabled === false && back === "Seul Ibra peut rallumer l'accès. Remplace le jeton pour qu'il passe à ton nom." && still?.enabled === false && tk.tokenSubject(key, still, tMine) === null);
    const on = await tk.toggleSetting(src, true, ADMIN);
    ok("#3 le créateur rallume son jeton : le même remarche", on.enabled && tk.tokenSubject(key, on, tMine) === ADMIN);
    const theirs = await tk.issueSetting(src, OTHER);
    let seeOld = "";
    try { tk.revealToken(key, theirs, ADMIN, "Léa"); } catch (e) { seeOld = (e as Error).message; }
    ok("#3 « Remplacer » par un autre administrateur : il en devient le créateur, seul à pouvoir l'afficher ; l'ancien jeton est refusé",
      theirs.created_by === OTHER && tk.revealToken(key, theirs, OTHER) === tk.tokenFor(key, theirs) && /^Seul Léa peut afficher ce jeton/.test(seeOld) && tk.tokenSubject(key, theirs, tMine) === null);
    ok("#3 jeton masqué : ses 4 derniers caractères pour le créateur, rien du jeton pour un autre administrateur",
      tk.maskedFor(key, theirs, OTHER).endsWith(tk.tokenFor(key, theirs).slice(-4)) && tk.maskedFor(key, theirs, ADMIN) === `ifc_${"•".repeat(12)}` && /masked: tk\.maskedFor\(key, setting, viewerId\)/.test(authSrc));
    ok("#3 carte : le dit clairement, et l'interrupteur ne rallume pas le jeton d'un autre", /seul son créateur peut \{card\.enabled \? "l'afficher ou le copier" : "l'afficher, le copier ou rallumer l'accès"\}/.test(cardSrc) && /Tu peux couper l'accès, ou remplacer le jeton/.test(cardSrc) && /le nouveau sera à ton nom/.test(cardSrc)
      && /disabled=\{pending \|\| \(!mine && !card\.enabled\)\}/.test(cardSrc) && /tk\.toggleSetting\(p\.src, enabled === true, viewerId, ownerName\)/.test(authSrc));
  }

  // 4. Faux jetons : jamais dans le limiteur par jeton, limiteurs bornés, /api/mcp aussi bloqué par adresse IP.
  {
    let authCalls = 0;
    const lim = limits();
    d = deps({ limits: lim, authenticate: async (t) => { authCalls++; return auth(t); } });
    const statuses: number[] = [];
    for (let i = 0; i < FAIL_MAX + 5; i++) statuses.push((await call("GET", "/api/v1/etapes", undefined, fakeToken(), { "x-forwarded-for": "203.0.113.9" })).status);
    ok("#4 faux jetons : ni comptés par jeton ni vérifiés en base ; 401, puis 429 par adresse IP", authCalls === 0 && lim.token.size() === 0 && statuses.slice(0, FAIL_MAX).every((c) => c === 401) && statuses.slice(FAIL_MAX).every((c) => c === 429), JSON.stringify(statuses));
    const t0 = Date.now();
    for (let i = 0; i < 50_000; i++) lim.failures(`echec:10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`, FAIL_MAX, 60_000);
    const ms = Date.now() - t0;
    ok("#4 limiteur borné : 50 000 adresses différentes → 2 000 clés au plus, en moins d'une seconde", lim.failures.size() <= 2000 && ms < 1000, `${lim.failures.size()} clés, ${ms} ms`);
    r = await call("GET", "/api/v1/etapes", undefined, t2, { "x-forwarded-for": "198.51.100.1" });
    ok("#4 le bon jeton passe toujours, compté par jeton", r.status === 200 && lim.token.size() === 1 && authCalls === 1);
    const one = boundedLimiter(10);
    const res = Array.from({ length: 1000 }, () => one("k", 3, 60_000));
    ok("#4 une clé garde au plus max + 1 instants (mémoire bornée), et reste bloquée", res.slice(0, 3).every((x) => !x) && res.slice(3).every((x) => x) && one.size() === 1);
    d = deps();
  }
  const mcpDeps = (over: Partial<McpDeps> = {}): McpDeps => ({
    authenticate: auth, signatureOk: (t) => tk.signatureOk(key, t), limits: limits(), unauthorized: () => new Response(null, { status: 401 }),
    rpc: async (m) => ({ jsonrpc: "2.0", id: (m as { id?: unknown }).id ?? null, result: {} }), ...over,
  });
  const mcpPost = (md: McpDeps, body: unknown, token = t2, headers: Record<string, string> = {}) => handleCockpitMcp(new Request("https://studio.exemple.fr/api/mcp", {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body),
  }), token, md);
  {
    const md = mcpDeps(), codes: number[] = [];
    for (let i = 0; i < FAIL_MAX + 5; i++) codes.push((await mcpPost(md, { jsonrpc: "2.0", id: 1, method: "ping" }, fakeToken(), { "x-forwarded-for": "203.0.113.10" })).status);
    ok("#4 /api/mcp : faux jetons bloqués par adresse IP (401, puis 429), jamais comptés par jeton", codes.slice(0, FAIL_MAX).every((c) => c === 401) && codes.slice(FAIL_MAX).every((c) => c === 429) && md.limits.token.size() === 0, JSON.stringify(codes));
  }

  // 5. Lots MCP : 20 messages au plus, à la suite, chacun compté ; corps de 256 Ko au plus.
  {
    let running = 0, maxRunning = 0, calls = 0;
    const md = mcpDeps({ rpc: async (m) => { running++; calls++; maxRunning = Math.max(maxRunning, running); await new Promise((ok2) => setTimeout(ok2, 1)); running--; return { jsonrpc: "2.0", id: (m as { id?: number }).id ?? null, result: {} }; } });
    const batch = (n: number) => Array.from({ length: n }, (_, i) => ({ jsonrpc: "2.0", id: i + 1, method: "tools/call", params: { name: "studio_resume", arguments: {} } }));
    let res = await mcpPost(md, batch(MCP_BATCH_MAX + 1));
    const big = await res.json() as { error?: { code: number; message: string } };
    ok("#5 lot de 21 messages : refusé en JSON-RPC, en français, rien d'exécuté", res.status === 400 && big.error?.code === -32600 && big.error.message === "Lot trop grand (20 messages au plus)." && calls === 0);
    res = await mcpPost(md, batch(MCP_BATCH_MAX));
    const okBatch = await res.json() as unknown[];
    ok("#5 lot de 20 : exécuté à la suite (jamais en parallèle)", res.status === 200 && okBatch.length === 20 && maxRunning === 1 && calls === 20);
    const fresh = mcpDeps(), st: number[] = [];
    for (let i = 0; i < 7; i++) st.push((await mcpPost(fresh, batch(20))).status);
    ok("#5 chaque message d'un lot compte : 6 lots de 20 = 120 passent, le 7e est refusé (429)", st.slice(0, 6).every((c) => c === 200) && st[6] === 429, JSON.stringify(st));
    res = await mcpPost(mcpDeps(), "x".repeat(256 * 1024 + 1));
    ok("#5 corps de plus de 256 Ko : 413, sans le lire en entier", res.status === 413);
  }

  // 6 et 15. Création de brief : seules les erreurs de saisie sortent en 400.
  {
    const logs: string[] = [];
    const base = new DemoStore(session0, { via: VIA });
    const failing = new Proxy(base, { get: (t, k) => (k === "createBrief" ? async () => { throw new StoreError("TypeError: fetch failed"); } : (() => { const v = (t as unknown as Record<PropertyKey, unknown>)[k]; return typeof v === "function" ? v.bind(t) : v; })()) });
    const fctx = makeCtx({ store: failing, logError: (l) => logs.push(l) });
    d = deps({ authenticate: async () => fctx });
    r = await call("POST", "/api/v1/briefs", { client_id: cid, titre: "X", type: "video", mois: "2026-12" });
    ok("#6 panne de la base pendant la création d'un brief : 500 générique en français, détail au journal seulement", r.status === 500 && r.json.error.code === "erreur_interne" && !r.text.includes("fetch") && logs.some((l) => l.includes("fetch failed")), r.text);
    r = await call("POST", "/api/v1/briefs", { client: "Client Inexistant", titre: "X", type: "video", mois: "2026-12" });
    ok("#15 client inconnu : 400 en français, qui renvoie vers GET /api/v1/clients (pas seulement vers un outil MCP)", r.status === 400 && r.json.error.code === "entree_invalide" && /GET \/api\/v1\/clients/.test(r.json.error.message), r.text);
    let m = "";
    try { await createBriefWithConcepts(base, { client_id: cid, titre: "X", type: "video", mois: "2026-13" }); } catch (e) { m = e instanceof BriefInputError ? e.message : "autre"; }
    ok("#15 mois invalide : erreur de saisie, « AAAA-MM »", m === "mois invalide : attendu AAAA-MM.");
    d = deps();
  }

  // 7. Écritures du réglage conditionnelles.
  {
    const src = tk.memorySettingSource({});
    const old = tk.tokenFor(key, await tk.issueSetting(src, ADMIN));
    const [a, b] = await Promise.allSettled([tk.issueSetting(src, ADMIN), tk.toggleSetting(src, true, ADMIN)]);
    const cur = await tk.readSettingFrom(src);
    const refused = [a, b].filter((x): x is PromiseRejectedResult => x.status === "rejected").map((x) => (x.reason as Error).message);
    ok("#7 « Remplacer » et « Accès actif » en même temps : le second est refusé, l'ancien jeton ne revient pas",
      refused.length === 1 && refused[0] === tk.SETTING_CHANGED && a.status === "fulfilled" && tk.tokenSubject(key, cur, old) === null && tk.tokenSubject(key, cur, tk.tokenFor(key, a.value)) === ADMIN);
    const both = await Promise.allSettled([tk.issueSetting(src, ADMIN), tk.issueSetting(src, ADMIN)]);
    ok("#7 deux « Remplacer » simultanés : un seul passe", both.filter((x) => x.status === "fulfilled").length === 1);
    ok("#7 « Créer » alors que la ligne existe déjà : refusé", !(await src.write(null, tk.nextSetting(null, ADMIN))));

    // La source de production (app_settings avec la clé service), sur un faux client qui suit les règles de PostgREST.
    const fake = fakeAdmin(), prod = appSettingsSource(fake.admin);
    const p1 = await tk.issueSetting(prod, ADMIN), oldProd = tk.tokenFor(key, p1);
    const [pa, pb] = await Promise.allSettled([tk.issueSetting(prod, ADMIN), tk.toggleSetting(prod, true, ADMIN)]);
    const now7 = await tk.readSettingFrom(prod);
    ok("#7 app_settings : « Remplacer » et « Accès actif » en même temps → un seul passe, la version ne recule pas, l'ancien jeton reste refusé",
      [pa, pb].filter((x) => x.status === "rejected").length === 1 && [pa, pb].some((x) => x.status === "rejected" && (x.reason as Error).message === tk.SETTING_CHANGED)
      && now7?.version === 2 && tk.tokenSubject(key, now7, oldProd) === null && fake.tables.app_settings.length === 1, JSON.stringify([pa.status, pb.status, now7?.version]));
    ok("#7 app_settings : chaque mise à jour est conditionnelle sur la ligne lue (clé, instant d'écriture, nombre aléatoire)",
      fake.updateFilters.length >= 2 && fake.updateFilters.every((f) => f.join() === "key,updated_at,value->>nonce"), JSON.stringify(fake.updateFilters));
    const two = await Promise.allSettled([tk.issueSetting(prod, ADMIN), tk.issueSetting(prod, ADMIN)]);
    ok("#7 app_settings : deux « Remplacer » simultanés → un seul passe, version 3", two.filter((x) => x.status === "fulfilled").length === 1 && (await tk.readSettingFrom(prod))?.version === 3);
    const empty7 = fakeAdmin(), prod7 = appSettingsSource(empty7.admin);
    const first = await Promise.allSettled([tk.issueSetting(prod7, ADMIN), tk.issueSetting(prod7, ADMIN)]);
    ok("#7 app_settings : deux « Créer » simultanés → une seule ligne, le second est refusé (jamais écrasé)", first.filter((x) => x.status === "fulfilled").length === 1 && empty7.tables.app_settings.length === 1
      && first.some((x) => x.status === "rejected" && (x.reason as Error).message === tk.SETTING_CHANGED));
    // Ligne effacée à la main (SQL) puis recréée : la version repart de 1, mais aucun ancien jeton ne revient.
    const before = [oldProd, tk.tokenFor(key, (await tk.readSettingFrom(prod))!)];
    fake.tables.app_settings.length = 0;
    const reborn = await tk.issueSetting(prod, ADMIN);
    ok("#7 app_settings : ligne effacée puis recréée → version 1, tous les anciens jetons restent refusés", reborn.version === 1 && before.every((t) => tk.tokenSubject(key, reborn, t) === null) && tk.tokenSubject(key, reborn, tk.tokenFor(key, reborn)) === ADMIN);
  }

  // 8. Production : identifiants qui ne sont pas des UUID.
  {
    const pctx = makeCtx({ demo: false });
    d = deps({ authenticate: async () => pctx });
    const inv = (await pctx.store.invoices())[0];
    const a = await call("GET", `/api/v1/factures/${inv.id}`);
    const b = await call("GET", "/api/v1/factures?client_id=lashea");
    const c = await call("PATCH", "/api/v1/prospects/abc", { valeur: 1 });
    const e = await call("POST", "/api/v1/taches", { titre: "T", brief_id: "b-01" });
    const f = await call("GET", "/api/v1/factures/00000000-0000-4000-8000-00000000abcd");
    ok("#8 production : un id qui n'est pas un UUID → 404 (fiche) ou 400 (filtre, référence), jamais 500",
      a.status === 404 && b.status === 400 && /identifiant valide/.test(b.json.error.message) && c.status === 404 && e.status === 400 && f.status === 404, [a, b, c, e, f].map((x) => x.status).join());
    ok("#8 filet : erreur Postgres 22P02 (UUID invalide) → 404, jamais 500",
      toApiError(new StoreError('invalid input syntax for type uuid: "i-7"', "22P02")).status === 404 && toApiError(new DbError('invalid input syntax for type uuid: "abc"', "22P02")).status === 404);
    // Le texte d'une erreur de la base (en anglais) ne sort jamais, même s'il ressemble à une phrase.
    const dbErrors = [new StoreError("value too long for type character varying(120)", "22001"), new StoreError("JWT expired", "PGRST301"), new StoreError("date/time field value out of range", "22008"),
      new StoreError('invalid input value for enum invoice_status: "x"', "22P03"), new StoreError("Bad Gateway", ""), new StoreError("Liste trop longue pour être lue en entier (plus de 100000 lignes).", "too_many_rows"), new DbError("canceling statement due to user request", "57014")];
    ok("#8 erreur de la base (code Postgres, PostgREST ou réseau) : 500 générique en français, jamais son texte", dbErrors.every((e) => { const x = toApiError(e); return x.status === 500 && x.code === "erreur_interne" && x.message === INTERNAL; }),
      dbErrors.map((e) => toApiError(e).status).join());
    ok("#8 message métier de l'app (sans code de la base) : toujours rendu tel quel",
      toApiError(new Error("Un autre contact porte déjà cet email.")).status === 400 && toApiError(new StoreError("Ce client est archivé ou inaccessible.")).message === "Ce client est archivé ou inaccessible."
      && toApiError(new Error("Prospect introuvable.")).status === 404 && toApiError(new StoreError("stale_revision")).status === 409 && toApiError(new StoreError("x", "23505")).status === 409 && toApiError(new StoreError("x", "42501")).status === 403
      && toApiError(new TypeError("Cannot read properties of undefined (reading 'id')")).message === INTERNAL);
    // Outils MCP de briefs appelés avec le jeton du cockpit : même règle.
    const tlogs: string[] = [];
    const tctx = makeCtx({ logError: (l) => tlogs.push(l) });
    ok("#8 MCP (jeton du cockpit) : erreur d'un outil en français, détail technique au journal seulement",
      cockpitToolError(tctx, "lister_briefs", new StoreError("TypeError: fetch failed", "")) === INTERNAL && tlogs.some((l) => l.includes("lister_briefs") && l.includes("fetch failed"))
      && cockpitToolError(tctx, "creer_brief", new BriefInputError("Aucun client nommé « Prefetch ». Vérifie le nom exact.")) === "Aucun client nommé « Prefetch ». Vérifie le nom exact."
      && /cockpit \? cockpitToolError\(cockpit, name, e\)/.test(readFileSync("src/lib/mcp/protocol.ts", "utf8")));
    d = deps();
  }

  // 9. Renommer un concept ne remet pas le brief en rédaction.
  {
    r = await call("POST", "/api/v1/briefs", { client_id: cid, titre: "02 · Renommage", type: "video", mois: "2026-12", concepts: [{ titre: "A", concept: "Texte" }] });
    const b9 = r.json.data.id, c9 = r.json.data.concepts[0].id;
    await call("POST", `/api/v1/briefs/${b9}/transition`, { statut: "attente_ibra" });
    await call("POST", `/api/v1/briefs/${b9}/transition`, { statut: "attente_client" });
    r = await call("PATCH", `/api/v1/briefs/${b9}`, { concepts: [{ concept_id: c9, titre: "Titre renommé" }] });
    ok("#9 renommer un concept : le brief reste « attente_client »", r.status === 200 && r.json.data.statut === "attente_client" && r.json.data.concepts[0].titre === "Titre renommé", r.text.slice(0, 200));
    r = await call("PATCH", `/api/v1/briefs/${b9}`, { concepts: [{ concept_id: c9, concept: "Nouveau texte" }] });
    ok("#9 changer le texte d'un concept : retour en rédaction (comme dans le studio)", r.status === 200 && r.json.data.statut === "redaction");
  }

  // 10. Listes complètes au-delà de 1 000 lignes.
  {
    const rows = Array.from({ length: 2500 }, (_, i) => ({ id: i }));
    const ranges: string[] = [];
    const got = await allPages<{ id: number }>((from, to) => { ranges.push(`${from}-${to}`); return Promise.resolve({ data: rows.slice(from, to + 1), error: null }); });
    ok("#10 lecture par pages de 1 000 : 2 500 lignes, rien de tronqué", got.length === 2500 && got[2499].id === 2499 && ranges.join(",") === "0-999,1000-1999,2000-2999");
    let pe = "";
    try { await allPages(() => Promise.resolve({ data: null, error: { message: "boom", code: "XX" } })); } catch (e) { pe = e instanceof StoreError ? "store" : "autre"; }
    ok("#10 erreur d'une page : remontée, jamais une liste partielle", pe === "store");
    const storeSrc = readFileSync("src/lib/data/supabase-store.ts", "utf8");
    const unpaged = ["profiles", "clients", "management", "briefs", "conceptCounts", "livrables", "knowledge", "tasks", "documents", "invoices", "events"].filter((mth) => !new RegExp(`async ${mth}\\([^)]*\\)[^{]*\\{[\\s\\S]{0,700}?allPages`).test(storeSrc));
    ok("#10 magasin Studio : profils, clients, suivi, briefs, concepts, livrables, connaissances, tâches, documents, factures et planning lus par pages", unpaged.length === 0, unpaged.join());
    // my_invoice_payments ne rend que trois colonnes, toutes dans l'ordre : invoice_id y tient lieu de départage.
    const ordered = [...storeSrc.matchAll(/allPages<[^>]+>\(\(from, to\) => ([\s\S]{0,260}?)\.range\(from, to\)\)/g)].map((m) => m[1]);
    const queries = [...storeSrc.matchAll(/const query = \([^)]*\) => \{([\s\S]{0,600}?)\n {4}\};/g)].map((m) => m[1]);
    ok("#10 chaque lecture par pages a un ordre complet (départage par id) : aucune ligne sautée ni lue deux fois",
      ordered.length >= 11 && ordered.every((q) => /query\(\w*\)/.test(q) || /\.order\("(id|client_id|invoice_id)"\)$/.test(q.trim())) && queries.length >= 8 && queries.every((q) => /\.order\("id"\)/.test(q)), `${ordered.length} ${queries.length}`);
    // Garde-fou : une liste démesurée est refusée (500 côté API), jamais rendue tronquée.
    let over: unknown = null;
    try { await allPages<{ id: number }>((from, to) => Promise.resolve({ data: Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i })), error: null }), 3000); } catch (e) { over = e; }
    ok("#10 liste au-delà du garde-fou : erreur (500 générique côté API), jamais une liste tronquée en silence", over instanceof StoreError && over.code === "too_many_rows" && toApiError(over).status === 500 && toApiError(over).message === INTERNAL);
    const exact = await allPages<{ id: number }>((from, to) => Promise.resolve({ data: rows.slice(from, to + 1).slice(0, Math.max(0, 2000 - from)), error: null }), 2000);
    ok("#10 liste pile à la limite : rendue en entier", exact.length === 2000);
    // KPI déclarés : au-delà du plafond de lecture, le rapport se dit partiel.
    const today10 = new Date().toISOString().slice(0, 10);
    const many = Array.from({ length: KPI_ROWS_MAX }, (_, i) => ({ id: `k${i}`, profile_id: "demo-closer", day: today10, metrics: { closes: 1 }, note: null }));
    const kBig = (await apiList(makeCtx({ tables: { marketing_kpi_entries: many } }), "kpi", { jours: 7 })).data as { partiel?: boolean; avertissement?: string };
    const kSmall = (await apiList(makeCtx({ tables: { marketing_kpi_entries: many.slice(0, 50) } }), "kpi", { jours: 7 })).data as { partiel?: boolean };
    ok("#10 KPI : plafond de lecture atteint → « partiel: true » et un avertissement ; sinon rien", kBig.partiel === true && /totaux sont partiels/.test(kBig.avertissement ?? "") && kSmall.partiel === undefined);
    r = await call("POST", "/api/v1/planning", { titre: "Appel bilan", type: "appel", debut: "2027-06-01T09:00:00+02:00" });
    const ev = r.json.data.id;
    r = await call("GET", `/api/v1/planning/${ev}`);
    ok("#10 GET /planning/{id} : lu par son id, quelle que soit la taille du planning", r.status === 200 && r.json.data.id === ev && /async event\(id: string\)[\s\S]{0,200}\.eq\("id", id\)/.test(storeSrc));
  }

  // 12. Fuseau de l'espace (Europe/Paris) : 3 décembre, 00:30 à Paris = 2 décembre, 23:30 UTC.
  {
    const at = () => new Date("2026-12-02T23:30:00Z");
    const task = (id: string, due: string) => ({ id, title: id, description: null, status: "a_faire", priority: "normale", assignee_id: null, client_id: null, brief_id: null, livrable_id: null, due_date: due, labels: [], position: 0, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z" });
    const tasks12 = [task("hier", "2026-12-02"), task("aujourdhui", "2026-12-03")];
    const inv12 = [{ id: "i1", number: "F-1", type: "facture", status: "envoyee", client_id: "c", issue_date: "2026-11-01", due_date: "2026-12-02", lines: [{ id: "l", label: "x", qty: 1, unit_price: 100, vat_pct: 20 }], notes: null, paid_at: null }];
    const res12 = await apiResume(makeCtx({ store: storeWith({ tasks: tasks12, invoices: inv12 }), now: at, demo: false }));
    ok("#12 résumé : « en retard », « aujourd'hui » et échéance passée dans le fuseau annoncé", res12.fuseau === "Europe/Paris" && res12.studio.taches.en_retard === 1 && res12.studio.taches.pour_aujourdhui === 1 && res12.studio.facturation.a_encaisser.dont_echeance_passee === 1, JSON.stringify(res12.studio.taches));
    // Fins de contrat : un contrat qui finissait le 2 est échu le 3 à Paris (alors qu'on est encore le 2 en UTC).
    const client12 = (id: string, end: string) => ({ id, name: id, status: "active", retainer: 1000, health: "bon", contract_end: end, tags: [] });
    const rec12 = await apiResume(makeCtx({ store: storeWith({ clients: [client12("fini", "2026-12-02"), client12("bientot", "2026-12-03")] }), now: at, demo: false }));
    ok("#12 revenus récurrents : contrats échus et fins de contrat comptés à partir du jour de l'espace",
      rec12.studio.revenus_recurrents.contrats_echus === 1 && rec12.studio.revenus_recurrents.fins_de_contrat_90_jours === 1 && rec12.studio.revenus_recurrents.periode.jour === "2026-12-03" && recurringRevenue([], at().getTime()).today === "2026-12-02"
      && recurringRevenue([], at().getTime(), "2026-12-03").in90 === "2027-03-03", JSON.stringify(rec12.studio.revenus_recurrents));
    const paid12 = [{ id: "p1", number: "F-2", type: "facture", status: "payee", client_id: "c", issue_date: "2026-11-01", due_date: "2026-11-30", lines: [{ id: "l", label: "x", qty: 1, unit_price: 100, vat_pct: 20 }], notes: null, paid_at: "2026-11-30T23:30:00Z" }];
    const month12 = await apiResume(makeCtx({ store: storeWith({ invoices: paid12 }), now: at, demo: false }));
    ok("#12 « encaissé ce mois-ci » : mois de l'espace (payée le 1er décembre 00:30 à Paris = décembre)", month12.studio.facturation.encaisse_ce_mois.periode.mois === "2026-12" && month12.studio.facturation.encaisse_ce_mois.montant_ttc === 120);
    const l12 = await apiList(makeCtx({ store: storeWith({ tasks: tasks12 }), now: at }), "taches", { en_retard: "true" });
    ok("#12 /taches?en_retard=true : même calcul que le résumé", (l12.data as Array<{ id: string }>).map((t) => t.id).join() === "hier");
    r = await call("POST", "/api/v1/planning", { titre: "Tournage de minuit", type: "tournage", debut: "2026-12-07T00:30:00+01:00" });
    const evm = r.json.data.id;
    r = await call("GET", "/api/v1/planning?from=2026-12-07&to=2026-12-13&limit=200");
    ok("#12 planning de la semaine : jours lus à Paris (lundi 00:30 compris), fenêtre annoncée", r.status === 200 && r.json.data.some((e: { id: string }) => e.id === evm)
      && r.json.fenetre.from === "2026-12-06T23:00:00.000Z" && r.json.fenetre.to === "2026-12-13T22:59:59.999Z" && r.json.fenetre.fuseau === "Europe/Paris", JSON.stringify(r.json.fenetre));
  }

  // 13. Factures : échéance comparée à la vraie date d'émission ; une autre modification passe toujours.
  {
    const fctx = makeCtx({ now: () => new Date("2026-12-02T10:00:00Z") });
    d = deps({ authenticate: async () => fctx });
    r = await call("POST", "/api/v1/factures", { client_id: cid, echeance: "2026-11-01" });
    ok("#13 échéance avant la date d'émission (aujourd'hui) : refusée à la création, message clair", r.status === 400 && r.json.error.message.includes("(2026-12-02, aujourd'hui)"), r.text);
    const bad = await fctx.store.createInvoice({ client_id: cid, type: "facture", status: "brouillon", lines: [{ id: "l", label: "Retainer", qty: 1, unit_price: 100, vat_pct: 20 }], notes: null, issue_date: "2026-12-02", due_date: "2026-11-01" });
    const n = await call("PATCH", `/api/v1/factures/${bad.id}`, { notes: "Relance" });
    const s13 = await call("PATCH", `/api/v1/factures/${bad.id}`, { statut: "envoyee" });
    const e13 = await call("PATCH", `/api/v1/factures/${bad.id}`, { echeance: "2026-11-15" });
    ok("#13 facture aux dates incohérentes : notes et statut passent ; changer une date reste contrôlé", n.status === 200 && s13.status === 200 && e13.status === 400, [n, s13, e13].map((x) => x.status).join());
    d = deps();
  }

  // 14. Prospect déjà ouvert : les champs envoyés sont appliqués, dans la chronologie, et la réponse le dit (200).
  {
    r = await call("POST", "/api/v1/prospects", { nom: "Julie Test", email: "julie.test@exemple.fr", valeur: 1000 });
    const j = r.json.data.id;
    ok("#14 premier POST : 201, affaire créée", r.status === 201 && r.json.data.cree === true);
    r = await call("POST", "/api/v1/prospects", { nom: "Julie Test", email: "julie.test@exemple.fr", etape: "proposition", valeur: 5000, closer_id: "demo-closer", titre: "Offre annuelle", notes: "Rappeler jeudi." });
    const ch = (r.json.data?.chronologie ?? []).map((e: { type: string }) => e.type);
    ok("#14 second POST sur l'affaire ouverte : 200, étape, valeur, titre, closer et notes appliqués, chacun dans la chronologie",
      r.status === 200 && r.json.data.id === j && r.json.data.cree === false && r.json.data.etape_cle === "proposition" && r.json.data.valeur === 5000 && r.json.data.titre === "Offre annuelle"
      && r.json.data.closer_id === "demo-closer" && r.json.data.notes === "Rappeler jeudi." && ["etape", "attribution", "valeur", "note"].every((k) => ch.includes(k)), r.text.slice(0, 300));
    r = await call("POST", "/api/v1/prospects", { email: "julie.test@exemple.fr", notes: "Deuxième note." });
    ok("#14 notes déjà saisies : jamais écrasées, la nouvelle s'ajoute à la chronologie", r.status === 200 && r.json.data.notes === "Rappeler jeudi." && r.json.data.chronologie.some((e: { type: string; donnees: { texte?: string } }) => e.type === "note" && e.donnees.texte === "Deuxième note."));
    r = await call("POST", "/api/v1/contacts", { email: "julie.test@exemple.fr" });
    ok("#14 contact déjà connu : 200 et « cree » à false (201 seulement pour une création)", r.status === 200 && r.json.data.cree === false);
  }

  // 16. Valeurs de filtre vérifiées.
  {
    const bads = await Promise.all(["/api/v1/taches?priorite=urgent", "/api/v1/clients?etape=inconnue", "/api/v1/documents?type=zzz", "/api/v1/connaissances?categorie=xyz", "/api/v1/connaissances?segment=zzz", "/api/v1/planning?type=zzz"].map((u) => call("GET", u)));
    ok("#16 valeur de filtre inconnue : 400 avec les valeurs possibles (plus de liste vide trompeuse)", bads.every((x) => x.status === 400 && /valeur non reconnue\. Valeurs possibles/.test(x.json.error.message)), bads.map((x) => x.status).join());
    const goods = await Promise.all(["/api/v1/taches?priorite=urgente", "/api/v1/clients?etape=in_progress", "/api/v1/connaissances?segment=tous", "/api/v1/planning?type=tournage"].map((u) => call("GET", u)));
    ok("#16 bonnes valeurs : acceptées", goods.every((x) => x.status === 200), goods.map((x) => x.status).join());
  }

  // 17. Équipe Marketing : comme marketing_members (0022).
  {
    const team = marketingTeam([
      { id: "a1", display_name: "Admin", email: null, role: "agency", permissions: null },
      { id: "a2", display_name: "Monteur", email: null, role: "agency", permissions: ["briefs", "livrables"] },
      { id: "a3", display_name: "Resp. marketing", email: null, role: "agency", permissions: ["dashboard", "marketing_prospects"] },
      { id: "m1", display_name: "Setter", email: null, role: "marketing", permissions: [], marketing_role: "setter" },
      { id: "m2", display_name: "Parti", email: null, role: "marketing", permissions: [], disabled_at: "2026-11-01T00:00:00Z" },
    ]);
    ok("#17 équipe Marketing comme dans l'app : un membre Studio seul et un compte désactivé en sont exclus", team.map((x) => x.id).join() === "a1,a3,m1" && team[0].admin && !team[1].admin && team[2].marketing_role === "setter" && team[2].sales);
    ok("#17 l'API lit l'équipe avec ce filtre (production)", /marketingTeam\(/.test(authSrc) && !/teamForSystem/.test(authSrc));
  }

  // 18. Journal d'activité : 500 dernières entrées, dit clairement.
  {
    const far = await call("GET", "/api/v1/activite?offset=600");
    const last = await call("GET", `/api/v1/activite?offset=${ACTIVITY_MAX - 50}&limit=50`);
    ok("#18 journal : au-delà des 500 dernières entrées, 400 expliqué (plus de page vide qui ressemble à la fin)", far.status === 400 && /500 dernières entrées/.test(far.json.error.message) && last.status === 200 && last.json.pagination.suivant === null && last.json.limite_journal === ACTIVITY_MAX);
  }

  // 11. Tout ce que le cockpit écrit est marqué (journal Studio et chronologie Marketing).
  {
    await call("PATCH", `/api/v1/clients/${cid}`, { honoraires_mensuels: 9999, sante: "risque" });
    await call("POST", "/api/v1/taches", { titre: "Tâche du cockpit" });
    await call("POST", "/api/v1/factures", { client_id: cid, lignes: [{ libelle: "Retainer", quantite: 1, prix_unitaire_ht: 100, tva_pct: 20 }] });
    await call("POST", "/api/v1/documents", { titre: "Note du cockpit" });
    await call("POST", "/api/v1/connaissances", { titre: "Hook du cockpit", categorie: "hook", contenu: "Texte." });
    const acts11 = (await call("GET", "/api/v1/activite?limit=60")).json.data as Array<{ resume: string; type: string }>;
    const want = [/^Fiche client modifiée : Maison Test \(honoraires_mensuels, sante\)/, /^Tâche créée : Tâche du cockpit/, /^Facture créée en brouillon/, /^Brief modifié : 02 · Renommage/, /^Document créé : Note du cockpit/, /^Fiche de connaissance créée : Hook du cockpit/, /^Planning : Tournage de minuit/];
    const missing = want.filter((re) => !acts11.some((a) => re.test(a.resume) && a.resume.endsWith(` · ${VIA}`) && a.type === "note"));
    ok("#11 chaque écriture Studio laisse une ligne « via le cockpit (API) », réservée à l'agence (type note)", missing.length === 0, missing.map(String).join(" "));
    const chrono11 = (await call("GET", `/api/v1/prospects/${pid}`)).json.data.chronologie as Array<{ auteur_id: string; donnees: unknown }>;
    ok("#11 chronologie Marketing : chaque événement écrit par l'API s'affiche « via le cockpit (API) »", chrono11.length > 0 && chrono11.filter((e) => e.auteur_id === ADMIN).every((e) => eventVia(e.donnees) === `via le cockpit (API)`) && eventVia({}) === null && eventVia(null) === null);
    // Espace client : la mention est interne à l'agence, un compte client ne la voit pas sur ses lignes (livrable envoyé, facture envoyée).
    const clientSession: Session = { user: { id: "u-client", email: "client@demo.invalid" }, profile: profile({ id: "u-client", role: "client", client_id: cid }), demo: true };
    const byClient = await new DemoStore(clientSession).activity({ clientId: cid, limit: 100 }), byAgency = await ctx.store.activity({ clientId: cid, limit: 100 });
    ok("#11 espace client : ses lignes du journal (livrable envoyé, facture envoyée) sans la mention interne ni les notes ; l'agence, elle, la voit",
      byClient.some((a) => a.kind === "livrable.status") && byClient.some((a) => a.kind === "invoice.sent") && byClient.every((a) => !a.summary.includes("cockpit") && a.kind !== "note")
      && byAgency.some((a) => a.kind === "livrable.status" && a.summary.endsWith(` · ${VIA}`)) && byAgency.some((a) => a.kind === "invoice.sent" && a.summary.endsWith(` · ${VIA}`)), JSON.stringify(byClient.slice(0, 3)));
    const sessionSrc = readFileSync("src/lib/auth/session.ts", "utf8"), sbStore = readFileSync("src/lib/data/supabase-store.ts", "utf8");
    ok("#11 même règle en production et dans l'aperçu « comme le client »", clientActivity([{ kind: "invoice.sent", summary: `F-1 envoyée · ${VIA}` }, { kind: "note", summary: "x" }, { kind: "message", summary: "Bonjour" }]).map((a) => a.summary).join("|") === "F-1 envoyée|Bonjour"
      && /this\.isAgency \? rows : clientActivity\(rows\)/.test(sbStore) && /view\.activity = async \(opts\) => clientActivity\(/.test(sessionSrc));
    const timelineSrc = readFileSync("src/components/shared/timeline.tsx", "utf8");
    ok("#11 Studio : le journal (tableau de bord, fiche client, page d'un membre) affiche le résumé entier, mention comprise", /humanizeSummary\(a\.summary\)/.test(timelineSrc)
      && ["src/app/(studio)/studio/page.tsx", "src/app/(studio)/studio/clients/[id]/page.tsx", "src/app/(studio)/studio/equipe/[id]/page.tsx"].every((f) => /store\.activity\(/.test(readFileSync(f, "utf8")) && /Timeline/.test(readFileSync(f, "utf8"))));
    const tl = readFileSync("src/app/(marketing)/marketing/crm/[id]/prospect-timeline.tsx", "utf8");
    ok("#11 la chronologie de l'app (fiche prospect, fiche contact, page d'un membre Marketing) affiche la mention à côté de l'auteur", /const via = eventVia\(data\)/.test(tl) && /par \{author\}\{via \?/.test(tl)
      && /ProspectTimeline/.test(readFileSync("src/app/(marketing)/marketing/contacts/[id]/page.tsx", "utf8")) && /eventVia\(e\.data\)/.test(readFileSync("src/app/(marketing)/marketing/equipe/[id]/page.tsx", "utf8")));
  }

  console.log("Textes");
  ok("texte → HTML sûr (paragraphes, retours à la ligne, tout échappé)", textToHtml("A & B\nC\n\n<b>D</b>") === "<p>A &amp; B<br>C</p><p>&lt;b&gt;D&lt;/b&gt;</p>");
  ok("HTML → texte", htmlToText("<p>A &amp; B<br>C</p><p>D</p>") === "A & B\nC\n\nD");

  console.log(`\n${pass} ok, ${fail} échec${fail > 1 ? "s" : ""}`);
  if (fail) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });

// Créateur rétrogradé, désactivé ou supprimé : l'accès est coupé (même écriture que cutCockpitIfCreator), et le jeton
// ne remarche pas tout seul quand le compte retrouve ses droits.
void (async () => {
  const tk = await import("../src/lib/api/token");
  const bag: Record<string, unknown> = {}, src = tk.memorySettingSource(bag), key = tk.deriveKey(tk.DEMO_SECRET);
  await src.write(null, tk.nextSetting(null, "admin-1"));
  const token = tk.tokenFor(key, (await tk.readSettingFrom(src))!);
  await tk.toggleSetting(src, false, "admin-1", async () => null);
  const after = await tk.readSettingFrom(src);
  const okCut = after?.enabled === false && tk.tokenSubject(key, after, token) === null;
  console.log(okCut ? "ok  créateur rétrogradé : accès coupé, le jeton ne revient pas tout seul" : "ÉCHEC créateur rétrogradé : accès non coupé");
  if (!okCut) process.exitCode = 1;
})();
