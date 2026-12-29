/**
 * Vérification hors ligne des réglages de toutes les applications : un seul modèle, droit au but.
 * Pas de phrase d'explication, un titre et un retour sur téléphone pour chaque rubrique, aucune adresse morte, et le menu montre où il manque
 * quelque chose. Lancer : pnpm dlx tsx scripts/reglages-selfcheck.ts
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { SHELLS } from "../src/components/layout/shell-config";
import { studioNav } from "../src/components/layout/nav";
import { matchesPrefix } from "../src/components/layout/shell-config";
import { BANK_GUIDE_HREF } from "../src/lib/cockpit/bank";
import { financeHome } from "../src/lib/finance/access";
import { MK_APPS } from "../src/lib/marketing/apps";
import { FINANCE_MODULE_KEYS } from "../src/lib/permissions";
import { terminal } from "../src/app/(finance)/finance/reglages/_components/terminal";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) pass++; else { fail++; console.log(`ÉCHEC ${name} ${typeof extra === "string" ? extra : JSON.stringify(extra)}`); } };
const APP = "src/app", read = (f: string) => readFileSync(f, "utf8");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

/* Toutes les adresses de l'application, telles que Next.js les ouvre. */
const routes = walk(APP).filter((f) => /[\\/]page\.tsx$/.test(f)).map((f) => ({ file: f, path: `/${relative(APP, f).split(/[\\/]/).slice(0, -1).filter((s) => !/^\(.*\)$/.test(s)).join("/")}` }));
const pageOf = (href: string) => routes.find((r) => r.path === href.split(/[?#]/)[0]);
const redirects = (file: string) => /\bredirect\("([^"]+)"\)/.exec(read(file))?.[1] ?? null;
/** Une ancienne adresse ne fait que renvoyer ailleurs. */
const moved = (r: { file: string }) => read(r.file).length < 400 && !!redirects(r.file);

/* Anciennes adresses : toutes ouvrent leur nouvelle place, en un seul saut. */
const OLD = { "/finance/parametres": "/finance/reglages", "/finance/compte": "/finance/reglages/compte", "/finance/equipe": "/finance/reglages/equipe", "/marketing/parametres": "/marketing/reglages", "/marketing/compte": "/marketing/reglages/compte", "/cockpit/parametres": "/cockpit/compte" };
for (const [from, to] of Object.entries(OLD)) { const page = pageOf(from), next = page && redirects(page.file); ok(`${from} mène à ${to}`, next === to && !!pageOf(to) && !moved(pageOf(to)!), next); }

/* Chaque rubrique a son titre et son retour sur téléphone. */
const settings = routes.filter((r) => /^\/(finance|marketing)\/reglages(\/|$)|^\/cockpit\/compte$/.test(r.path) && !moved(r) && !/leaveRetiredPage/.test(read(r.file)));
for (const r of settings) {
  const app = SHELLS[r.path.split("/")[1] as keyof typeof SHELLS], title = app.subPages.find((s) => matchesPrefix(r.path, s.prefix));
  ok(`${r.path} : titre et retour propres`, title?.prefix === r.path && !!pageOf(title.back) && title.back !== r.path, title);
}
ok("les rubriques attendues existent", ["entreprise", "paiement", "tva", "numerotation", "connexions", "equipe", "compte"].every((k) => pageOf(`/finance/reglages/${k}`)) && ["general", "pipeline", "integrations", "equipe", "import", "compte"].every((k) => pageOf(`/marketing/reglages/${k}`)) && ["compte", "emails", "api", "base"].every((k) => pageOf(`/studio/parametres/${k}`)));
ok("une seule entrée, « Réglages », dans chaque application", (["marketing", "finance"] as const).every((k) => SHELLS[k].settingsHref === `/${k}/reglages`) && studioNav.flatMap((g) => g.items).some((i) => i.href === "/studio/parametres" && i.label === "Réglages"));

/* Droit au but : aucune phrase sous un titre ou un champ. */
const files = [...walk(`${APP}/(finance)/finance/reglages`), ...walk(`${APP}/(marketing)/marketing/reglages`), ...walk(`${APP}/(studio)/studio/parametres`), ...walk(`${APP}/(portal)/app/compte`), `${APP}/(cockpit)/cockpit/compte/page.tsx`, `${APP}/(cockpit)/cockpit/connexions/page.tsx`, ...walk("src/components/settings")].filter((f) => f.endsWith(".tsx"));
const wordy = files.filter((f) => /<(PageHeader|Panel|CardHeader|SettingsPage|SettingsCard|SettingsRow|KitField)\b[^>]*\b(description|hint)=/.test(read(f)));
ok("pas de texte d'explication sous un titre ou un champ", !wordy.length, wordy);
const tips = files.flatMap((f) => [...read(f).matchAll(/\btip="([^"]+)"/g)].map((m) => m[1]));
ok("les info-bulles tiennent en une ou deux phrases courtes", tips.length > 3 && tips.every((t) => t.length <= 150), tips.filter((t) => t.length > 150));

/* Aucun lien mort, ni vers une ancienne adresse. */
const links = [...files, ...walk("src/components/cockpit"), ...walk(`${APP}/(finance)/finance`).filter((f) => f.endsWith(".tsx"))].flatMap((f) => [...read(f).matchAll(/\bhref="(\/[^"]*)"/g)].map((m) => ({ f, href: m[1] })));
const dead = links.filter(({ href }) => !/^\/(api|auth|print|brand)\//.test(href) && !(pageOf(href) || routes.some((r) => r.path.includes("[") && new RegExp(`^${r.path.replace(/\[\.{3}[^\]]+\]/g, ".+").replace(/\[[^\]]+\]/g, "[^/]+")}$`).test(href.split(/[?#]/)[0]))));
ok("aucun lien mort", links.length > 20 && !dead.length, dead);
ok("aucun lien vers une ancienne adresse", !links.some(({ href }) => href.split(/[?#]/)[0] in OLD), links.filter(({ href }) => href.split(/[?#]/)[0] in OLD));
ok("applications, retours et guide de la banque : adresses vivantes", [...MK_APPS.map((a) => a.href), ...FINANCE_MODULE_KEYS.map(financeHome), BANK_GUIDE_HREF].every((h) => { const p = pageOf(h); return !!p && !moved(p); }), [...MK_APPS.map((a) => a.href), ...FINANCE_MODULE_KEYS.map(financeHome)].filter((h) => !pageOf(h)));

/* Commandes de terminal : une version précise du script, qui existe dans le dépôt. */
for (const name of ["airwallex", "whop"] as const) { const c = terminal(name); ok(`commande ${name} : version figée, script présent, aucune clé`, new RegExp(`^curl -fsSL https://raw\\.githubusercontent\\.com/[\\w-]+/[\\w-]+/[0-9a-f]{40}/scripts/ajouter-${name}\\.sh -o /tmp/${name}\\.sh && bash /tmp/${name}\\.sh$`).test(c) && existsSync(`scripts/ajouter-${name}.sh`), c); }

console.log(`${pass} vérifications réussies, ${fail} échec${fail > 1 ? "s" : ""}.`);
if (fail) process.exit(1);
