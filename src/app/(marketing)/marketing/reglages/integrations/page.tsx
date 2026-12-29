import type { Metadata } from "next";
import { crmPage, isAdmin, systemDb } from "@/lib/marketing/crm-server";
import { adAccountChoices, adsState } from "@/lib/marketing/ads";
import { bookingSource, sourceState } from "@/lib/marketing/sources/run";
import { googleEnv, googleReady, myGoogleAccount } from "@/lib/marketing/google/sync";
import { GOOGLE_CALLS_HELP, GOOGLE_CALLS_SETTING, GOOGLE_SOURCE, readGoogleCallsSetting } from "@/lib/marketing/google/calls-to-prospects";
import { googleRunSummary, type GoogleRunLike } from "@/lib/marketing/google/display";
import { studioSettings } from "@/lib/marketing/studio-client-server";
import { canAccess } from "@/lib/permissions";
import { SettingsPage } from "@/components/settings/kit";
import { AdsCard, type AdsInfo } from "../ads-card";
import { SourcesCard, type SourceInfo } from "../sources-card";
import { GoogleCard } from "./google-card";
import { StudioSyncCard, type StudioSyncInfo } from "./studio-sync-card";

export const metadata: Metadata = { title: "Connexions" };

type RunRow = { id: string; mode: string; ok: boolean; stats: (GoogleRunLike["stats"] & { leads?: number; tasks?: number }) | null; error: string | null; started_at: string };

/**
 * Intégrations : IconFlow Studio (administrateur), Google Agenda (chacun relie le sien dans Calendrier), Meta Ads
 * (administrateur) et, seulement s'il est configuré sur l'hébergeur, l'outil de réservation iClosed.
 */
export default async function IntegrationsPage() {
  const crm = await crmPage("marketing_reglages");
  const profile = crm.session.profile;
  const admin = isAdmin(crm.session);
  const adapter = bookingSource();
  const iclosed = adapter.configured();
  const sys = iclosed ? systemDb() : null;
  const [settings, studio, google, adsPair, src, runs, callsRaw, callsRun] = await Promise.all([
    crm.store.settings(),
    admin ? studioSettings(crm).catch(() => null) : Promise.resolve(null),
    myGoogleAccount(crm.session.user.id).catch(() => null),
    admin ? Promise.all([adsState(), adAccountChoices()]) : Promise.resolve(null),
    sys ? sourceState(sys, adapter).catch(() => null) : Promise.resolve(null),
    iclosed ? crm.db.list<RunRow>("marketing_source_runs", { where: [["eq", "source", adapter.source]], order: ["started_at", "desc"], limit: 8 }).catch(() => [] as RunRow[]) : Promise.resolve([] as RunRow[]),
    crm.db.setting(GOOGLE_CALLS_SETTING).catch(() => null),
    admin ? crm.db.list<RunRow>("marketing_source_runs", { where: [["eq", "source", GOOGLE_SOURCE]], order: ["started_at", "desc"], limit: 1 }).catch(() => [] as RunRow[]) : Promise.resolve([] as RunRow[]),
  ]);
  const when = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: settings.timezone }).format(new Date(iso)) : null);

  const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: settings.timezone }).format(new Date(iso)) : null);
  const sync: StudioSyncInfo | null = studio && {
    create: studio.create, error: studio.error, todo: studio.todo.map((t) => ({ ...t, when: day(t.signedAt) })),
    last: studio.last && { when: when(studio.last.created_at) ?? "", ok: studio.last.ok, text: studio.last.action, detail: studio.last.detail, name: studio.last.name, href: studio.last.name && studio.last.prospect_id ? `/marketing/crm/${studio.last.prospect_id}` : null },
  };

  const [ads, adChoices] = adsPair ?? [null, []];
  const adsInfo: AdsInfo | null = ads ? {
    demo: crm.demo, current: ads.integration_id, lastSync: when(ads.last_sync_at), lastError: ads.last_error,
    choices: adChoices.map((c) => ({ integration_id: c.integration_id, label: `${c.account_name ?? c.account_id}${c.client_name ? ` (fiche ${c.client_name})` : ""}` })),
  } : null;

  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/$/, "");
  const useful = runs[0], n = (k: number | undefined, one: string, many: string) => (k ? `${k} ${k > 1 ? many : one}` : null);
  const source: SourceInfo | null = iclosed ? {
    label: adapter.label, webhookUrl: (process.env.ICLOSED_WEBHOOK_SECRET ?? "").trim() && base ? `${base}/api/marketing/sources/webhook?cle=` : null,
    lastRun: when(src?.last_run_at), lastOk: src?.last_ok ?? null, lastError: src?.last_error ?? null, loading: !!src?.more,
    summary: useful?.ok ? [n(useful.stats?.created, "rendez-vous créé", "rendez-vous créés"), n(useful.stats?.updated, "mis à jour", "mis à jour"), n(useful.stats?.leads, "contact", "contacts"), when(useful.started_at)].filter(Boolean).join(" · ") : null,
  } : null;

  const account = google ?? { connected: false, email: null, status: null, calendars: [], lastSync: null, lastError: null };
  // Dernier import des appels Google qui a changé quelque chose (ou échoué), pour l'administrateur : toujours les
  // compteurs, puis le nombre d'erreurs (le texte brut reste dans le journal).
  const last = callsRun[0];
  return (
    <SettingsPage title="Connexions">
      {sync ? <StudioSyncCard key={`studio-${sync.create}`} info={sync} /> : null}
      <GoogleCard key={`google-${readGoogleCallsSetting(callsRaw)}`} info={{ ready: googleReady(), account, lastSync: when(account.lastSync), missing: admin && !crm.demo && !googleReady() ? googleEnv().filter((v) => !v.read).map((v) => v.name) : [], canOpen: canAccess(profile, "marketing_calendrier"),
        calls: { enabled: readGoogleCallsSetting(callsRaw), canEdit: admin, help: GOOGLE_CALLS_HELP, lastRun: last ? `${when(last.started_at)} · ${googleRunSummary(last)}` : null } }} />
      {adsInfo ? <AdsCard info={adsInfo} /> : null}
      {source ? <SourcesCard info={source} /> : null}
    </SettingsPage>
  );
}
