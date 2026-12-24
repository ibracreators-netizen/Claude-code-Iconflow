/**
 * Vérification hors ligne du renvoi d'un lien à un comptable, sur un faux serveur Supabase : le lien ouvre toujours le compte
 * de connexion visé, même si sa fiche porte une autre adresse (celle d'un administrateur, par exemple). Aucun réseau.
 * Lancer : NODE_OPTIONS=--conditions=react-server pnpm dlx tsx scripts/finance-invite-selfcheck.ts
 */
import type { Session } from "../src/lib/data/store";

const ADMIN = "a0000000-0000-4000-8000-000000000001", ACCOUNTANT = "f0000000-0000-4000-8000-000000000015";
Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://essai.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "essai", NEXT_PUBLIC_SUPABASE_ANON_KEY: "essai", SUPABASE_SERVICE_ROLE_KEY: "essai" });
for (const k of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "RESEND_API_KEY"]) delete process.env[k]; // sans envoi d'e-mail : le lien est remis à l'administrateur

const logins: Record<string, string> = { "admin@essai.test": ADMIN, "compta@essai.test": ACCOUNTANT };
let loginEmail = "compta@essai.test"; const asked: string[] = [];
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const path = new URL(String(input instanceof Request ? input.url : input)).pathname;
  if (path.endsWith("/admin/generate_link")) {
    const { email } = JSON.parse(String(init.body)) as { email: string }; asked.push(email);
    return json({ id: logins[email], email, created_at: "2026-01-01T00:00:00Z", action_link: "https://essai.supabase.co/verify", hashed_token: "ab".repeat(28), redirect_to: "http://localhost:3000/auth/callback", verification_type: "magiclink", email_otp: "1" });
  }
  if (path.includes("/admin/users/")) return json({ id: ACCOUNTANT, email: loginEmail, last_sign_in_at: "2026-12-01T00:00:00Z", email_confirmed_at: "2026-12-01T00:00:00Z", created_at: "2026-11-01T00:00:00Z" });
  if (path.endsWith("/profiles")) return json({ id: ACCOUNTANT, role: "finance", display_name: "Compta", email: "admin@essai.test", permissions: ["finance_depenses"], disabled_at: null, avatar_url: null, client_id: null });
  throw new Error(`appel imprévu : ${path}`);
}) as typeof fetch;

let fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) console.log(`  ok  ${name}`); else { fail++; console.log(`ÉCHEC ${name}`, extra); } };
(async () => {
  const { resendFinanceInvite } = await import("../src/lib/finance/team");
  const admin = { user: { id: ADMIN, email: "admin@essai.test" }, demo: false, profile: { id: ADMIN, role: "agency", permissions: null, display_name: "Admin" } } as unknown as Session;
  const sent = await resendFinanceInvite(admin, ACCOUNTANT);
  ok("fiche à l'adresse de l'administrateur : le lien est celui du compte du comptable", asked.join() === "compta@essai.test" && (sent.status === "lien" || sent.status === "envoye") && sent.email === "compta@essai.test", [asked, sent]);
  loginEmail = "admin@essai.test";
  const other = await resendFinanceInvite(admin, ACCOUNTANT);
  ok("lien créé pour un autre compte : refusé, aucun lien rendu", other.status === "erreur" && !JSON.stringify(other).includes("token_hash"), other);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
