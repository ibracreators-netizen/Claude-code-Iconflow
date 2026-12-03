import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SupabaseStore } from "@/lib/data/supabase-store";
import { StoreError, type Session } from "@/lib/data/store";
import { BRIEF_STATUS, LIVRABLE_STATUS, allowedLivrableTransition, briefTransition, type Brief, type BriefStatus, type ClientManagement, type Livrable, type LivrableStatus, type ManagementStage } from "@/lib/data/types";

/**
 * Magasin Studio de l'API du cockpit, en production : la clé service (hors RLS) au nom du compte administrateur du jeton,
 * comme le serveur MCP. Trois transitions de l'app passent par des fonctions de la base qui exigent une session
 * utilisateur (auth.uid()) : avec la clé service, elles refuseraient. Elles sont refaites ici à l'identique (mêmes
 * vérifications, mêmes écritures, même journal), avec une écriture conditionnelle sur l'état lu pour ne jamais écraser
 * un changement fait entre-temps dans l'app. Tout le reste est le SupabaseStore de l'app, inchangé.
 *
 * Reflète supabase/migrations/0005_access_rls.sql (agency_transition_brief, transition_livrable) et 0006_product.sql
 * (agency_save_client_management). L'administrateur du jeton a l'accès complet : les contrôles de modules sont donc acquis.
 */
type Row = Record<string, unknown>;
const err = (e: { message: string; code?: string } | null) => { if (e) throw new StoreError(e.message, e.code); };

export class CockpitStore extends SupabaseStore {
  constructor(sb: SupabaseClient, session: Session, via: string) { super(sb, session, { via }); }

  async transitionBrief(id: string, next: BriefStatus): Promise<Brief> {
    if (next === "archived") return super.transitionBrief(id, next);
    this.agencyOnly();
    const { data: b, error } = await this.t("briefs").select("*").eq("id", id).maybeSingle();
    err(error);
    if (!b) throw new StoreError("brief_not_found");
    const brief = b as Brief;
    const me = this.session.user.id, now = new Date().toISOString();
    let values: Row;
    if (next === "redaction" && (brief.status === "attente_ibra" || brief.status === "attente_client")) {
      values = { status: "redaction", validated_by: null, validated_at: null };
    } else {
      if (briefTransition("agency", brief) !== next) throw new StoreError(`wrong_state:${brief.status}`);
      values = { status: next, ...(next === "attente_client" || next === "valide" ? { validated_by: me, validated_at: now } : {}) };
    }
    const res = await this.t("briefs").update(values).eq("id", id).eq("status", brief.status).select("*").maybeSingle();
    err(res.error);
    if (!res.data) throw new StoreError(`wrong_state:${brief.status}`);
    if (values.status !== "redaction" && next !== "attente_ibra") {
      const v = await this.t("validations").insert({ client_id: brief.client_id, item_kind: "script", brief_id: brief.id, item_ref: `script-v${brief.script_version}`, decision: "valide", decided_by: me });
      err(v.error);
    }
    const row = res.data as Brief;
    await this.log("brief.status", `${row.title} → ${BRIEF_STATUS[row.status] ?? row.status}`, row.client_id, row.id);
    return row;
  }

  async transitionLivrable(id: string, next: LivrableStatus, comment: string | null = null): Promise<Livrable> {
    this.agencyOnly();
    const { data: l, error } = await this.t("livrables").select("*").eq("id", id).maybeSingle();
    err(error);
    if (!l) throw new StoreError("livrable_not_found");
    const current = l as Livrable;
    if (!allowedLivrableTransition("agency", current, next)) throw new StoreError(`wrong_state:${current.status}`);
    const res = await this.t("livrables").update({ status: next }).eq("id", id).eq("status", current.status).select("*").maybeSingle();
    err(res.error);
    if (!res.data) throw new StoreError(`wrong_state:${current.status}`);
    const row = { ...(res.data as Livrable), items: Array.isArray((res.data as Livrable).items) ? (res.data as Livrable).items : [] };
    await this.log("livrable.status", `${row.title} → ${LIVRABLE_STATUS[next]}`, row.client_id, row.id);
    if (comment) await this.addLivrableComment(id, comment);
    return row;
  }

  async saveManagement(clientId: string, stage: ManagementStage, notes: string, revision: number): Promise<ClientManagement> {
    this.agencyOnly();
    const st = await this.t("pipeline_stages").select("key,label").eq("key", stage).maybeSingle();
    err(st.error);
    if (!st.data) throw new StoreError("bad_stage");
    if (typeof notes !== "string" || notes.length > 20000) throw new StoreError("bad_notes");
    if (!Number.isInteger(revision) || revision < 0) throw new StoreError("stale_revision");
    const c = await this.t("clients").select("id,name,status").eq("id", clientId).maybeSingle();
    err(c.error);
    if (!c.data || c.data.status === "archived") throw new StoreError("client_not_available");
    const me = this.session.user.id;
    const ins = await this.t("agency_client_management").upsert({ client_id: clientId, updated_by: me }, { onConflict: "client_id", ignoreDuplicates: true });
    err(ins.error);
    const cur = await this.t("agency_client_management").select("*").eq("client_id", clientId).maybeSingle();
    err(cur.error);
    if (!cur.data || cur.data.revision !== revision) throw new StoreError("stale_revision");
    const previous = cur.data.stage as string;
    const res = await this.t("agency_client_management")
      .update({ stage, notes, revision: revision + 1, updated_at: new Date().toISOString(), updated_by: me })
      .eq("client_id", clientId).eq("revision", revision).select("*").maybeSingle();
    err(res.error);
    if (!res.data) throw new StoreError("stale_revision");
    if (previous !== stage) await this.log("client.stage", `${c.data.name} → ${st.data.label}`, clientId);
    return res.data as ClientManagement;
  }
}
