import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { crmPage, isAdmin, members, stagesFor } from "@/lib/marketing/crm-server";
import { SettingsPage } from "@/components/settings/kit";
import { CONTACT_COLUMNS, OPPORTUNITY_COLUMNS } from "@/lib/marketing/ghl";
import { cn } from "@/lib/utils";
import { Panel, Pill, TABLE, TableScroll, TD, TH, THEAD, TR } from "../kit";
import { GhlImport } from "./import-client";

export const metadata: Metadata = { title: "Import GoHighLevel" };
interface ImportRow { id: string; kind: string; filename: string | null; total: number; created: number; merged: number; rejected: number; status: string; created_at: string }

export default async function ImportPage() {
  const crm = await crmPage("marketing_reglages");
  if (!isAdmin(crm.session)) redirect("/marketing/reglages");
  const [stages, team, settings, history] = await Promise.all([stagesFor(crm), members(), crm.store.settings(), crm.db.list<ImportRow>("marketing_imports", { order: ["created_at", "desc"], limit: 20 }).catch(() => [] as ImportRow[])]);
  const when = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: settings.timezone });
  const cols = (c: Record<string, readonly string[]>, keys: string[]) => `Colonnes reconnues : ${keys.map((k) => c[k][0]).join(", ")}.`;
  return (
    <SettingsPage wide title="Import GoHighLevel">
        <GhlImport stages={stages.map((s) => ({ key: s.key, name: s.name }))} members={team.map((m) => ({ id: m.id, name: m.name }))}
          contacts={cols(CONTACT_COLUMNS, ["external_id", "first_name", "last_name", "email", "phone", "company", "tags", "source", "created"])}
          deals={cols(OPPORTUNITY_COLUMNS, ["external_id", "title", "contact_external_id", "contact_name", "email", "phone", "pipeline", "stage", "status", "value", "source", "assigned", "created", "tags"])} />
        {history.length ? <Panel flush title="Imports passés">
            <TableScroll>
              <table className={cn(TABLE, "min-w-[680px]")}>
                <thead className={THEAD}><tr><th scope="col" className={TH}>Date</th><th scope="col" className={TH}>Fichier</th><th scope="col" className={cn(TH, "text-right")}>Lignes</th><th scope="col" className={cn(TH, "text-right")}>Créés</th><th scope="col" className={cn(TH, "text-right")}>Fusionnés</th><th scope="col" className={cn(TH, "text-right")}>Rejetés</th></tr></thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id} className={TR}>
                      <td className={cn(TD, "whitespace-nowrap text-[13px] text-mk-sub tabular-nums")}>{when.format(new Date(h.created_at))}{h.status !== "termine" ? <Pill tone="warn" className="ml-2">interrompu</Pill> : null}</td>
                      <td className={cn(TD, "max-w-[280px] truncate text-mk-strong")}>{h.kind === "ghl_contacts" ? "Contacts" : "Opportunités"} · {h.filename ?? "fichier"}</td>
                      <td className={cn(TD, "text-right tabular-nums")}>{h.total}</td>
                      <td className={cn(TD, "text-right tabular-nums")}>{h.created}</td>
                      <td className={cn(TD, "text-right tabular-nums")}>{h.merged}</td>
                      <td className={cn(TD, "text-right tabular-nums")}>{h.rejected}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
        </Panel> : null}
    </SettingsPage>
  );
}
