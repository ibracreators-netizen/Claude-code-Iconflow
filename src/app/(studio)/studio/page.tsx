import Link from "next/link";
import { ArrowRight, Building2, CalendarDays, Clapperboard, FileText, Receipt, Target, TrendingUp, Wallet, CheckSquare, LayoutGrid } from "lucide-react";
import { requireAgency } from "@/lib/auth/session";
import { allowedModules, hasFullAccess, type ModuleKey } from "@/lib/permissions";
import { studioNav } from "@/components/layout/nav";
import { RefusedBanner } from "./refused-banner";
import { fmt } from "@/lib/utils";
import { emptyLedger, invoiceLedger } from "@/lib/data/invoices";
import { EVENT_KIND, computeKpis, stageLabel } from "@/lib/data/types";
import { collected, outstanding } from "@/lib/finance/calc";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, Stat, Td, Th, Tr } from "@/components/ui/misc";
import { StatusBadge } from "@/components/shared/status-badge";
import { Timeline } from "@/components/shared/timeline";
import { ClientChip } from "@/components/shared/client-chip";
import { DashboardChart } from "./dashboard-chart";
import { MetaConnectionsCard } from "./_components/meta-connections";
import { MetaFlash } from "./_components/meta-flash";
import { isMetaConfigured } from "@/lib/integrations/meta";
import { daysAgoIso, greeting, last30, last30Days, nextAction, toTreat, upcomingWindow, weeklySeries } from "./_lib/insights";
import { SectionTabs } from "@/components/layout/section-tabs";

export const metadata = { title: "Tableau de bord" };

const COLS: Record<number, string> = { 1: "xl:grid-cols-1", 2: "xl:grid-cols-2", 3: "xl:grid-cols-3", 4: "xl:grid-cols-4" };

export default async function StudioHome({ searchParams }: { searchParams: Promise<{ refuse?: string; meta?: string; comptes?: string; client?: string }> }) {
  const { refuse, meta, comptes, client: metaClient } = await searchParams;
  const store = await requireAgency("dashboard");
  const me = store.session.profile;
  const allowed = allowedModules(me);
  const can = (m: ModuleKey) => allowed.includes(m);
  // Les connexions Meta (jetons en base) ne sont lues que par un administrateur à accès complet.
  const admin = hasFullAccess(me);
  // Un membre ne voit sur son tableau de bord que les modules qu'il a : rien n'est chargé pour les autres.
  const only = <T,>(ok: boolean, load: () => Promise<T[]>) => (ok ? load() : Promise.resolve([] as T[]));
  const [clients, briefs, livrables, tasks, ledger, metrics, management, activity, events, stages, integrations] = await Promise.all([
    store.clients(), only(can("briefs"), () => store.briefs()), only(can("livrables"), () => store.livrables()), only(can("taches"), () => store.tasks()),
    can("factures") ? invoiceLedger(store) : emptyLedger(), only(can("performance"), () => store.metrics({ from: daysAgoIso(90) })),
    only(can("clients") || can("pipeline"), () => store.management()), store.activity({ limit: 8 }), only(can("planning"), () => store.events(upcomingWindow())),
    only(can("clients"), () => store.stages()), only(admin, () => store.integrations()),
  ]);
  const active = clients.filter((c) => c.status === "active" || c.status === "onboarding");
  const kpi = last30(metrics);
  const budget = active.reduce((a, c) => a + c.monthly_budget, 0);
  const todo = toTreat(briefs, livrables, tasks, ledger);
  const clientNames = Object.fromEntries(clients.map((c) => [c.id, c.name]));
  const firstName = (me.display_name ?? "").split(" ")[0] || "Ibra";
  const greet = greeting();

  const treatItems = [
    { module: "briefs" as const, icon: FileText, label: "Scripts à contrôler", count: todo.briefs.length, href: "/studio/briefs?status=attente_ibra", tone: "warning" as const },
    { module: "livrables" as const, icon: Clapperboard, label: "Livrables à contrôler", count: todo.livrables.length, href: "/studio/livrables", tone: "warning" as const },
    { module: "taches" as const, icon: CheckSquare, label: "Tâches en retard", count: todo.tasks.length, href: "/studio/taches", tone: "danger" as const },
    { module: "factures" as const, icon: Receipt, label: "Factures en retard", count: todo.invoices.length, href: "/studio/factures?status=en_retard", tone: "danger" as const },
  ].filter((t) => can(t.module));
  const todoCount = treatItems.reduce((a, t) => a + t.count, 0);

  const stats = [
    { key: "clients", show: true, node: <Stat label="Clients actifs" value={active.length} icon={Building2} hint={`${clients.filter((c) => c.status === "onboarding").length} en onboarding`} /> },
    { key: "ca", show: can("factures"), node: <Stat label="Encaissé HT · 30 j" value={fmt.eur(collected(ledger, last30Days(ledger.today)).ht)} icon={Wallet} hint={`${fmt.eur(outstanding(ledger).due)} TTC à encaisser`} info="Paiements reçus ces 30 derniers jours, hors taxes. Une facture marquée payée à la main compte à sa date de paiement." /> },
    { key: "budget", show: true, node: <Stat label="Budget ads géré / mois" value={fmt.eur(budget)} icon={Target} hint={can("performance") ? `Spend 30 j : ${fmt.eur(kpi.spend)}` : `${active.length} compte${active.length > 1 ? "s" : ""} actif${active.length > 1 ? "s" : ""}`} /> },
    { key: "roas", show: can("performance"), node: <Stat label="ROAS global · 30 j" value={kpi.roas ? `${kpi.roas.toFixed(2).replace(".", ",")}x` : "—"} icon={TrendingUp} tone="accent" hint={`CPA ${kpi.cpa ? fmt.eurCents(kpi.cpa) : "—"} · Hook rate ${fmt.pct(kpi.hook_rate)}`} /> },
  ].filter((s) => s.show);
  const quickLinks = studioNav.flatMap((g) => g.items).filter((i) => i.module && i.module !== "dashboard" && i.module !== "parametres" && can(i.module as ModuleKey));
  const showQuickAccess = !hasFullAccess(me) && !can("performance") && !can("clients");

  return (
    <>
      <PageHeader eyebrow="Espace agence" title={`${greet}, ${firstName}.`} description={todoCount ? `${todoCount} élément${todoCount > 1 ? "s" : ""} attendent ton intervention. Le reste tourne.` : "Rien n'attend ton intervention. Tout est sous contrôle."}
        actions={can("inbox") ? <Link href="/studio/inbox" className="inline-flex h-9 items-center gap-2 rounded-md bg-surface-2 px-3.5 text-sm font-medium hairline transition hover:bg-surface-3">Voir la file <ArrowRight className="size-4" /></Link> : undefined} />
      <SectionTabs section="accueil" current="/studio" />
      {refuse ? <RefusedBanner module={refuse} /> : null}
      {admin ? <MetaFlash meta={meta} comptes={comptes} clientName={metaClient ? clientNames[metaClient] ?? null : null} /> : null}

      <div className={`grid gap-4 sm:grid-cols-2 ${COLS[stats.length] ?? "xl:grid-cols-4"}`}>{stats.map((s) => <div key={s.key} className="contents">{s.node}</div>)}</div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {can("performance") ? (
            <Card>
              <CardHeader title="Spend vs revenu attribué" description="12 dernières semaines, tous clients" />
              <CardBody><DashboardChart data={weeklySeries(metrics)} /></CardBody>
            </Card>
          ) : null}

          {can("clients") ? (
            <Card>
              <CardHeader title="Santé des clients" description="Étape, santé et prochaine action" action={<Link href="/studio/clients" className="text-[13px] font-medium text-accent-2 hover:underline">Tous les clients</Link>} />
              <div className="overflow-x-auto">
                <table className="w-full text-[13.5px]">
                  <thead><tr><Th>Client</Th><Th>Étape</Th><Th>Santé</Th><Th className="text-right">Budget</Th>{can("performance") ? <Th className="text-right">ROAS 30 j</Th> : null}<Th>Prochaine action</Th></tr></thead>
                  <tbody>
                    {active.map((c) => {
                      const k = computeKpis(metrics.filter((m) => m.client_id === c.id && m.period_start >= daysAgoIso(35)));
                      const stage = management.find((m) => m.client_id === c.id)?.stage ?? stages[0]?.key ?? "onboarding";
                      const stageMeta = stages.find((s) => s.key === stage);
                      const na = nextAction(c, briefs, livrables, tasks);
                      return (
                        <Tr key={c.id}>
                          <Td><ClientChip name={c.name} logo={c.logo_url} href={`/studio/clients/${c.id}`} size={24} /></Td>
                          <Td><StatusBadge kind="stage" value={stage} label={stageLabel(stages, stage)} tone={stageMeta?.color} /></Td>
                          <Td><StatusBadge kind="health" value={c.health} /></Td>
                          <Td className="text-right tabular">{fmt.eur(c.monthly_budget)}</Td>
                          {can("performance") ? <Td className="text-right tabular">{k.roas ? `${k.roas.toFixed(2).replace(".", ",")}x` : <span className="text-muted-2">—</span>}</Td> : null}
                          <Td><Link href={na.href} className="inline-flex items-center gap-1 text-fg-2 transition hover:text-fg">{na.label}<ArrowRight className="size-3.5 opacity-60" /></Link></Td>
                        </Tr>
                      );
                    })}
                    {!active.length ? <tr><td colSpan={6}><EmptyState compact title="Aucun client actif" description="Crée ton premier client pour démarrer." /></td></tr> : null}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {admin ? <MetaConnectionsCard configured={isMetaConfigured()} clients={clients.filter((c) => c.status !== "archived").map((c) => ({ id: c.id, name: c.name, logo_url: c.logo_url }))} integrations={integrations} /> : null}

          {showQuickAccess ? (
            <Card>
              <CardHeader title="Tes espaces" description="Les pages auxquelles ton compte a accès." />
              <CardBody className="grid gap-2 sm:grid-cols-2">
                {quickLinks.map((i) => (
                  <Link key={i.href} href={i.href} className="group flex items-center gap-3 rounded-lg px-3 py-2.5 transition hover:bg-surface-2 hairline">
                    <span className="flex size-8 items-center justify-center rounded-md bg-surface-2 text-muted"><i.icon className="size-4" /></span>
                    <span className="flex-1 text-[13.5px] font-medium">{i.label}</span>
                    <ArrowRight className="size-4 text-muted-2 transition group-hover:translate-x-0.5 group-hover:text-fg" />
                  </Link>
                ))}
                {!quickLinks.length ? <EmptyState compact icon={LayoutGrid} title="Aucun module attribué" description="Demande à un administrateur de l'agence d'ouvrir des pages à ton compte." /> : null}
              </CardBody>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          {treatItems.length ? (
            <Card>
              <CardHeader title="À traiter" description={todoCount ? `${todoCount} éléments` : "File vide"} />
              <CardBody className="space-y-1.5">
                {treatItems.map((t) => (
                  <Link key={t.label} href={t.href} className="group flex items-center gap-3 rounded-lg px-2.5 py-2 transition hover:bg-surface-2">
                    <span className={`flex size-8 items-center justify-center rounded-md ${t.count ? (t.tone === "danger" ? "bg-danger/12 text-danger" : "bg-warning/12 text-warning") : "bg-surface-2 text-muted"}`}><t.icon className="size-4" /></span>
                    <span className="flex-1 text-[13.5px]">{t.label}</span>
                    <Badge tone={t.count ? t.tone : "neutral"}>{t.count}</Badge>
                  </Link>
                ))}
              </CardBody>
            </Card>
          ) : null}

          {can("planning") ? (
            <Card>
              <CardHeader title="7 prochains jours" action={<Link href="/studio/planning" className="text-[13px] font-medium text-accent-2 hover:underline">Planning</Link>} />
              <CardBody className="space-y-2">
                {events.length ? events.slice(0, 6).map((e) => (
                  <div key={e.id} className="flex items-start gap-3 rounded-lg px-2 py-1.5">
                    <span className="mt-0.5 flex size-8 shrink-0 flex-col items-center justify-center rounded-md bg-surface-2 text-[10px] font-semibold uppercase leading-none text-muted hairline"><span className="text-[13px] text-fg tabular">{new Date(e.starts_at).getDate()}</span>{fmt.date(e.starts_at, { month: "short" })}</span>
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px]">{e.title}</p>
                      <p className="text-[11.5px] text-muted">{EVENT_KIND[e.kind]} · {fmt.date(e.starts_at, { hour: "2-digit", minute: "2-digit" })}{e.client_id && clientNames[e.client_id] ? ` · ${clientNames[e.client_id]}` : ""}</p>
                    </div>
                  </div>
                )) : <EmptyState compact icon={CalendarDays} title="Semaine calme" description="Aucun événement planifié." />}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Activité récente" />
            <CardBody><Timeline items={activity} clientNames={clientNames} compact /></CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
