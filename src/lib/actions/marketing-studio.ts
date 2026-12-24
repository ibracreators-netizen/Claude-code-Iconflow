"use server";
import { revalidatePath } from "next/cache";
import { run } from "@/lib/actions/result";
import { automationSettings } from "@/lib/marketing/automations";
import { crmAction, isAdmin, systemDb, type Crm } from "@/lib/marketing/crm-server";
import type { Db } from "@/lib/marketing/db";
import { isLinked, studioNotice, type StudioChoice, type StudioNotice } from "@/lib/marketing/studio-client";
import { dismissFromStudio, sendToStudio } from "@/lib/marketing/studio-client-server";
import type { Prospect } from "@/lib/marketing/types";
import type { ModuleKey } from "@/lib/permissions";

/*
 * Le client de Studio, décidé par l'administrateur : créer, relier ou écarter (fiche d'un prospect), rattraper les
 * ventes sans client et couper la création automatique (Réglages › Intégrations). Une signature, elle, passe par les
 * automatisations. Le droit est revérifié dans chaque action : elle peut être appelée sans passer par l'écran.
 */

/** `db` : la clé service (seule à écrire au journal des automatisations). Sans elle, l'administrateur garde ses propres droits. */
async function adminCrm(module: ModuleKey): Promise<{ crm: Crm; db: Db }> {
  const crm = await crmAction(module);
  if (!isAdmin(crm.session)) throw new Error("Créer un client dans Studio est réservé à l'administrateur.");
  return { crm, db: systemDb() ?? crm.db };
}
const refresh = (studio: boolean) => { revalidatePath("/marketing", "layout"); if (studio) revalidatePath("/studio", "layout"); };
/** Choix reçu du navigateur → choix sûr. */
const choiceOf = (v: StudioChoice | null | undefined): StudioChoice | null => (v?.kind === "relier" && typeof v.clientId === "string" ? { kind: "relier", clientId: v.clientId } : v?.kind === "autre" ? { kind: "autre" } : null);

async function send(crm: Crm, db: Db, prospectId: string, choice: StudioChoice | null): Promise<{ notice: StudioNotice; linked: boolean }> {
  const prospect = await db.get<Prospect>("marketing_prospects", String(prospectId));
  if (!prospect) throw new Error("Prospect introuvable.");
  const res = await sendToStudio(db, prospect, { by: "admin", choice, session: crm.session });
  return { notice: studioNotice(res, false)!, linked: isLinked(res) };
}

/** Crée le client de ce prospect dans Studio, ou le relie à celui que l'administrateur a choisi. */
export async function sendToStudioAction(prospectId: string, choice: StudioChoice | null = null) {
  return run(async () => {
    const { crm, db } = await adminCrm("marketing_prospects"), { notice, linked } = await send(crm, db, prospectId, choiceOf(choice));
    refresh(linked); return notice;
  });
}
/** « Ignorer » : cette vente n'a pas besoin de client dans Studio. L'administrateur peut toujours le créer plus tard. */
export async function dismissStudioClientAction(prospectId: string) {
  return run(async () => {
    const { crm, db } = await adminCrm("marketing_prospects");
    if (!(await db.get<Prospect>("marketing_prospects", String(prospectId)))) throw new Error("Prospect introuvable.");
    await dismissFromStudio(crm, db, String(prospectId));
    refresh(false);
  });
}

/**
 * Rattrapage : une vente par appel, pour montrer l'avancement et ne jamais dépasser le délai de l'hébergeur.
 * `last` : les écrans ne sont relus qu'à la fin.
 */
export async function catchUpClientAction(prospectId: string, last: boolean) {
  return run(async () => {
    const { crm, db } = await adminCrm("marketing_reglages");
    try { return (await send(crm, db, prospectId, null)).notice; } finally { if (last) refresh(true); }
  });
}
/**
 * « Ignorer » plusieurs ventes à la fois (d'anciennes ventes importées, par exemple). Rien n'est touché dans Studio.
 * Une vente reliée ou écartée entre-temps est laissée telle quelle. Rend le nombre de ventes écartées.
 */
export async function dismissMissingClientsAction(prospectIds: string[]) {
  return run(async () => {
    const { crm, db } = await adminCrm("marketing_reglages");
    const ids = [...new Set((Array.isArray(prospectIds) ? prospectIds : []).map(String))].slice(0, 500);
    let done = 0;
    for (let i = 0; i < ids.length; i += 20) {
      const known = await db.list<Pick<Prospect, "id">>("marketing_prospects", { where: [["in", "id", ids.slice(i, i + 20)]], columns: "id" });
      done += (await Promise.allSettled(known.map((p) => dismissFromStudio(crm, db, p.id)))).filter((r) => r.status === "fulfilled").length;
    }
    refresh(false);
    if (ids.length && !done) throw new Error("Rien n'a pu être ignoré. Recharge la page.");
    return done;
  });
}
/** Création automatique allumée ou coupée. Coupée : chaque signature reste une proposition à valider sur la fiche du prospect. */
export async function saveStudioSettingAction(create: boolean) {
  return run(async () => {
    const { crm } = await adminCrm("marketing_reglages");
    await crm.db.saveSetting("automations", { ...await automationSettings(crm.db), signed: { enabled: true, propose_client: true, create_client: create === true } });
    refresh(false); return { create: create === true };
  });
}
