/**
 * SupabaseCockpit : le magasin de production (migration 0031). Deux clients possibles :
 *  - celui de la session : la RLS n'ouvre que le cockpit rendu par my_cockpit() ;
 *  - la clé service (API par jeton, lien santé) : elle passe outre la RLS. L'isolement est donc aussi écrit ici : chaque
 *    requête porte `owner_id`, et un compte est toujours vérifié avant qu'on touche à ses soldes, qui n'ont pas cette colonne.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allPages } from "@/lib/data/pages";
import { StoreError } from "@/lib/data/store";
import { refuse } from "./errors";
import { isMeasure, readSettings } from "./schemas";
import { autoWrite, lastOfEach, measureId, type CockpitSharing, type CockpitStore, type MeasureInput, type MeasureRef, type Person, type Written } from "./store";
import { ACCOUNT_KINDS, type Account, type AccountKind, type Balance, type CockpitPrefs, type CockpitSettings, type Connection, type DailyRead, type Measure, type MeasureKey, type MetricKey, type PersonalFacts, type Provider } from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;
type Reply = { data: Row; error: { message: string; code?: string } | null };
const done = ({ data, error }: Reply): Row => { if (error) throw new StoreError(error.message, error.code || "DB"); return data ?? null; };
const num = (v: unknown): number => { const n = Number(v); if (!Number.isFinite(n)) throw new StoreError("valeur illisible", "DB"); return n; };

const MEASURE = "key,account,day,value,source,updated_at", ACCOUNT = "id,name,kind,position,closed_on,created_at,updated_at";
// Le secret d'une connexion n'est jamais lu ici, même avec la clé service.
const CONNECTION = "provider,account,expires_at,last_sync_at,last_error,created_at,updated_at";
const toMeasure = (r: Row): Measure => ({ key: r.key, account: r.account, day: r.day, value: num(r.value), source: r.source, updated_at: r.updated_at });
const toBalance = (r: Row): Balance => ({ account_id: r.account_id, day: r.day, amount: num(r.amount), source: r.source, updated_at: r.updated_at });
const chunks = <T,>(list: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

/**
 * Le cockpit d'un compte, avec la clé service : même règle que my_cockpit() (0031), qui a besoin d'une session. L'appelant a
 * déjà vérifié que ce compte est un administrateur à accès complet.
 */
export async function ownerFor(admin: SupabaseClient, accountId: string): Promise<string> {
  const row = done(await admin.from("cockpit_viewers").select("owner_id").eq("viewer_id", accountId).eq("accepted", true).maybeSingle());
  if (!row) return accountId;
  // Un propriétaire parti ou sans accès complet ne peut plus couper : son cockpit se referme.
  const p = done(await admin.from("profiles").select("role,permissions,disabled_at").eq("id", row.owner_id).maybeSingle());
  return p && p.role === "agency" && p.permissions === null && !p.disabled_at ? row.owner_id : accountId;
}
/**
 * Un compte perd l'accès complet, est désactivé ou supprimé : ses liens de cockpit tombent, dans les deux sens. Rétabli plus tard, il
 * lui faudra une nouvelle invitation et un nouvel accord. Ne lève jamais : la gestion de l'équipe ne doit pas échouer pour ça
 * (migration 0031 absente, base en panne) ; my_cockpit() vérifie de toute façon les droits à chaque lecture.
 */
export async function closeLinksOf(admin: SupabaseClient | null, memberId: string): Promise<void> {
  try { if (admin) await Promise.all((["viewer_id", "owner_id"] as const).map((side) => admin.from("cockpit_viewers").delete().eq(side, memberId))); } catch { /* voir ci-dessus */ }
}
/** Le cockpit de la session : la base le dit, et rend null à qui n'est pas administrateur à accès complet. */
export async function sessionOwner(sb: SupabaseClient): Promise<string> {
  const id = done(await sb.rpc("my_cockpit"));
  if (typeof id !== "string") throw new StoreError("admin_only");
  return id;
}

export class SupabaseCockpit implements CockpitStore {
  readonly demo = false;
  private found: Promise<string> | null = null;
  constructor(private sb: SupabaseClient, readonly viewer: string, private findOwner: () => Promise<string>, private admin: () => SupabaseClient | null) {}

  owner(): Promise<string> { return (this.found ??= this.findOwner()); }
  /** Écrire une connexion demande la clé service : son secret n'est jamais à portée du navigateur. */
  private service(): SupabaseClient { const a = this.admin(); if (!a) throw new StoreError("service_key_missing"); return a; }

  /* ─── Réglages ─── */
  async settings(): Promise<CockpitSettings> {
    return readSettings(done(await this.sb.from("cockpit_settings").select("targets,prefs").eq("owner_id", await this.owner()).maybeSingle()));
  }
  async saveTargets(patch: Partial<Record<MetricKey, number | null>>): Promise<void> {
    const targets: Record<string, number> = { ...(await this.settings()).targets };
    for (const [k, v] of Object.entries(patch)) { if (v == null) delete targets[k]; else targets[k] = v; }
    done(await this.sb.from("cockpit_settings").upsert({ owner_id: await this.owner(), targets }, { onConflict: "owner_id" }));
  }
  async savePrefs(patch: Partial<CockpitPrefs>): Promise<CockpitPrefs> {
    const prefs = { ...(await this.settings()).prefs, ...patch };
    done(await this.sb.from("cockpit_settings").upsert({ owner_id: await this.owner(), prefs }, { onConflict: "owner_id" }));
    return prefs;
  }

  /* ─── Lectures ─── */
  async personal({ since, today }: { since: string; today: string }): Promise<PersonalFacts> {
    const owner = await this.owner();
    const [measures, accounts, read, connections] = await Promise.all([
      allPages<Row>((from, to) => this.sb.from("cockpit_measures").select(MEASURE).eq("owner_id", owner).gte("day", since).order("day").order("key").order("account").range(from, to)),
      this.accounts(),
      this.sb.from("cockpit_reads").select("day,body,source,updated_at").eq("owner_id", owner).lte("day", today).order("day", { ascending: false }).limit(1).maybeSingle().then(done),
      this.sb.from("cockpit_connections").select(CONNECTION).eq("owner_id", owner).then(done),
    ]);
    return { measures: measures.filter((m) => isMeasure(m.key)).map(toMeasure), accounts, balances: await this.balances(accounts.map((a) => a.id)), read: (read as DailyRead | null) ?? null, connections: (connections ?? []) as Connection[] };
  }
  async accounts(): Promise<Account[]> {
    const rows = await this.owner().then((owner) => allPages<Row>((from, to) => this.sb.from("cockpit_accounts").select(ACCOUNT).eq("owner_id", owner).order("position").order("id").range(from, to)));
    return rows.map((r) => ({ ...r, kind: Object.hasOwn(ACCOUNT_KINDS, r.kind) ? r.kind : "autre" }));
  }
  /** Soldes des comptes cités, qui viennent toujours de accounts() : jamais ceux d'un autre propriétaire. */
  private async balances(ids: readonly string[]): Promise<Balance[]> {
    const lists = await Promise.all(chunks(ids, 50).map((part) => allPages<Row>((from, to) => this.sb.from("cockpit_balances").select("account_id,day,amount,source,updated_at").in("account_id", part).order("day").order("account_id").range(from, to))));
    return lists.flat().map(toBalance);
  }
  async measureAccounts(key: MeasureKey): Promise<string[]> {
    const rows: Row[] = done(await this.sb.from("cockpit_measures").select("account").eq("owner_id", await this.owner()).eq("key", key).order("day", { ascending: false }).limit(500)) ?? [];
    return [...new Set(rows.map((r) => String(r.account)))];
  }

  /* ─── Mesures ─── */
  async putMeasures(input: readonly MeasureInput[]): Promise<Written> {
    const owner = await this.owner(), rows = lastOfEach(input), line = ({ key, account, day, value, source }: MeasureInput) => ({ owner_id: owner, key, account, day, value, source });
    const mine = rows.filter((r) => r.source === "toi"), auto = rows.filter((r) => r.source !== "toi");
    for (const part of chunks(mine, 500)) done(await this.sb.from("cockpit_measures").upsert(part.map(line), { onConflict: "owner_id,key,account,day" }));
    if (!auto.length) return { saved: mine.length, kept: [] };

    const days = auto.map((r) => r.day).sort(), keys = [...new Set(auto.map((r) => r.key))];
    const now = new Map((await allPages<Row>((from, to) => this.sb.from("cockpit_measures").select(MEASURE).eq("owner_id", owner).in("key", keys).gte("day", days[0]).lte("day", days[days.length - 1]).order("day").order("key").order("account").range(from, to))).map((r) => [measureId(r), toMeasure(r)]));
    const plan = (what: ReturnType<typeof autoWrite>) => auto.filter((r) => autoWrite(r, now.get(measureId(r))) === what), kept: MeasureRef[] = plan("garder"), replace = plan("remplacer");
    for (const part of chunks(plan("ajouter"), 500)) {
      // Une valeur arrivée entre-temps n'est pas écrasée par l'ajout : elle passe par le remplacement, qui respecte « toi ».
      const made = new Set(((done(await this.sb.from("cockpit_measures").upsert(part.map(line), { onConflict: "owner_id,key,account,day", ignoreDuplicates: true }).select("key,account,day")) ?? []) as MeasureRef[]).map(measureId));
      replace.push(...part.filter((r) => !r.fill && !made.has(measureId(r))));
    }
    // C'est la base qui vérifie, au moment d'écrire, que la ligne n'est pas une saisie de toi.
    for (const part of chunks(replace, 8)) {
      const results = await Promise.all(part.map((r) => this.sb.from("cockpit_measures").update({ value: r.value, source: r.source }).eq("owner_id", owner).eq("key", r.key).eq("account", r.account).eq("day", r.day).neq("source", "toi").select("key").then(done)));
      kept.push(...part.filter((_, i) => !results[i]?.length));
    }
    return { saved: rows.length - kept.length, kept: kept.map(({ key, account, day }) => ({ key, account, day })) };
  }
  async removeMeasures(rows: readonly MeasureRef[]): Promise<void> {
    const owner = await this.owner();
    await Promise.all(rows.map((r) => this.sb.from("cockpit_measures").delete().eq("owner_id", owner).eq("key", r.key).eq("account", r.account).eq("day", r.day).then(done)));
  }

  /* ─── Comptes et soldes ─── */
  async saveAccount({ id, name, kind }: { id: string; name: string; kind: AccountKind }): Promise<Account> {
    const owner = await this.owner(), changed = done(await this.sb.from("cockpit_accounts").update({ name, kind }).eq("id", id).eq("owner_id", owner).select(ACCOUNT).maybeSingle());
    if (changed) return changed;
    const last = done(await this.sb.from("cockpit_accounts").select("position").eq("owner_id", owner).order("position", { ascending: false }).limit(1).maybeSingle());
    return done(await this.sb.from("cockpit_accounts").insert({ id, owner_id: owner, name, kind, position: (last?.position ?? 0) + 1 }).select(ACCOUNT).single());
  }
  async closeAccount(id: string, closedOn: string | null): Promise<void> {
    if (!done(await this.sb.from("cockpit_accounts").update({ closed_on: closedOn }).eq("id", id).eq("owner_id", await this.owner()).select("id").maybeSingle())) throw new StoreError("account_not_found");
  }
  async deleteAccount(id: string): Promise<void> {
    if (!done(await this.sb.from("cockpit_accounts").delete().eq("id", id).eq("owner_id", await this.owner()).select("id").maybeSingle())) throw new StoreError("account_not_found");
  }
  async putBalances(input: readonly Omit<Balance, "updated_at">[]): Promise<{ saved: number; kept: string[] }> {
    const rows = [...new Map(input.map((r) => [`${r.account_id}|${r.day}`, r])).values()], ids = [...new Set(rows.map((r) => r.account_id))];
    if (!rows.length) return { saved: 0, kept: [] };
    const mine: Row[] = done(await this.sb.from("cockpit_accounts").select("id").eq("owner_id", await this.owner()).in("id", ids)) ?? [];
    if (mine.length !== ids.length) throw new StoreError("account_not_found");
    const line = ({ account_id, day, amount, source }: Omit<Balance, "updated_at">) => ({ account_id, day, amount, source }), typed = rows.filter((r) => r.source === "toi"), auto = rows.filter((r) => r.source !== "toi"), kept: string[] = [];
    if (typed.length) done(await this.sb.from("cockpit_balances").upsert(typed.map(line), { onConflict: "account_id,day" }));
    if (auto.length) {
      const made = new Set(((done(await this.sb.from("cockpit_balances").upsert(auto.map(line), { onConflict: "account_id,day", ignoreDuplicates: true }).select("account_id,day")) ?? []) as Row[]).map((r) => `${r.account_id}|${r.day}`));
      await Promise.all(auto.filter((r) => !made.has(`${r.account_id}|${r.day}`)).map(async (r) => {
        const hit = done(await this.sb.from("cockpit_balances").update({ amount: r.amount, source: r.source }).eq("account_id", r.account_id).eq("day", r.day).neq("source", "toi").select("day"));
        if (!hit?.length) kept.push(r.account_id);
      }));
    }
    return { saved: rows.length - kept.length, kept };
  }

  /* ─── Lecture du jour ─── */
  async saveRead({ day, body, source }: Omit<DailyRead, "updated_at">): Promise<boolean> {
    const owner_id = await this.owner(), row = { owner_id, day, body, source };
    if (source === "toi") { done(await this.sb.from("cockpit_reads").upsert(row, { onConflict: "owner_id,day" })); return true; }
    const made = done(await this.sb.from("cockpit_reads").upsert(row, { onConflict: "owner_id,day", ignoreDuplicates: true }).select("day"));
    if (made?.length) return true;
    return !!done(await this.sb.from("cockpit_reads").update({ body, source }).eq("owner_id", owner_id).eq("day", day).neq("source", "toi").select("day"))?.length;
  }

  /* ─── Connexions ─── */
  async saveHealthKey(hash: string): Promise<void> {
    done(await this.service().from("cockpit_connections").upsert({ owner_id: await this.owner(), provider: "sante", secret: hash, account: null, expires_at: null, last_sync_at: null, last_error: null, created_at: new Date().toISOString() }, { onConflict: "owner_id,provider" }));
  }
  async cutConnection(provider: Provider): Promise<void> {
    done(await this.service().from("cockpit_connections").delete().eq("owner_id", await this.owner()).eq("provider", provider));
  }

  /* ─── Mon second compte ─── (toujours avec la session : les règles de la base disent qui peut quoi) */
  async sharing(): Promise<CockpitSharing> {
    const [links, people] = await Promise.all([
      this.sb.from("cockpit_viewers").select("viewer_id,owner_id,accepted").or(`viewer_id.eq.${this.viewer},owner_id.eq.${this.viewer}`).then(done) as Promise<Row[] | null>,
      this.sb.from("profiles").select("id,display_name,email").eq("role", "agency").is("permissions", null).is("disabled_at", null).order("display_name").then(done) as Promise<Row[] | null>,
    ]);
    const all: Person[] = (people ?? []).map((p) => ({ id: p.id, name: p.display_name?.trim() || p.email || "Administrateur", email: p.email ?? null }));
    const person = (id: string): Person => all.find((p) => p.id === id) ?? { id, name: "Un autre compte", email: null }, rows = links ?? [], from = rows.find((l) => l.viewer_id === this.viewer), opened = rows.filter((l) => l.owner_id === this.viewer);
    return {
      others: all.filter((p) => p.id !== this.viewer && !opened.some((l) => l.viewer_id === p.id)), opened: opened.map((l) => ({ ...person(l.viewer_id), accepted: l.accepted === true })),
      from: from ? { ...person(from.owner_id), accepted: from.accepted === true } : null,
    };
  }
  async openTo(profileId: string): Promise<void> {
    const { error } = await this.sb.from("cockpit_viewers").insert({ viewer_id: profileId, owner_id: this.viewer });
    if (!error) return;
    if (error.code === "42501" || error.code === "23514" || error.code === "23503" || error.code === "22P02") throw refuse("Ce compte ne peut pas voir ton cockpit : il faut un autre administrateur à accès complet.");
    if (error.code !== "23505") throw new StoreError(error.message, error.code || "DB");
    const mine = done(await this.sb.from("cockpit_viewers").select("viewer_id").eq("viewer_id", profileId).eq("owner_id", this.viewer).maybeSingle());
    if (!mine) throw refuse("Ce compte a déjà une autre invitation : il doit d'abord la couper.");
  }
  async accept(ownerId: string): Promise<string> {
    const row = done(await this.sb.from("cockpit_viewers").update({ accepted: true }).eq("viewer_id", this.viewer).eq("owner_id", ownerId).select("owner_id").maybeSingle());
    if (!row) throw refuse("Cette invitation n'est plus là. Recharge la page.");
    this.found = null;
    return row.owner_id;
  }
  async cut(profileId: string): Promise<void> {
    const pair = (viewer: string, owner: string) => this.sb.from("cockpit_viewers").delete().eq("viewer_id", viewer).eq("owner_id", owner).select("viewer_id").then(done) as Promise<Row[] | null>;
    const [a, b] = await Promise.all([pair(profileId, this.viewer), pair(this.viewer, profileId)]);
    if (!a?.length && !b?.length) throw refuse("Ce lien n'existe plus. Recharge la page.");
    this.found = null;
  }
}
