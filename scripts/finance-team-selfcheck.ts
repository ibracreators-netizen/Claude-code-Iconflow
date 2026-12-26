/**
 * Vérification hors ligne des accès à IconFlow Finance : qui ouvre quoi, la coque (onglets, titres, retours), l'invitation
 * d'un comptable (pages cochées, adresse déjà prise, erreurs traduites, e-mail) et la recherche. Aucune base, aucun réseau.
 * Lancer : pnpm dlx tsx scripts/finance-team-selfcheck.ts
 */
import { financeApps } from "../src/app/(finance)/finance/_lib/apps";
import { MAX_HITS, searchFinance } from "../src/app/(finance)/finance/_lib/search";
import { financeNav } from "../src/components/layout/nav";
import { matchesPrefix, SHELLS, shellTabs } from "../src/components/layout/shell-config";
import { demoSession } from "../src/lib/data/demo-store";
import type { Profile } from "../src/lib/data/types";
import { financeInviteEmail, magicLinkEmail } from "../src/lib/email/templates";
import type { FinanceStore } from "../src/lib/finance/store";
import { checkFinanceInvite, explainFinanceError, FINANCE_PAGE_CHOICES, financeAccountProblem, financePages, MAX_MESSAGE, MAX_NAME, pagesSummary } from "../src/lib/finance/team-errors";
import { FINANCE_MIGRATION } from "../src/lib/finance/types";
import { openSpaces, spaceLinks } from "../src/lib/marketing/spaces";
import * as rights from "../src/lib/permissions";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) { pass++; console.log(`  ok  ${name}`); } else { fail++; console.log(`ÉCHEC ${name}`, extra); } };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
type Who = Pick<Profile, "role" | "permissions">;
const DEFAULT: string[] = rights.FINANCE_DEFAULT_MODULES;
const admin: Who = { role: "agency", permissions: null };
const limited: Who = { role: "agency", permissions: ["dashboard", "equipe", "factures", ...rights.FINANCE_MODULE_KEYS] };
const media: Who = { role: "agency", permissions: ["dashboard", "marketing_dashboard"] };
const closer: Who = { role: "marketing", permissions: ["marketing_espace", ...rights.FINANCE_MODULE_KEYS] };
const client: Who = { role: "client", permissions: null };
const accountant: Who = { role: "finance", permissions: [...DEFAULT] };
const greedy: Who = { role: "finance", permissions: rights.ALL_MODULE_KEYS };

(async () => {
  console.log("Qui ouvre quoi");
  ok("comptable : ses pages cochées, et rien d'autre", same(rights.allowedModules(accountant), DEFAULT), rights.allowedModules(accountant));
  ok("pages habituelles : ni Réglages (IBAN) ni Équipe et accès", !DEFAULT.includes("finance_reglages") && !DEFAULT.includes("finance_equipe"));
  ok("comptable à qui l'on aurait tout écrit en base : jamais Studio, Marketing ni la gestion des accès", same(rights.allowedModules(greedy), rights.FINANCE_ASSIGNABLE_MODULES), rights.allowedModules(greedy));
  ok("comptable sans liste en base : aucune page (jamais « accès complet »)", rights.allowedModules({ role: "finance", permissions: null }).length === 0 && !rights.hasFullAccess({ role: "finance", permissions: null }));
  ok("administrateur : toutes les pages de Finance", rights.FINANCE_MODULE_KEYS.every((k) => rights.canAccess(admin, k)));
  for (const [name, who] of [["membre limité", limited], ["commercial", closer], ["client", client]] as const) ok(`${name}, même avec des clés de Finance en base : aucune page de Finance`, rights.allowedModulesIn(who, "finance").length === 0);
  ok("les pages de Finance ne s'accordent pas depuis Studio", !rights.normalizePermissions([...rights.FINANCE_MODULE_KEYS])!.some((k) => k.startsWith("finance_")));
  const target = { ...accountant, id: "c" };
  ok("un comptable n'est géré que par l'administrateur", rights.canManageAccount({ ...admin, id: "a" }, target) && !rights.canManageAccount({ ...limited, id: "m" }, target) && !rights.canManageAccount({ ...accountant, id: "x" }, target));

  console.log("Applications ouvertes et commutateur");
  const spaces = (w: Who) => openSpaces(w).map((s) => s.space).join("+");
  ok("administrateur : les quatre, dans l'ordre", spaces(admin) === "studio+marketing+finance+cockpit", spaces(admin));
  ok("agence avec une page de Marketing : deux", spaces(media) === "studio+marketing", spaces(media));
  ok("membre limité, commercial, comptable, client : une ou aucune", same([limited, closer, accountant, client].map(spaces), ["studio", "marketing", "finance", ""]), [limited, closer, accountant, client].map(spaces));
  ok("Cockpit : l'administrateur à accès complet, et personne d'autre", rights.canAccessSpace(admin, "cockpit") && ![limited, media, closer, accountant, client].some((w) => rights.canAccessSpace(w, "cockpit")) && !rights.STUDIO_MODULES.some((m) => (m.space as string) === "cockpit"));
  ok("une seule application : pas de commutateur", spaceLinks(accountant, "finance") === undefined && spaceLinks(limited, "studio") === undefined && spaceLinks(closer, "marketing") === undefined);
  ok("commutateur : une seule application marquée, la bonne", same(spaceLinks(admin, "finance")?.filter((l) => l.active).map((l) => l.href), ["/finance"]));
  ok("page d'accueil de chacun", same([admin, closer, accountant, client].map(rights.homeFor), ["/studio", "/marketing", "/finance", "/app"]));
  ok("comptable sans page : aucune application (le hub le dit, sans boucle)", spaces({ role: "finance", permissions: [] }) === "");

  console.log("Coque : barre, onglets, titres et retours du téléphone");
  const c = SHELLS.finance, pages = financeNav.flatMap((g) => g.items);
  const title = (path: string) => c.subPages.find((s) => matchesPrefix(path, s.prefix));
  ok("une page de la barre par droit, dans l'ordre des droits ; l'équipe est une rubrique des réglages", same(pages.map((p) => p.module), rights.FINANCE_MODULE_KEYS.filter((m) => m !== "finance_equipe")) && title("/finance/reglages/equipe")?.title === "Équipe et accès", pages.map((p) => p.module));
  ok("ordre demandé", same(pages.map((p) => p.href), ["/finance", "/finance/ventes", "/finance/factures", "/finance/encaissements", "/finance/depenses", "/finance/clients", "/finance/exports", "/finance/reglages"]), pages.map((p) => p.href));
  const tabs = (w: Who) => shellTabs(c, rights.allowedModules(w)).map((t) => t.href.replace("/finance", "") || "/").join(" ");
  ok("onglets : Accueil, Factures, Encaissements, Dépenses", tabs(admin) === "/ /factures /encaissements /depenses" && tabs(accountant) === tabs(admin), tabs(admin));
  ok("onglets selon les droits : une page fermée laisse sa place", !tabs({ role: "finance", permissions: ["finance_depenses", "finance_clients"] }).includes("factures") && tabs({ role: "finance", permissions: ["finance_depenses", "finance_clients"] }).startsWith("/depenses"), tabs({ role: "finance", permissions: ["finance_depenses", "finance_clients"] }));
  ok("chaque page de la barre a son titre sur téléphone", pages.filter((p) => p.href !== "/finance").every((p) => title(p.href)?.title === p.label), pages.map((p) => [p.label, title(p.href)?.title]));
  ok("fiches et formulaires : titre et retour vers leur liste", same(["ventes/a", "factures/a", "factures/nouvelle", "depenses/a", "depenses/nouvelle", "clients/a"].map((p) => { const t = title(`/finance/${p}`)!; return `${t.title} ← ${t.back.split("/")[2]}`; }),
    ["Vente ← ventes", "Facture ← factures", "Nouvelle facture ← factures", "Dépense ← depenses", "Ajouter une dépense ← depenses", "Client ← clients"]));
  ok("chaque retour mène à une page connue", c.subPages.every((s) => s.back === "/finance" || s.back === c.appsHref || !!title(s.back)));
  ok("pas de cloche tant que Finance n'a rien à compter ; Marketing garde la sienne", c.notificationsHref === null && SHELLS.marketing.notificationsHref === "/marketing/notifications");
  const apps = (w: Who) => financeApps(rights.allowedModules(w)).map((g) => `${g.key}:${g.apps.length}`).join(" ");
  ok("Applications selon les droits, jamais de famille vide", apps(admin) === "comptabilite:7 gestion:2 compte:2" && apps(accountant) === "comptabilite:7 compte:2", [apps(admin), apps(accountant)]);

  console.log("Invitation : saisie et pages cochées");
  const code = (i: Parameters<typeof checkFinanceInvite>[0]) => checkFinanceInvite(i)?.code ?? null, good = { name: "Camille Bertin", email: "camille@exemple.test" };
  ok("saisie correcte", code(good) === null && code({ ...good, pages: ["finance_factures"], message: "Bienvenue" }) === null);
  ok("nom absent ou trop long, e-mail faux, message trop long", same([code({ ...good, name: " " }), code({ ...good, name: "x".repeat(MAX_NAME + 1) }), code({ ...good, email: "camille@" }), code({ ...good, message: "x".repeat(MAX_MESSAGE + 1) })], ["nom", "nom", "email_invalide", "inconnu"]));
  ok("aucune page, ou seulement des pages interdites : refusé", code({ ...good, pages: [] }) === "pages" && code({ ...good, pages: ["finance_equipe", "equipe", "*"] }) === "pages");
  ok("pages : liste absente = habituelles ; clés étrangères retirées", same(financePages(), DEFAULT) && same(financePages(["finance_equipe", "marketing_crm", "finance_reglages", "finance_accueil"]), ["finance_accueil", "finance_reglages"]) && same(financePages("tout"), []));
  ok("cases : toutes les pages accordables, avec une phrase ; Réglages prévient pour l'IBAN", same(FINANCE_PAGE_CHOICES.map((p) => p.key), rights.FINANCE_ASSIGNABLE_MODULES) && FINANCE_PAGE_CHOICES.every((p) => !!p.hint) && FINANCE_PAGE_CHOICES.at(-1)!.hint === "Réglages montre l'IBAN de l'agence.");
  ok("résumé des pages", same([pagesSummary(rights.FINANCE_ASSIGNABLE_MODULES), pagesSummary(DEFAULT), pagesSummary(["finance_depenses", "finance_factures"]), pagesSummary(["equipe"])], ["Toutes les pages", "Toutes sauf Réglages", "Factures et devis, Dépenses", "Aucune page"]), pagesSummary(["finance_depenses", "finance_factures"]));

  console.log("Adresse déjà prise : refus clair, jamais de fusion");
  const taken = (role: string, over: Partial<Parameters<typeof financeAccountProblem>[0]> = {}) => financeAccountProblem({ id: "u1", role, client_id: null, permissions: [], disabled: false, signedIn: true, ...over });
  ok("administrateur", /administrateur/.test(taken("agency", { permissions: null }).title) && !taken("agency", { permissions: null }).fix);
  ok("Studio, Marketing (agence ou commercial), client", /dans Studio/.test(taken("agency", { permissions: ["taches"] }).title) && /dans Marketing/.test(taken("agency", { permissions: media.permissions }).title) && /dans Marketing/.test(taken("marketing").title) && /d'un client/.test(taken("client", { client_id: "c1" }).title));
  ok("aucun de ces refus ne propose de reprendre le compte", [taken("agency", { permissions: ["taches"] }), taken("marketing"), taken("client", { client_id: "c1" }), taken("client"), taken("client", { signedIn: null }), taken("client", { signedIn: false, disabled: true })].every((p) => p.code === "email_autre_compte" && !p.fix));
  ok("compte sans espace, jamais utilisé : on peut le reprendre", taken("client", { signedIn: false }).fix === "reprendre");
  ok("déjà comptable : en attente → renvoyer, coupé → rétablir, actif → rien à faire", same([taken("finance", { signedIn: false }).fix, taken("finance", { disabled: true, signedIn: false }).fix, taken("finance").fix ?? null, taken("finance").code], ["renvoyer", "retablir", null, "deja_membre"]));

  console.log("Erreurs traduites");
  const explain = (e: unknown) => explainFinanceError(e, { redirect: "https://exemple.test/auth/callback" });
  const late = [{ code: "23514", message: 'new row for relation "profiles" violates check constraint "profiles_role_check"' }, { code: "42P01", message: 'relation "public.finance_settings" does not exist' }, { code: "PGRST205", message: "Could not find the table 'public.finance_settings' in the schema cache" }].map(explain);
  ok("base sans la migration : elle est nommée, sans détail technique", late.every((p) => p.code === "base_pas_a_jour" && p.help.includes(FINANCE_MIGRATION) && !p.technical), late);
  ok("contrainte de rôle : le message parle des comptes Comptable", /Comptable/.test(late[0].title) && !/Marketing/.test(late[0].title + late[0].help));
  ok("autre panne : jamais prise pour une migration manquante", explain(new Error("fetch failed")).code !== "base_pas_a_jour" && explain({ status: 429, message: "email rate limit exceeded" }).code !== "base_pas_a_jour");

  console.log("E-mails");
  const link = "https://exemple.test/auth/confirm?token_hash=abc&type=invite&next=%2Ffinance";
  const mail = financeInviteEmail({ name: "Camille <b>Bertin</b>", inviter: "Alex", message: "Voici <script>x</script>\nton accès", link });
  ok("invitation au nom de Finance, jamais de Studio", /Finance/.test(mail.subject) && !/Studio|Marketing/.test(mail.subject + mail.text), mail.subject);
  ok("rien de ce qu'on saisit ne devient du code", !/<script|<b>Bertin/.test(mail.html) && mail.html.includes("&lt;script&gt;"));
  ok("le lien est dans le bouton et en clair", mail.html.includes(link.replace(/&/g, "&amp;")) && mail.text.includes(link));
  ok("lien de connexion au nom de Finance", /Finance/.test(magicLinkEmail({ name: "Camille", link, tone: "tu", app: "IconFlow Finance" }).subject));

  console.log("Recherche");
  const line = (label: string, unit_price: number) => ({ id: "l", label, qty: 1, unit_price, vat_pct: 20 });
  const invoice = (id: string, day: string, over = {}) => ({ id, number: `F-2026-000${id}`, type: "facture", status: "envoyee", client_id: "c1", issue_date: day, notes: null, lines: [line("Création de contenu", 100)], ...over });
  const store = {
    invoices: async () => [invoice("1", "2026-11-01"), invoice("2", "2026-12-01"), invoice("3", "2026-10-01", { client_id: "disparu", lines: [line("Conseil", 50)] })],
    payments: async () => [],
    clients: async () => [{ id: "c1", name: "Éclat Bijoux", contact_email: "bonjour@eclat.test", created_at: "2026-01-01" }],
    sales: async () => [{ prospect_id: "p1", signed_at: "2026-12-02", amount_ht: null, company: "Éclat Bijoux", contact_name: "Nora", client_name: null, email: null, closer_name: "Clara" }],
    expenses: async () => Array.from({ length: MAX_HITS + 3 }, (_, i) => ({ id: `e${i}`, supplier: "Éclat Studio", label: null, category: "autre", note: null, receipt_name: null, amount_ttc: 12, expense_date: `2026-12-${String(i + 1).padStart(2, "0")}` })),
  } as unknown as Pick<FinanceStore, "invoices" | "payments" | "clients" | "sales" | "expenses">;
  const all = () => true, find = async (q: string, s = store, can: (m: rights.ModuleKey) => boolean = all) => Object.fromEntries((await searchFinance(s, q, can)).map((x) => [x.key, x]));
  const r = await find("ECLAT");
  ok("sans accent ni majuscule, dans les quatre familles", same(Object.values(r).map((x) => x.total), [2, 1, 1, MAX_HITS + 3]), Object.values(r).map((x) => [x.key, x.total]));
  ok("les plus récentes d'abord, huit au maximum, total exact", same(r.factures.hits.map((h) => h.id), ["2", "1"]) && r.depenses.hits.length === MAX_HITS && r.depenses.hits[0].id === `e${MAX_HITS + 2}`);
  ok("chaque résultat ouvre sa fiche", same([r.factures, r.clients, r.ventes, r.depenses].map((x) => x.hits[0].href), ["/finance/factures/2", "/finance/clients/c1", "/finance/ventes/p1", `/finance/depenses/e${MAX_HITS + 2}`]));
  ok("montant inconnu : « à compléter », jamais 0", r.ventes.hits[0].meta === "à compléter");
  ok("tous les mots comptent", (await find("eclat contenu")).factures.total === 2 && (await find("eclat conseil")).factures.total === 0);
  ok("seulement les familles permises", same(Object.keys(await find("eclat", store, (m) => m === "finance_clients")), ["clients"]));
  const broken = await find("eclat", { ...store, sales: async () => { throw new Error("panne"); } });
  ok("une lecture qui échoue se dit, sans gêner les autres", broken.ventes.failed === true && !broken.factures.failed && broken.factures.total === 2);

  // L'état affiché est celui des pages (calculé avec les paiements), pas le statut enregistré, et avec les mots du type de pièce.
  const far = "2099-01-01", past = "2026-01-31", pay = (invoice_id: string, amount: number) => ({ id: `p-${invoice_id}`, invoice_id, amount, paid_on: "2026-01-15" });
  const pieces = { ...store, payments: async () => [pay("part", 20), pay("solde", 120)] as never, invoices: async () => [
    invoice("retard", "2026-01-01", { due_date: past }), invoice("attente", "2026-01-02", { due_date: far }), invoice("part", "2026-01-03", { due_date: far }),
    invoice("solde", "2026-01-04", { due_date: past, status: "payee", paid_from_payments: true }), invoice("projet", "2026-01-05", { due_date: far, status: "brouillon", number: "Brouillon-1" }),
    invoice("devis", "2026-01-06", { due_date: past, type: "devis", status: "payee" }), invoice("avoir", "2026-01-07", { due_date: past, type: "avoir" }),
  ] as never };
  const shown = Object.fromEntries((await find("eclat", pieces, (m) => m === "finance_factures")).factures.hits.map((h) => [h.id, h]));
  const states: Record<string, string> = { retard: "Facture · En retard", attente: "Facture · À encaisser", part: "Facture · Payée en partie", solde: "Facture · Payée", projet: "Facture · 5 janv. 2026", devis: "Devis · Accepté", avoir: "Avoir · Émis" };
  for (const [id, words] of Object.entries(states)) ok(`état affiché : ${words}`, !!shown[id]?.sub.startsWith(words), shown[id]?.sub);
  const plain = (v?: string) => (v ?? "").replace(/\s/g, " ").replace("−", "-");
  ok("un avoir s'affiche en négatif, une facture en positif", plain(shown.avoir?.meta) === "-120,00 €" && plain(shown.solde?.meta) === "120,00 €", [shown.avoir?.meta, shown.solde?.meta]);
  ok("« en retard » trouve les factures en retard, et elles seules", same((await find("en retard", pieces)).factures.hits.map((h) => h.id), ["retard"]));

  console.log("Démonstration");
  const demo = demoSession("finance");
  ok("« Comptable (essai) » : rôle finance, pages habituelles, aucun client", !!demo?.demo && demo.profile.role === "finance" && same(demo.profile.permissions, DEFAULT) && demo.profile.client_id === null, demo?.profile);

  console.log(`\n${pass} vérifications réussies, ${fail} en échec.`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
