/**
 * Branche la logique « un prospect closé devient un client » (studio-client.ts) sur le magasin de Studio.
 * Sans dépendance serveur : le même branchement sert à l'app, à l'API du cockpit et aux vérifications hors ligne (DemoStore).
 */
import type { DataStore } from "@/lib/data/store";
import type { Client } from "@/lib/data/types";
import type { StudioClient, StudioPort, StudioSnapshot, StudioStage } from "./studio-client";

const byPosition = async (store: DataStore): Promise<StudioStage[]> => [...await store.stages()].sort((a, b) => a.position - b.position).map((s) => ({ key: s.key, label: s.label }));
const viewOf = (c: Client, stage: string | null | undefined, stages: StudioStage[]): StudioClient => ({ id: c.id, name: c.name, slug: c.slug, status: c.status, email: c.contact_email, stage: stage ?? stages[0]?.key ?? null });

/** Les clients (archivés compris), leurs e-mails et les étapes du pipeline. */
export async function studioSnapshot(store: DataStore): Promise<StudioSnapshot> {
  const [clients, management, contactEmails, stages] = await Promise.all([store.clients({ includeArchived: true }), store.management(), store.contactEmails(), byPosition(store)]);
  const stageOf = new Map(management.map((m) => [m.client_id, m.stage]));
  return { clients: clients.map((c) => viewOf(c, stageOf.get(c.id), stages)), contactEmails, stages };
}
/** Un seul client, avec son étape actuelle (null : supprimé). Plus léger que la photo complète. */
export async function studioClientNow(store: DataStore, id: string): Promise<{ client: StudioClient | null; stages: StudioStage[] }> {
  const [client, management, stages] = await Promise.all([store.client(id), store.management(), byPosition(store)]);
  return { client: client ? viewOf(client, management.find((m) => m.client_id === id)?.stage, stages) : null, stages };
}

/** `open` : ouvre le magasin de Studio au premier besoin. S'il ne s'ouvre pas (clé absente, aucun administrateur), l'erreur est celle de l'essai, donc notée. */
export function studioPort(open: () => DataStore | Promise<DataStore>): StudioPort {
  let opened: Promise<DataStore> | null = null;
  const studio = () => (opened ??= (async () => open())());
  return {
    snapshot: async () => studioSnapshot(await studio()),
    // Segment « autre » : l'app ne sait pas encore ce que fait ce client, elle n'invente rien.
    createClient: async (c) => (await studio()).createClient({ name: c.name, slug: c.slug, contact_email: c.email ?? undefined, segment: "autre" }),
    async startAt(id, stage) {
      const store = await studio(), client = await store.client(id);
      if (!client) throw new Error("Ce client n'existe plus dans Studio.");
      if (client.status === "archived") await store.archiveClient(id, false);
      const current = (await store.management()).find((m) => m.client_id === id);
      if (current?.stage !== stage) await store.saveManagement(id, stage, current?.notes ?? "", current?.revision ?? 0);
      // Le statut du client suit l'étape, comme quand on déplace sa carte dans le pipeline de Studio.
      if (client.status !== "onboarding") await store.updateClient(id, { status: "onboarding" });
    },
    async addContact(id, p) { await (await studio()).upsertContact({ client_id: id, full_name: p.name, email: p.email, phone: p.phone, job_title: null, is_primary: true }); },
    async addTask(id, t) { const store = await studio(); await store.createTask({ title: t.title, client_id: id, labels: ["Onboarding"], due_date: t.due, assignee_id: store.session.user.id }); },
    async addBrief(id, b) { await (await studio()).createBrief({ client_id: id, month: b.month, kind: "video", title: b.title }); },
    async journal(id, text) { await (await studio()).logActivity({ kind: "client.stage", summary: text, client_id: id }); },
  };
}
