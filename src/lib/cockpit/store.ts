import type { Account, AccountKind, Balance, CockpitPrefs, CockpitSettings, Connection, DailyRead, Measure, MeasureKey, MetricKey, PersonalFacts, Provider } from "./types";

/** Une valeur à garder. `max` : le total du jour ne fait que monter (pas, activité) : un envoi partiel ne fait pas redescendre ce qui est noté. `fill` : ne sert qu'à remplir un vide. */
export interface MeasureInput { key: MeasureKey; account: string; day: string; value: number; source: Measure["source"]; max?: boolean; fill?: boolean }
export interface MeasureRef { key: MeasureKey; account: string; day: string }
/** `kept` : les lignes que la source automatique n'a pas pu remplacer, parce qu'une valeur saisie par toi y est déjà. */
export interface Written { saved: number; kept: MeasureRef[] }

export interface Person { id: string; name: string; email: string | null }
/** Ouvrir son cockpit à son second compte (cockpit_viewers), dans les deux sens. */
export interface CockpitSharing {
  /** Les autres administrateurs à accès complet, à qui l'ouvrir (sans moi, sans ceux déjà choisis). */
  others: Person[];
  /** À qui je l'ai ouvert. */
  opened: (Person & { accepted: boolean })[];
  /** Un compte m'ouvre le sien : `accepted` dit si je le regarde déjà. Refuser ou quitter : cutCockpitLink. */
  from: (Person & { accepted: boolean }) | null;
}

/**
 * Magasin du Cockpit : ce qui n'existe nulle part ailleurs (santé, argent personnel, Instagram, réglages). Deux
 * réalisations : SupabaseCockpit (0031) et DemoCockpit (mémoire).
 *
 * Règles communes, à tenir dans les deux :
 *  - tout est lu et écrit pour UN propriétaire, `owner()`. SupabaseCockpit sert aussi avec la clé service (API par jeton, lien
 *    santé), qui passe outre les règles de la base : chaque requête porte donc elle-même ce propriétaire ;
 *  - une valeur saisie par toi (« toi ») n'est jamais remplacée par une source automatique ;
 *  - une lecture impossible lève une erreur : jamais une liste vide qui ferait croire à zéro.
 */
export interface CockpitStore {
  /** Le compte connecté (ou celui du jeton). */
  readonly viewer: string;
  readonly demo: boolean;
  owner(): Promise<string>;

  settings(): Promise<CockpitSettings>;
  /** null efface un objectif ; ceux qui ne sont pas cités ne changent pas. */
  saveTargets(patch: Partial<Record<MetricKey, number | null>>): Promise<void>;
  savePrefs(patch: Partial<CockpitPrefs>): Promise<CockpitPrefs>;

  /** Toute la partie personnelle. `since` : premier jour des mesures à lire (les soldes sont lus en entier). */
  personal(opts: { since: string; today: string }): Promise<PersonalFacts>;
  accounts(): Promise<Account[]>;
  /** Noms des comptes Instagram ou publicitaires déjà vus pour cette mesure. */
  measureAccounts(key: MeasureKey): Promise<string[]>;

  putMeasures(rows: readonly MeasureInput[]): Promise<Written>;
  removeMeasures(rows: readonly MeasureRef[]): Promise<void>;

  /** Crée le compte, ou change son nom et son type. */
  saveAccount(input: { id: string; name: string; kind: AccountKind }): Promise<Account>;
  closeAccount(id: string, closedOn: string | null): Promise<void>;
  deleteAccount(id: string): Promise<void>;
  /** Rend les comptes dont le solde du jour, saisi par toi, n'a pas été remplacé. Un compte d'un autre propriétaire est refusé. */
  putBalances(rows: readonly Omit<Balance, "updated_at">[]): Promise<{ saved: number; kept: string[] }>;

  /** false : une lecture écrite par toi pour ce jour est déjà là, elle reste. */
  saveRead(read: Omit<DailyRead, "updated_at">): Promise<boolean>;

  /** Garde l'empreinte de la clé du lien santé (jamais la clé) ; l'ancienne cesse aussitôt de marcher. */
  saveHealthKey(hash: string): Promise<void>;
  cutConnection(provider: Provider): Promise<void>;

  sharing(): Promise<CockpitSharing>;
  openTo(profileId: string): Promise<void>;
  /** Accepte l'invitation de CE compte. Une autre arrivée entre-temps n'est pas acceptée à sa place. */
  accept(ownerId: string): Promise<string>;
  /** Coupe le lien entre les deux comptes, dans le sens où il existe. */
  cut(profileId: string): Promise<void>;
}

export type { Connection };
export const measureId = (m: MeasureRef): string => `${m.key}|${m.day}|${m.account}`;
/** Une ligne par mesure, jour et compte : la dernière citée gagne. */
export const lastOfEach = <T extends MeasureRef>(rows: readonly T[]): T[] => [...new Map(rows.map((r) => [measureId(r), r])).values()];

/** Ce qu'une source automatique doit faire d'une valeur, face à celle qui est déjà notée. */
export function autoWrite(next: Pick<MeasureInput, "value" | "source" | "max" | "fill">, now: Pick<Measure, "value" | "source"> | undefined): "ajouter" | "remplacer" | "rien" | "garder" {
  if (!now) return "ajouter";
  if (now.source === "toi") return "garder";
  if (next.fill) return "rien";
  if (now.source === next.source && (now.value === next.value || (next.max && now.value > next.value))) return "rien";
  return "remplacer";
}
