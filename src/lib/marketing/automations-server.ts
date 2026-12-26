import "server-only";
import type { Session } from "@/lib/data/store";
import type { Db } from "./db";
import { automationSettings, runTimedRules, sendsProspectEmails, type AutomationContext, type TimedSummary } from "./automations";
import { systemDb } from "./crm-server";
import { sendInternalAlert } from "./inbox";
import { propose, studioResult } from "./studio-client";
import { sendToStudio } from "./studio-client-server";
import { teamForSystem } from "./team-system";
import type { Member } from "./types";

export interface ContextOptions {
  /** Équipe déjà lue (noms du setter et du closer). */
  members?: Member[];
  /** Session à l'origine du geste : si c'est un administrateur, c'est lui qui agit dans Studio. */
  session?: Session;
  /** Heure limite (ms) pour créer des clients dans Studio : passé ce délai, le reste d'un lot attend dans « À rattraper ». */
  studioUntil?: number;
}
/** Contexte réel des automatisations : réglages, équipe, envoi d'email interne (simulé sans service d'envoi) et client dans Studio. */
export async function automationContext(db: Db, opts: ContextOptions = {}): Promise<AutomationContext> {
  const members = opts.members ?? await teamForSystem();
  return {
    settings: await automationSettings(db), members,
    effects: {
      now: () => new Date(),
      notifyMember: async (member, subject, lines) => (member.email ? sendInternalAlert([member.email], `Iconflow Marketing : ${subject}`, lines, { key: `auto:${member.id}:${subject}:${new Date().toISOString().slice(0, 13)}` }) : { status: "aucun_destinataire" }),
      studioClient: async (prospect, how) => (opts.studioUntil !== undefined && Date.now() > opts.studioUntil ? propose(db, prospect.id).then(() => studioResult("propose")) : sendToStudio(db, prospect, { by: "auto", resigned: how?.resigned, session: opts.session, members })),
    },
  };
}

/** Passage du planificateur : règles à délai (2 et 4). Dit aussi si la file d'emails doit avancer. */
export async function runAutomationsTick(): Promise<{ ran: boolean; summary: TimedSummary; outbox: boolean }> {
  const db = systemDb(), none = { ran: false, summary: { no_booking: 0, no_result: 0 }, outbox: false };
  if (!db) return none;
  const ctx = await automationContext(db);
  return { ran: true, summary: await runTimedRules(db, ctx), outbox: sendsProspectEmails(ctx.settings) };
}
