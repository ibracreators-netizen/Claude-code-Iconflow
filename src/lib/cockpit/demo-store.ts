/**
 * DemoCockpit : le magasin en mémoire (sans base reliée). Il refuse ce que la base refuse, pour qu'un écran qui marche en démo
 * marche en production. Le premier administrateur qui ouvre le Cockpit y trouve les données d'essai ; les autres, un cockpit vide.
 */
import { StoreError } from "@/lib/data/store";
import { dayOf } from "@/lib/finance/calc";
import { cockpitSeed } from "./demo-seed";
import { refuse } from "./errors";
import { FIRST_DAY, isDay } from "./schemas";
import { autoWrite, lastOfEach, measureId, type CockpitSharing, type CockpitStore, type MeasureInput, type MeasureRef, type Person, type Written } from "./store";
import { ACCOUNT_KINDS, DEFAULT_COCKPIT_PREFS, MEASURES, type Account, type AccountKind, type Balance, type CockpitPrefs, type CockpitSettings, type Connection, type DailyRead, type FinanceFacts, type MarketingFacts, type Measure, type MeasureKey, type MetricKey, type PersonalFacts, type Provider } from "./types";

interface Box { measures: Map<string, Measure>; accounts: Account[]; balances: Map<string, Balance>; settings: CockpitSettings; reads: Map<string, DailyRead>; connections: (Connection & { secret: string })[] }
interface Demo { day: string; boxes: Map<string, Box>; links: { viewer: string; owner: string; accepted: boolean }[]; marketing: MarketingFacts; finance: FinanceFacts }
const g = globalThis as unknown as { __iconflowCockpitDemo?: Demo };

const copy = <T,>(v: T): T => structuredClone(v);
const empty = (): Box => ({ measures: new Map(), accounts: [], balances: new Map(), settings: { targets: {}, prefs: copy(DEFAULT_COCKPIT_PREFS) }, reads: new Map(), connections: [] });
const balanceId = (b: Pick<Balance, "account_id" | "day">) => `${b.account_id}|${b.day}`;
const refused = () => new StoreError("Valeur refusée.", "23514");

function demo(): Demo {
  // Un jour de plus : les données d'essai se refont autour du nouveau jour (elles sont inventées, et vivent en mémoire).
  const day = dayOf(new Date());
  if (g.__iconflowCockpitDemo?.day !== day) { const s = cockpitSeed(); g.__iconflowCockpitDemo = { day, boxes: new Map(), links: [], marketing: s.marketing, finance: s.finance }; }
  return g.__iconflowCockpitDemo!;
}
function box(owner: string): Box {
  const d = demo();
  let b = d.boxes.get(owner);
  if (!b) {
    b = empty();
    if (!d.boxes.size) {
      const s = cockpitSeed();
      b = { ...b, measures: new Map(s.measures.map((m) => [measureId(m), m])), accounts: s.accounts, balances: new Map(s.balances.map((x) => [balanceId(x), x])), settings: s.settings, connections: s.connections.map((c) => ({ ...c, secret: "" })) };
    }
    d.boxes.set(owner, b);
  }
  return b;
}
export function resetCockpitDemo(): void { g.__iconflowCockpitDemo = undefined; }
/** L'agence de la démo du Cockpit : inventée elle aussi, à part des démos de Marketing (vide) et de Finance (quelques lignes). */
export const demoAgency = (): { marketing: MarketingFacts; finance: FinanceFacts } => { const d = demo(); return copy({ marketing: d.marketing, finance: d.finance }); };
/** Lien santé en démo : à qui est cette empreinte de clé. */
export const demoHealthOwner = (hash: string): string | null => (hash ? [...demo().boxes].find(([, b]) => b.connections.some((c) => c.provider === "sante" && c.secret === hash))?.[0] ?? null : null);
export function demoHealthMark(owner: string, hash: string, error: string | null, got: string | null): void {
  const c = box(owner).connections.find((x) => x.provider === "sante" && x.secret === hash);
  if (!c) return;
  c.last_error = error; c.updated_at = new Date().toISOString();
  if (!error) { c.last_sync_at = c.updated_at; c.account = got; }
}

export class DemoCockpit implements CockpitStore {
  readonly demo = true;
  constructor(readonly viewer: string, private admins: () => Person[] = () => []) {}
  async owner() { return demo().links.find((l) => l.viewer === this.viewer && l.accepted)?.owner ?? this.viewer; }
  private async box() { return box(await this.owner()); }

  async settings(): Promise<CockpitSettings> { return copy((await this.box()).settings); }
  async saveTargets(patch: Partial<Record<MetricKey, number | null>>) {
    const { targets } = (await this.box()).settings;
    for (const [k, v] of Object.entries(patch) as [MetricKey, number | null][]) { if (v == null) delete targets[k]; else targets[k] = v; }
  }
  async savePrefs(patch: Partial<CockpitPrefs>) { const { settings } = await this.box(); settings.prefs = { ...settings.prefs, ...copy(patch) }; return copy(settings.prefs); }

  async personal({ since, today }: { since: string; today: string }): Promise<PersonalFacts> {
    const b = await this.box();
    return copy({
      measures: [...b.measures.values()].filter((m) => m.day >= since).sort((x, y) => x.day.localeCompare(y.day) || x.key.localeCompare(y.key) || x.account.localeCompare(y.account)),
      accounts: await this.accounts(), balances: [...b.balances.values()].sort((x, y) => x.day.localeCompare(y.day) || x.account_id.localeCompare(y.account_id)),
      read: [...b.reads.values()].filter((r) => r.day <= today).sort((x, y) => y.day.localeCompare(x.day))[0] ?? null,
      connections: b.connections.map((c): Connection => ({ provider: c.provider, account: c.account, expires_at: c.expires_at, last_sync_at: c.last_sync_at, last_error: c.last_error, created_at: c.created_at, updated_at: c.updated_at })),
    });
  }
  async accounts(): Promise<Account[]> { return copy((await this.box()).accounts).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id)); }
  async measureAccounts(key: MeasureKey) { return [...new Set([...(await this.box()).measures.values()].filter((m) => m.key === key).map((m) => m.account))]; }

  async putMeasures(input: readonly MeasureInput[]): Promise<Written> {
    const { measures } = await this.box(), rows = lastOfEach(input), kept: MeasureRef[] = [];
    if (rows.some((r) => !Object.hasOwn(MEASURES, r.key) || !Number.isFinite(r.value) || r.value < 0 || r.account.length > 80 || !isDay(r.day) || r.day < FIRST_DAY)) throw refused();
    for (const { key, account, day, value, source, max, fill } of rows) {
      const id = measureId({ key, account, day }), what = source === "toi" ? "remplacer" : autoWrite({ value, source, max, fill }, measures.get(id));
      if (what === "garder") kept.push({ key, account, day });
      else if (what !== "rien") measures.set(id, { key, account, day, value, source, updated_at: new Date().toISOString() });
    }
    return { saved: rows.length - kept.length, kept };
  }
  async removeMeasures(rows: readonly MeasureRef[]) { const { measures } = await this.box(); for (const r of rows) measures.delete(measureId(r)); }

  async saveAccount({ id, name, kind }: { id: string; name: string; kind: AccountKind }): Promise<Account> {
    const { accounts } = await this.box(), now = new Date().toISOString(), old = accounts.find((a) => a.id === id);
    if (!name.trim() || name.length > 80 || !Object.hasOwn(ACCOUNT_KINDS, kind)) throw refused();
    if (old) { Object.assign(old, { name, kind, updated_at: now }); return copy(old); }
    // Même identifiant chez un autre propriétaire : la base le refuse aussi (clé primaire).
    if ([...demo().boxes.values()].some((b) => b.accounts.some((a) => a.id === id))) throw new StoreError("duplicate key", "23505");
    const made: Account = { id, name, kind, position: Math.max(0, ...accounts.map((a) => a.position)) + 1, closed_on: null, created_at: now, updated_at: now };
    accounts.push(made);
    return copy(made);
  }
  async closeAccount(id: string, closedOn: string | null) {
    const a = (await this.box()).accounts.find((x) => x.id === id);
    if (!a) throw new StoreError("account_not_found");
    a.closed_on = closedOn; a.updated_at = new Date().toISOString();
  }
  async deleteAccount(id: string) {
    const b = await this.box(), i = b.accounts.findIndex((a) => a.id === id);
    if (i < 0) throw new StoreError("account_not_found");
    b.accounts.splice(i, 1);
    for (const [k, v] of b.balances) if (v.account_id === id) b.balances.delete(k);
  }
  async putBalances(rows: readonly Omit<Balance, "updated_at">[]) {
    const b = await this.box(), kept: string[] = [];
    if (rows.some((r) => !b.accounts.some((a) => a.id === r.account_id))) throw new StoreError("account_not_found");
    for (const r of rows) {
      if (r.source !== "toi" && b.balances.get(balanceId(r))?.source === "toi") { kept.push(r.account_id); continue; }
      b.balances.set(balanceId(r), { ...r, updated_at: new Date().toISOString() });
    }
    return { saved: rows.length - kept.length, kept };
  }

  async saveRead(read: Omit<DailyRead, "updated_at">) {
    const { reads } = await this.box();
    if (!read.body.trim() || read.body.length > 1200) throw refused();
    if (read.source !== "toi" && reads.get(read.day)?.source === "toi") return false;
    reads.set(read.day, { ...read, updated_at: new Date().toISOString() });
    return true;
  }
  async saveHealthKey(hash: string) {
    const b = await this.box();
    b.connections = [...b.connections.filter((c) => c.provider !== "sante"), { provider: "sante", secret: hash, account: null, expires_at: null, last_sync_at: null, last_error: null, created_at: new Date().toISOString() }];
  }
  async cutConnection(provider: Provider) { const b = await this.box(); b.connections = b.connections.filter((c) => c.provider !== provider); }

  async sharing(): Promise<CockpitSharing> {
    const { links } = demo(), all = this.admins(), person = (id: string): Person => all.find((p) => p.id === id) ?? { id, name: "Un autre compte", email: null }, from = links.find((l) => l.viewer === this.viewer), opened = links.filter((l) => l.owner === this.viewer);
    return {
      others: all.filter((p) => p.id !== this.viewer && !opened.some((l) => l.viewer === p.id)), opened: opened.map((l) => ({ ...person(l.viewer), accepted: l.accepted })), from: from ? { ...person(from.owner), accepted: from.accepted } : null,
    };
  }
  async openTo(profileId: string) {
    const { links } = demo(), old = links.find((l) => l.viewer === profileId);
    if (!this.admins().some((p) => p.id === profileId) || profileId === this.viewer) throw refuse("Ce compte ne peut pas voir ton cockpit : il faut un autre administrateur à accès complet.");
    if (old && old.owner !== this.viewer) throw refuse("Ce compte a déjà une autre invitation : il doit d'abord la couper.");
    if (!old) links.push({ viewer: profileId, owner: this.viewer, accepted: false });
  }
  async accept(ownerId: string) {
    const l = demo().links.find((x) => x.viewer === this.viewer && x.owner === ownerId);
    if (!l) throw refuse("Cette invitation n'est plus là. Recharge la page.");
    l.accepted = true;
    return l.owner;
  }
  async cut(profileId: string) {
    const d = demo(), before = d.links.length;
    d.links = d.links.filter((l) => !((l.viewer === profileId && l.owner === this.viewer) || (l.viewer === this.viewer && l.owner === profileId)));
    if (d.links.length === before) throw refuse("Ce lien n'existe plus. Recharge la page.");
  }
}
