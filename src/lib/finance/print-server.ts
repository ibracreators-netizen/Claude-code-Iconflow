import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getClientPreview, getStore, requireClient } from "@/lib/auth/session";
import { demoFinanceTables } from "@/lib/data/demo-store";
import { invoiceLedger, type InvoiceLedger, type PieceView } from "@/lib/data/invoices";
import { StoreError, type DataStore } from "@/lib/data/store";
import type { Invoice } from "@/lib/data/types";
import { classifyInfra } from "@/lib/infra-errors";
import { canAccess, homeFor, type ModuleKey } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_PREFS, EMPTY_ISSUER, type ClientBilling, type FinancePrefs, type Issuer } from "./types";

/** Tout ce qu'il faut pour imprimer une pièce, une fois le droit de la lire vérifié. */
export interface Printable {
  view: PieceView; ledger: InvoiceLedger; issuer: Issuer; prefs: FinancePrefs; billing: ClientBilling | null;
  client: { name: string; city: string; email: string } | null;
  /** L'écran signale ce qui reste à compléter : équipe et comptable seulement (jamais un client, ni l'aperçu client), et une fois Finance en place. */
  hints: boolean;
  /** Fiche de la pièce dans l'application de ce compte. */
  back: string;
}

/** Pages de Finance d'où l'on ouvre une pièce : l'une d'elles suffit pour l'imprimer. */
const FINANCE_PAGES: ModuleKey[] = ["finance_factures", "finance_encaissements", "finance_ventes", "finance_clients"];

/**
 * Une pièce à imprimer, ou null si elle n'existe pas pour ce compte. Peuvent la lire : l'agence avec « Facturation », un comptable avec une
 * page de Finance ci-dessus, le client pour sa propre pièce émise, et l'agence en aperçu de l'espace client (`asClient`), qui voit ce que voit
 * le client. La pièce, ses paiements et ses avoirs sont lus avec les droits du compte.
 */
export const printable = cache(async (id: string, asClient: boolean): Promise<Printable | null> => {
  const own = await getStore(), { profile } = own.session, { role } = profile;
  const preview = role === "agency" && asClient && canAccess(profile, "clients") && !!(await getClientPreview());
  if (role === "agency" && !preview && !canAccess(profile, "factures")) redirect("/studio?refuse=factures");
  if (role === "marketing" || (role === "finance" && !FINANCE_PAGES.some((m) => canAccess(profile, m)))) redirect(homeFor(profile));
  const store: DataStore = preview ? await requireClient() : own;
  const invoice = await store.invoice(id);
  if (!invoice) return null;
  const [ledger, client, head] = await Promise.all([invoiceLedger(store, { clientId: invoice.client_id }), buyer(store, invoice.client_id), letterhead(store, invoice)]);
  const view = ledger.byId.get(id);
  if (!view) return null; // supprimée ou repassée en brouillon entre les deux lectures
  const internal = !preview && role !== "client", { ready, ...rest } = head;
  return { view, ledger, client, ...rest, hints: internal && ready, back: `${internal ? (role === "finance" ? "/finance" : "/studio") : "/app"}/factures/${id}` };
});

/** Nom du client. Un comptable ne lit pas la table des clients : il passe par la fonction réduite de Finance. */
async function buyer(store: DataStore, id: string): Promise<Printable["client"]> {
  if (store.session.profile.role !== "finance") { const c = await store.client(id); return c ? { name: c.name, city: c.city ?? "", email: c.contact_email ?? "" } : null; }
  if (store.session.demo) { const c = demoFinanceTables().clients.find((x) => x.id === id); return c ? { name: c.name, city: "", email: c.contact_email ?? "" } : null; }
  const { data, error } = await (await createClient()).rpc("finance_clients").eq("id", id).maybeSingle<{ name: string; contact_email: string | null }>();
  if (error) throw new StoreError(error.message, error.code);
  return data ? { name: data.name, city: "", email: data.contact_email ?? "" } : null;
}

/** `ready` : la base a de quoi enregistrer ces informations (migration 0030 appliquée). */
type Head = Pick<Printable, "issuer" | "prefs" | "billing"> & { ready: boolean };
type Json = Record<string, unknown>;
/** Démo de Finance, posée en mémoire par son magasin (finance/demo-store.ts) ; absente tant que personne n'a ouvert Finance. */
const demoHead = (globalThis as { __iconflowFinanceDemo?: { issuer?: Partial<Issuer>; prefs?: Partial<FinancePrefs>; billing?: ClientBilling[] } });

/**
 * Émetteur, choix de TVA et coordonnées de facturation du client. La clé service passe outre les droits du compte : à n'appeler qu'après avoir
 * vérifié qu'il peut lire cette pièce. Sans la migration 0030, rien n'est rempli et la page s'imprime comme avant.
 */
async function letterhead(store: DataStore, invoice: Invoice): Promise<Head> {
  if (store.session.demo) {
    const demo = demoHead.__iconflowFinanceDemo;
    return { ready: !!demo, issuer: { ...EMPTY_ISSUER, ...demo?.issuer }, prefs: { ...DEFAULT_PREFS, ...demo?.prefs }, billing: demo?.billing?.find((b) => b.client_id === invoice.client_id) ?? null };
  }
  const admin = createAdminClient(), db = admin ?? (await createClient());
  let ready = true;
  const rows = async (q: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<Json[]> => {
    const { data, error } = await q;
    if (error && classifyInfra(error.code, error.message)?.kind === "table") { ready = false; return []; } // migration 0030 pas encore appliquée
    if (error) throw new StoreError(error.message, error.code);
    return (data as Json[] | null) ?? [];
  };
  const [settings, billing] = await Promise.all([
    rows(db.from("finance_settings").select("key,value").in("key", ["issuer", "prefs"])),
    rows(db.from("finance_client_billing").select("*").eq("client_id", invoice.client_id).limit(1)),
  ]);
  if (!admin && !settings.length) ready = false; // sans clé service, « rien de rempli » et « rien de lisible » se confondent : ne rien affirmer
  const saved = (key: string) => (settings.find((s) => s.key === key)?.value ?? {}) as Json;
  // Une valeur d'un autre type que prévu ne s'imprime pas : elle compte comme non remplie.
  const read = <T extends object>(base: T, value: Json): T => Object.fromEntries(Object.entries(base).map(([k, v]) => [k, typeof value[k] === typeof v ? value[k] : v])) as T;
  return { ready, issuer: read(EMPTY_ISSUER, saved("issuer")), prefs: read(DEFAULT_PREFS, saved("prefs")), billing: (billing[0] as unknown as ClientBilling | undefined) ?? null };
}
