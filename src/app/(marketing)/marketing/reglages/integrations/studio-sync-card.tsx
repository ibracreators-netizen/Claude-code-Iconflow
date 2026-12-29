"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { SwitchRow } from "@/components/settings/fields";
import { SETTINGS_BUTTON, SettingsCard, SettingsRow } from "@/components/settings/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useAction } from "@/lib/hooks/use-action";
import { catchUpClientAction, dismissMissingClientsAction, saveStudioSettingAction } from "@/lib/actions/marketing-studio";
import type { CatchUpItem } from "@/lib/marketing/studio-client";
import { cn } from "@/lib/utils";
import { BTN, BTN_GHOST, BTN_LIGHT, CHECKBOX, Pill, type Tone } from "../kit";

export type MissingClient = CatchUpItem & { when: string | null };
export interface StudioSyncInfo {
  /** Création automatique allumée. */
  create: boolean;
  /** Dernier essai vers Studio. */
  last: { when: string; ok: boolean; text: string; detail: string | null; name: string | null; href: string | null } | null;
  /** Ventes signées sans client dans Studio. */
  todo: MissingClient[];
  /** Studio n'a pas répondu. */
  error: string | null;
}
const plural = (n: number, one: string) => `${n} ${one}${n > 1 ? "s" : ""}`;

/** Administrateur : ce que Marketing envoie dans Studio, le dernier envoi, et les ventes signées qui n'ont pas encore leur client. */
export function StudioSyncCard({ info }: { info: StudioSyncInfo }) {
  const { exec, pending } = useAction();
  const [on, setOn] = React.useState(info.create);
  const [open, setOpen] = React.useState(false);
  const n = info.todo.length, last = info.last;
  const change = (v: boolean) => {
    setOn(v);
    void exec(() => saveStudioSettingAction(v), { success: v ? "Un prospect signé arrive maintenant tout seul dans Studio." : "Chaque client sera à valider sur la fiche du prospect." }).then((r) => { if (!r.ok) setOn(!v); });
  };
  return (
    <SettingsCard id="studio" title="IconFlow Studio" status={info.error ? <Pill tone="warn">Ne répond pas</Pill> : <Pill tone="success">Relié</Pill>}>
      <SwitchRow label="Créer le client à la signature" tip="Allumé : le client arrive dans Studio dès qu'un prospect est signé. Éteint : il attend ta validation sur la fiche du prospect." value={on} disabled={pending} onChange={change} />
      {last ? (
        <SettingsRow label="Dernier envoi">
          <span className={last.ok ? undefined : "text-warning"} title={[last.text, last.detail].filter(Boolean).join(" ")}>{last.name ? <>{last.href ? <Link href={last.href} className="font-medium text-accent-2 hover:underline">{last.name}</Link> : last.name} · </> : null}{last.when}{last.ok ? "" : " · échec"}</span>
        </SettingsRow>
      ) : null}
      {info.error ? null : <SettingsRow label="Ventes sans client">{n ? <><span className="tabular-nums">{n}</span><Button className={SETTINGS_BUTTON} onClick={() => setOpen(true)}>Créer les clients</Button></> : "Aucune"}</SettingsRow>}
      {open ? <CatchUpDialog todo={info.todo} onClose={() => setOpen(false)} /> : null}
    </SettingsCard>
  );
}

const ACTION: Record<CatchUpItem["action"], { label: string; tone: Tone }> = {
  creer: { label: "À créer", tone: "success" }, relier: { label: "À relier", tone: "success" },
  recreer: { label: "À recréer", tone: "warn" }, bloque: { label: "Bloqué", tone: "warn" },
};
const count = (list: MissingClient[], actions: Array<CatchUpItem["action"]>) => list.filter((x) => actions.includes(x.action)).length;

/**
 * La liste de ce qui va se passer, puis un clic pour confirmer. Les ventes venues de GoHighLevel et les clients supprimés
 * dans Studio ne sont pas cochés d'avance : c'est à l'administrateur de dire lesquels sont encore d'actualité.
 */
function CatchUpDialog({ todo, onClose }: { todo: MissingClient[]; onClose: () => void }) {
  const router = useRouter();
  const { exec, pending: ignoring } = useAction();
  // Figée à l'ouverture : la page se relit derrière, la liste montre le résultat ligne par ligne.
  const [rows] = React.useState(todo);
  const ready = rows.filter((r) => r.action !== "bloque");
  const [picked, setPicked] = React.useState(() => new Set(ready.filter((r) => !r.imported && r.action !== "recreer").map((r) => r.prospectId)));
  const [results, setResults] = React.useState<Record<string, { ok: boolean; text: string }>>({});
  const [step, setStep] = React.useState<{ at: number; of: number } | null>(null);
  const [asking, setAsking] = React.useState(false);
  const stop = React.useRef(false);
  const left = ready.filter((r) => !results[r.prospectId]?.ok), chosen = left.filter((r) => picked.has(r.prospectId));
  const all = left.length > 0 && chosen.length === left.length, running = !!step;
  const creating = count(chosen, ["creer", "recreer"]), linking = count(chosen, ["relier"]);
  const confirm = creating && linking ? `Créer ${creating} et relier ${linking}` : linking ? `Relier ${plural(linking, "client")}` : `Créer ${plural(creating, "client")}`;

  const start = async () => {
    stop.current = false;
    let done = 0;
    for (let i = 0; i < chosen.length && !stop.current; i++) {
      setStep({ at: i + 1, of: chosen.length });
      const row = chosen[i], last = i === chosen.length - 1;
      const res = await catchUpClientAction(row.prospectId, last).catch(() => ({ ok: false as const, error: "Pas de réponse du serveur." }));
      const r = res.ok ? res.data : { ok: false, text: res.error };
      if (r.ok) done++;
      setResults((m) => ({ ...m, [row.prospectId]: r }));
    }
    setStep(null); router.refresh();
    if (done === chosen.length) { toast.success(`${plural(done, "client")} dans Studio.`); onClose(); }
    else toast.warning(`${plural(done, "client")} dans Studio sur ${chosen.length}.`);
  };
  const ignore = () => exec(() => dismissMissingClientsAction(chosen.map((r) => r.prospectId)), {
    onSuccess: (n) => { const said = `${plural(n, "vente")} ${n > 1 ? "ignorées" : "ignorée"}`; if (n === chosen.length) toast.success(`${said}.`); else toast.warning(`${said} sur ${chosen.length}.`); onClose(); },
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !running && !ignoring) onClose(); }}>
      <DialogContent title="Créer les clients manquants" onPointerDownOutside={(e) => { if (running) e.preventDefault(); }}
        className="max-w-xl overflow-hidden max-lg:inset-x-0 max-lg:bottom-0 max-lg:left-0 max-lg:top-auto max-lg:w-full max-lg:max-w-none max-lg:translate-x-0 max-lg:translate-y-0 max-lg:rounded-b-none max-lg:rounded-t-2xl">
        {left.length > 1 ? (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-mk-line text-[14px] font-medium text-mk-text lg:min-h-10">
            <input type="checkbox" className={CHECKBOX} checked={all} disabled={running} onChange={() => setPicked(all ? new Set() : new Set(left.map((r) => r.prospectId)))} />Tout cocher
          </label>
        ) : null}
        <ul>
          {rows.map((r) => {
            const res = results[r.prospectId], blocked = r.action === "bloque";
            return (
              <li key={r.prospectId} className="border-b border-mk-line last:border-b-0">
                <div className="flex items-start gap-3 py-3">
                  <input type="checkbox" aria-label={r.name} className={cn(CHECKBOX, "mt-0.5", (blocked || res?.ok) && "invisible")} checked={picked.has(r.prospectId)} disabled={blocked || res?.ok || running}
                    onChange={() => setPicked((m) => { const n = new Set(m); if (n.has(r.prospectId)) n.delete(r.prospectId); else n.add(r.prospectId); return n; })} />
                  <div className="min-w-0 flex-1 text-[14px]">
                    <p className="break-words font-medium text-mk-strong">{r.name}{r.imported ? <Pill className="ml-2 align-middle" title="Vente venue de GoHighLevel">Importé</Pill> : null}</p>
                    <p className={cn("break-words", res && !res.ok ? "text-mk-warn" : "text-mk-text")}>{res?.text ?? `${r.text}${blocked ? "." : ""}`}</p>
                    {r.when ? <p className="text-[13px] text-mk-sub">Signé le {r.when}</p> : null}
                    {blocked || (res && !res.ok) ? <Link href={`/marketing/crm/${r.prospectId}`} className="inline-flex min-h-9 items-center text-[14px] font-medium text-accent-2 hover:underline lg:min-h-0">Régler sur la fiche</Link> : null}
                  </div>
                  {res ? <Pill tone={res.ok ? "success" : "warn"}>{res.ok ? "Fait" : "Pas fait"}</Pill> : <Pill tone={ACTION[r.action].tone}>{ACTION[r.action].label}</Pill>}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="sticky -bottom-6 -mx-6 -mb-6 flex flex-wrap items-center justify-end gap-2 border-t border-mk-line bg-surface px-6 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]" aria-live="polite">
          {asking ? (
            <>
              <p className="mr-auto min-w-0 text-[14px] text-mk-text">{chosen.length > 1 ? `Ces ${chosen.length} ventes ne créeront` : "Cette vente ne créera"} pas de client.</p>
              <Button variant="outline" className={BTN_LIGHT} disabled={ignoring} onClick={() => setAsking(false)}>Annuler</Button>
              <Button className={BTN} loading={ignoring} onClick={ignore}>Ignorer</Button>
            </>
          ) : running ? (
            <>
              <Button variant="outline" className={BTN_LIGHT} onClick={() => { stop.current = true; }}>Arrêter</Button>
              <Button className={BTN} loading disabled>{step.at} sur {step.of}</Button>
            </>
          ) : (
            <>
              {chosen.length ? <Button variant="ghost" className={cn(BTN_GHOST, "-ml-3 mr-auto")} onClick={() => setAsking(true)}>{chosen.length > 1 ? `Ignorer ces ${chosen.length} ventes` : "Ignorer cette vente"}</Button> : null}
              <Button className={BTN} disabled={!chosen.length} onClick={() => void start()}>{chosen.length ? confirm : "Rien de coché"}</Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
