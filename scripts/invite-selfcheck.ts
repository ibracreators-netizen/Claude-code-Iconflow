/**
 * Vérification hors ligne des invitations de Studio et de Marketing, avec un faux Supabase (comptes, fiches, liens) :
 * une adresse n'ouvre qu'une application, et un mot de passe choisi d'avance par quelqu'un d'autre ne marche plus.
 * Aucune base, aucun réseau. Lancer : pnpm dlx tsx --conditions=react-server scripts/invite-selfcheck.ts
 */
import type { Session } from "../src/lib/data/store";
import type { Profile } from "../src/lib/data/types";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://essai.supabase.co"; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "cle-publique-d-essai-000000"; process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-d-essai-0000000";
delete process.env.RESEND_API_KEY;

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) { pass++; console.log(`  ok  ${name}`); } else { fail++; console.log(`ÉCHEC ${name}`, extra); } };
type Row = Record<string, unknown>;
interface Account { id: string; email: string; password: string | null; email_confirmed_at: string | null; last_sign_in_at: string | null; created_at: string; token: string | null }

const ID = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OLD = "2026-01-01T00:00:00Z", ADMIN = "adm-1";
let accounts: Account[] = [], profiles: Row[] = [], calls: string[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** Le strict nécessaire de Supabase : fiches (lecture, écriture) et comptes (lecture, mot de passe, lien d'invitation). */
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input)), method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) as Row : {};
  const single = String(new Headers(init?.headers).get("accept") ?? "").includes("vnd.pgrst.object");
  if (url.pathname === "/rest/v1/profiles") {
    if (method === "POST") { const known = profiles.find((p) => p.id === body.id); if (known) Object.assign(known, body); else profiles.push({ client_id: null, permissions: null, disabled_at: null, ...body }); calls.push(`fiche:${body.role}`); return json(single ? { ...profiles.find((p) => p.id === body.id) } : [], 201); }
    const id = url.searchParams.get("id")?.replace(/^eq\./, ""), email = url.searchParams.get("email")?.replace(/^ilike\./, "").replace(/\\/g, "").toLowerCase();
    const found = profiles.filter((p) => (!id || p.id === id) && (!email || String(p.email ?? "").toLowerCase() === email));
    return single ? (found[0] ? json(found[0]) : json({ code: "PGRST116", message: "0 rows" }, 406)) : json(found);
  }
  if (url.pathname.startsWith("/rest/")) return json([], method === "POST" ? 201 : 200);
  const user = url.pathname.startsWith("/auth/v1/admin/users/") ? accounts.find((a) => a.id === url.pathname.split("/").at(-1)) : undefined;
  if (user && method === "PUT") { if (typeof body.password === "string") { user.password = body.password; user.token = null; calls.push("mot de passe"); } return json(user); }
  if (user) return json(user);
  if (url.pathname === "/auth/v1/admin/generate_link" || url.pathname === "/auth/v1/invite") {
    let a = accounts.find((x) => x.email === String(body.email).toLowerCase());
    const type = String(body.type ?? "invite");
    if (type === "invite" && a?.email_confirmed_at) return json({ code: "email_exists", error_code: "email_exists", msg: "A user with this email address has already been registered" }, 422);
    if (!a) { a = { id: ID(accounts.length + 1), email: String(body.email), password: null, email_confirmed_at: null, last_sign_in_at: null, created_at: new Date().toISOString(), token: null }; accounts.push(a); profiles.push({ id: a.id, role: "client", client_id: null, permissions: null, disabled_at: null, email: a.email }); }
    a.token = `jeton-${accounts.length}-${calls.length}-0123456789abcdef`; calls.push(`lien:${type}`);
    return json({ ...a, action_link: "https://essai.supabase.co/x", hashed_token: a.token, verification_type: type, redirect_to: "http://localhost:3000/auth/callback" });
  }
  return json({ message: `non prévu : ${method} ${url.pathname}` }, 500);
}) as typeof fetch;

(async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const { SupabaseStore } = await import("../src/lib/data/supabase-store");
  const { inviteSalesMember, resendSalesInvite } = await import("../src/lib/marketing/team");
  const { existingAccountProblem } = await import("../src/lib/marketing/invite-errors");
  const session = (permissions: string[] | null = null): Session => ({ user: { id: ADMIN, email: "ibra@essai.invalid" }, profile: { id: ADMIN, role: "agency", permissions, disabled_at: null, display_name: "Ibra" } as unknown as Profile, demo: false });
  const store = (permissions?: string[] | null) => new SupabaseStore(createClient("https://essai.supabase.co", "cle-publique-d-essai-000000", { auth: { persistSession: false } }), session(permissions));
  /** Un compte existe déjà avec cette adresse. `password` : choisi par la personne qui l'a créé. */
  const world = (row: Row | null, account: Partial<Account> = {}) => {
    calls = []; accounts = [{ id: ID(1), email: "lina@essai.invalid", password: "choisi-d-avance", email_confirmed_at: null, last_sign_in_at: null, created_at: OLD, token: null, ...account }];
    profiles = row ? [{ id: ID(1), email: "Lina@essai.invalid", client_id: null, permissions: null, disabled_at: null, ...row }] : [];
  };
  const studio = (role: "agency" | "client" = "agency", permissions?: string[] | null) => store(permissions).inviteMember({ email: "lina@essai.invalid", full_name: "Lina", role, client_id: role === "client" ? "c-1" : null, permissions: role === "agency" ? ["briefs"] : null }).then(() => null, (e: Error) => e.message);
  const marketing = (reuse = false) => inviteSalesMember(session(), { email: "lina@essai.invalid", name: "Lina", role: "closer", reuse });
  const before = (a: string, b: string) => calls.indexOf(a) >= 0 && calls.indexOf(a) < calls.lastIndexOf(b);

  console.log("Studio : une adresse n'ouvre qu'une application");
  for (const [name, row, app] of [["membre Marketing", { role: "marketing", permissions: ["marketing_taches"] }, "Marketing"], ["responsable Marketing", { role: "agency", permissions: ["marketing_dashboard"] }, "Marketing"], ["comptable", { role: "finance", permissions: ["finance_factures"] }, "Finance"]] as const) {
    world(row); const was = JSON.stringify(profiles), said = await studio(), asClient = await studio("client");
    ok(`${name} jamais connecté : refusé, en disant où il est invité`, !!said?.startsWith(`Cette adresse est déjà invitée dans ${app}.`) && said === asClient, said);
    ok("… son compte n'est pas touché (fiche, lien, mot de passe)", JSON.stringify(profiles) === was && !calls.length && accounts[0].password === "choisi-d-avance", calls);
    ok("… même pour un membre limité, qui ne voit pas ces comptes", (await studio("agency", ["dashboard", "equipe", "briefs"])) === said);
    world(row, { email_confirmed_at: OLD, last_sign_in_at: OLD }); const used = await studio();
    ok("… déjà connecté : « a déjà un compte »", !!used?.startsWith(`Cette adresse a déjà un compte dans ${app}.`) && !calls.length, used);
  }

  console.log("Studio : mot de passe choisi d'avance");
  for (const mail of [false, true]) {
    if (mail) { process.env.RESEND_API_KEY = "re_essai_0000000000"; process.env.EMAIL_FROM = "IconFlow <studio@essai.invalid>"; } else { delete process.env.RESEND_API_KEY; }
    world({ role: "client" }); await studio();
    ok(`compte non confirmé : son mot de passe est remplacé avant le lien (${mail ? "e-mail du studio" : "e-mail de Supabase"})`, accounts[0].password !== "choisi-d-avance" && before("mot de passe", "lien:invite") && !!accounts[0].token && profiles[0].role === "agency", calls);
    world(null); await studio();
    ok("… même sans fiche dans l'app", accounts[0].password !== "choisi-d-avance" && !!accounts[0].token, calls);
  }
  delete process.env.RESEND_API_KEY;
  world({ role: "agency", permissions: ["briefs"] }, { email_confirmed_at: OLD, last_sign_in_at: OLD });
  ok("personne déjà connectée à Studio : refusé comme avant, son mot de passe reste le sien", (await studio()) === "email_taken" && accounts[0].password === "choisi-d-avance" && !calls.length, calls);
  world({ role: "agency", permissions: ["briefs"] }); await store().resendInvite(ID(1));
  ok("invitation renvoyée, jamais ouverte : l'ancien mot de passe tombe aussi", accounts[0].password !== "choisi-d-avance" && !!accounts[0].token, calls);
  accounts = []; profiles = []; calls = []; await studio();
  ok("adresse neuve : un seul lien, rien d'autre", calls.join() === "lien:invite,fiche:agency", calls);

  console.log("Marketing");
  world({ role: "client" }); const first = await marketing(), taken = await marketing(true);
  ok("« Reprendre » un compte inactif : son mot de passe est remplacé avant le lien", first.status === "erreur" && first.problem.fix === "reprendre" && taken.status === "lien" && accounts[0].password !== "choisi-d-avance" && before("mot de passe", "lien:invite") && !!accounts[0].token && taken.link.includes(accounts[0].token), [taken, calls]);
  world({ role: "client" }, { email_confirmed_at: OLD }); const confirmed = await marketing(true);
  ok("… adresse déjà confirmée : la personne choisit son mot de passe après le lien", confirmed.status === "lien" && accounts[0].password !== "choisi-d-avance" && decodeURIComponent(confirmed.link).includes("/bienvenue?next=/marketing"), confirmed);
  world({ role: "marketing", permissions: ["marketing_taches"] }); const again = await resendSalesInvite(session(), ID(1));
  ok("invitation renvoyée, jamais ouverte : l'ancien mot de passe tombe aussi", again.status === "lien" && accounts[0].password !== "choisi-d-avance", [again, calls]);
  for (const [name, row, title] of [["comptable", { role: "finance", permissions: ["finance_factures"] }, "Cette adresse est déjà invitée dans Finance."], ["membre de Studio", { role: "agency", permissions: ["briefs"] }, "Cette adresse est déjà invitée dans Studio."], ["compte d'un client", { role: "client", client_id: "c-1" }, "Cette adresse est déjà invitée dans Studio."]] as const) {
    world(row); const was = JSON.stringify(profiles), r = await marketing(true);
    ok(`${name} jamais connecté : refusé, en disant où il est invité`, r.status === "erreur" && r.problem.title === title && !r.problem.fix && JSON.stringify(profiles) === was && !calls.length, r);
  }
  ok("administrateur : il ouvre déjà Marketing", /administrateur/.test(existingAccountProblem({ id: "x", role: "agency", client_id: null, permissions: null, disabled: false, signedIn: true }).title));

  console.log(`\n${pass} vérification(s) réussie(s), ${fail} échec(s).`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
