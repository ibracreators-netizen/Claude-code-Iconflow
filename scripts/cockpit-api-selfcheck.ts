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
 * répondent exactement comme le REST.
 * Lancer : pnpm dlx tsx scripts/cockpit-api-selfcheck.ts
 */
import * as tk from "../src/lib/api/token";
import { handleApiRequest, parseOrigins, type HttpDeps } from "../src/lib/api/http";
import { RESOURCE_NAMES, VIA, apiList, apiResume, htmlToText, textToHtml, withVia, type ApiContext } from "../src/lib/api/resources";
import { COCKPIT_TOOLS, callCockpitTool } from "../src/lib/api/mcp-tools";
import { DemoStore } from "../src/lib/data/demo-store";
import type { DataStore, Session } from "../src/lib/data/store";
import type { Profile } from "../src/lib/data/types";
import { recurringRevenue } from "../src/lib/data/recurring";
import { invoiceTotals } from "../src/lib/data/types";
import { MemoryDb, type MemoryTables } from "../src/lib/marketing/db";
import type { Member } from "../src/lib/marketing/types";
import { redactCockpitTokens } from "../src/instrumentation";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = "") => { if (cond) { pass++; console.log(`  ok  ${name}`); } else { fail++; console.log(`ÉCHEC ${name} ${extra}`); } };

const ADMIN = "00000000-0000-4000-8000-000000000001"; // Ibra, accès complet dans la démo
const profile = (over: Partial<Profile> = {}): Profile => ({ id: ADMIN, role: "agency", client_id: null, display_name: "Ibra", email: "ibra@demo.invalid", avatar_url: null, title: null, permissions: null, disabled_at: null, invited_by: null, created_at: "2026-01-01T00:00:00Z", ...over });
const members: Member[] = [
  { id: ADMIN, name: "Ibra", email: null, marketing_role: null, admin: true, sales: false },
  { id: "demo-setter", name: "Setter (essai)", email: null, marketing_role: "setter", admin: false, sales: true },
  { id: "demo-closer", name: "Closer (essai)", email: null, marketing_role: "closer", admin: false, sales: true },
];

function makeCtx(opts: { store?: DataStore; tables?: MemoryTables; demo?: boolean } = {}): ApiContext {
  const session: Session = { user: { id: ADMIN, email: "ibra@demo.invalid" }, profile: profile(), demo: true };
  const tables = opts.tables ?? {}, bag: Record<string, unknown> = {};
  return {
    account: { id: ADMIN, name: "Ibra" }, demo: opts.demo ?? true, appUrl: "https://studio.exemple.fr", now: () => new Date(),
    store: opts.store ?? new DemoStore(session, { via: VIA }),
    db: withVia(new MemoryDb(tables, ADMIN, bag)), systemDb: new MemoryDb(tables, null, bag),
    members: async () => members, upcomingCalls: async () => [], timezone: async () => "Europe/Paris",
  };
}

/** Limiteur en mémoire, même règle que rateLimited (src/lib/marketing/public.ts). */
function limiter() {
  const hits = new Map<string, number[]>();
  return (key: string, max: number, windowMs: number) => { const now = Date.now(); const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs); arr.push(now); hits.set(key, arr); return arr.length > max; };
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
  ok("réglage illisible ou incomplet : aucun jeton", [null, "x", {}, { version: 0, created_by: ADMIN }, { version: 2.5, created_by: ADMIN }, { version: 1 }, { version: 1, created_by: "a b" }].every((r) => tk.parseSetting(r) === null));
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
  const deps = (over: Partial<HttpDeps> = {}): HttpDeps => ({ authenticate: auth, rateLimited: limiter(), allowedOrigins: [], ...over });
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
    const res = await call("GET", `/api/v1/${n}`);
    ok(`GET /api/v1/${n} : 200`, res.status === 200, `${res.status} ${res.text.slice(0, 200)}`);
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
  r = await call("POST", "/api/v1/factures", { client_id: cid, lignes: [{ libelle: "Retainer", quantite: 1, prix_unitaire_ht: 2500, tva_pct: 20 }], echeance: "2026-12-31" });
  const fid = r.json?.data?.id;
  ok("POST /factures : toujours en brouillon, totaux calculés", r.status === 201 && r.json.data.statut === "brouillon" && r.json.data.total_ttc === 3000);
  r = await call("PATCH", `/api/v1/factures/${fid}`, { statut: "envoyee" });
  ok("PATCH /factures/{id} (statut)", r.status === 200 && r.json.data.statut === "envoyee");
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
  const acts = (await call("GET", "/api/v1/activite?limit=20")).json.data as Array<{ resume: string }>;
  ok("journal d'activité : écritures marquées « via le cockpit (API) »", acts.some((a) => a.resume === `Maison Test créé · onboarding · ${VIA}`) && acts.some((a) => a.resume.startsWith("F-") && a.resume.endsWith(VIA)), JSON.stringify(acts.slice(0, 3)));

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
  const pending = invoices.filter((i) => i.type === "facture" && i.status === "envoyee");
  ok("démo : marqué comme données de démonstration", typeof full.avertissement === "string" && /démonstration/.test(full.avertissement));
  ok("revenus récurrents : même calcul que Facturation › Revenus récurrents", full.studio.revenus_recurrents.mensuel === recurringRevenue(clientsAll).mrr);
  ok("à encaisser : somme TTC des factures envoyées", Math.abs(full.studio.facturation.a_encaisser.montant_ttc - pending.reduce((a, i) => a + invoiceTotals(i).ttc, 0)) < 0.01 && full.studio.facturation.a_encaisser.factures === pending.length);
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
  for (const n of RESOURCE_NAMES) dump.push(JSON.stringify(await apiList(demoCtx, n, n === "kpi" ? {} : { limit: 200 })));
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

  console.log("Textes");
  ok("texte → HTML sûr (paragraphes, retours à la ligne, tout échappé)", textToHtml("A & B\nC\n\n<b>D</b>") === "<p>A &amp; B<br>C</p><p>&lt;b&gt;D&lt;/b&gt;</p>");
  ok("HTML → texte", htmlToText("<p>A &amp; B<br>C</p><p>D</p>") === "A & B\nC\n\nD");

  console.log(`\n${pass} ok, ${fail} échec${fail > 1 ? "s" : ""}`);
  if (fail) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
