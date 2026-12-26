"use client";
import * as React from "react";
import { toast } from "sonner";
import { Check, Copy, Eye, EyeOff, RefreshCw } from "lucide-react";
import { SETTINGS_BUTTON, SETTINGS_FIELD, SettingsCard, SettingsRow } from "@/components/settings/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useAction } from "@/lib/hooks/use-action";
import { issueCockpitTokenAction, revealCockpitTokenAction, setCockpitAccessAction } from "@/lib/actions/cockpit-api";
import type { CockpitCard } from "@/lib/api/auth-server";
import { cn, fmt } from "@/lib/utils";

/** Origine du site (sans adresse publique configurée) ; vide pendant le rendu serveur, sans écart d'hydratation. */
const noop = () => () => {};
const useOrigin = () => React.useSyncExternalStore(noop, () => window.location.origin, () => "");
const VALUE = cn(SETTINGS_FIELD, "h-12 min-w-0 flex-1 bg-surface-2 font-mono !text-[13px] lg:h-10");

/** Copie dans le presse-papiers ; une valeur qui arrive plus tard (jeton demandé au serveur) passe par ClipboardItem (Safari). */
async function copyText(value: string | Promise<string>): Promise<boolean> {
  try {
    if (typeof value === "string") { await navigator.clipboard.writeText(value); return true; }
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": value.then((t) => new Blob([t], { type: "text/plain" })) })]);
      return true;
    }
    await navigator.clipboard.writeText(await value);
    return true;
  } catch { return false; }
}

function CopyRow({ label, tip, value }: { label: string; tip?: string; value: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <SettingsRow field label={label} tip={tip}>
      <div className="flex items-center gap-2">
        <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} className={VALUE} />
        <Button type="button" variant="outline" className={SETTINGS_BUTTON} disabled={!value} aria-label={`Copier l'adresse ${label}`} onClick={async () => { if (await copyText(value)) { setCopied(true); setTimeout(() => setCopied(false), 1600); } }}>{copied ? <Check /> : <Copy />}<span className="hidden sm:inline">{copied ? "Copié" : "Copier"}</span></Button>
      </div>
    </SettingsRow>
  );
}

/**
 * Accès API (Studio › Réglages), pour un administrateur à accès complet : les adresses de
 * l'API et de MCP, le jeton (créé, masqué, affiché ou copié à la demande, remplacé) et l'interrupteur d'accès.
 * Seul l'administrateur qui a créé le jeton peut l'afficher, le copier, ou rallumer un accès coupé ; les autres peuvent
 * seulement couper l'accès ou remplacer le jeton (qui passe alors à leur nom).
 */
export function CockpitApiCard({ card, appUrl }: { card: CockpitCard; appUrl: string | null }) {
  const { exec, pending } = useAction();
  const origin = useOrigin();
  const base = appUrl ?? origin;
  const [token, setToken] = React.useState<string | null>(null);
  const [shown, setShown] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  // Un autre jeton côté serveur (remplacé ailleurs) : on oublie celui affiché.
  const masked = card.state === "ok" ? card.masked : null;
  const [seen, setSeen] = React.useState(masked);
  if (seen !== masked) { setSeen(masked); if (token && masked && !token.endsWith(masked.slice(-4))) { setToken(null); setShown(false); } }

  const fetchToken = () => new Promise<string>((resolve, reject) => {
    void exec(() => revealCockpitTokenAction(), { refresh: false, onSuccess: (t) => { setToken(t); resolve(t); } }).then((r) => { if (!r.ok) reject(new Error(r.error)); });
  });
  const reveal = async () => { if (shown) { setShown(false); return; } if (!token) await fetchToken().catch(() => null); setShown(true); };
  const copyToken = async () => {
    const ok = await copyText(token ?? fetchToken());
    if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1600); toast.success("Jeton copié"); }
    else toast.error("Copie impossible : affiche le jeton, puis sélectionne-le.");
  };
  const issue = (first: boolean) => exec(() => issueCockpitTokenAction(), {
    success: first ? "Jeton créé" : "Nouveau jeton prêt : l'ancien ne marche plus.",
    onSuccess: (r) => { setToken(r.token); setShown(true); setConfirm(false); },
  });

  const mine = card.state === "ok" && card.mine;
  const status = card.state !== "ok" ? null : !card.enabled ? <Badge tone="neutral" dot>Accès coupé</Badge> : !card.ownerOk ? <Badge tone="warning" dot>À remplacer</Badge> : <Badge tone="success" dot>Actif</Badge>;
  const value = shown && token ? token : masked ?? "";

  return (
    <>
      <SettingsCard title="Jeton" status={status} action={card.state === "none" ? <Button type="button" className={SETTINGS_BUTTON} onClick={() => issue(true)} loading={pending}>Créer le jeton</Button> : undefined}>
        {card.state === "unavailable" ? <p role="status" className="px-4 py-4 text-[14px] text-warning sm:px-5">{card.message}</p> : null}
        {card.state === "ok" ? (
          <>
            <SettingsRow field label="Valeur" tip="Il donne les mêmes droits que toi : garde-le secret.">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input readOnly value={value} onFocus={(e) => { if (shown) e.currentTarget.select(); }} aria-label="Jeton" className={cn(VALUE, !card.enabled && "text-muted line-through")} />
                {mine ? (
                  <div className="grid grid-cols-2 gap-2 sm:flex">
                    <Button type="button" variant="outline" className={SETTINGS_BUTTON} onClick={() => { void reveal(); }} disabled={pending && !token}>{shown ? <><EyeOff />Masquer</> : <><Eye />Afficher</>}</Button>
                    <Button type="button" variant="outline" className={SETTINGS_BUTTON} onClick={() => { void copyToken(); }}>{copied ? <><Check />Copié</> : <><Copy />Copier</>}</Button>
                  </div>
                ) : null}
              </div>
            </SettingsRow>
            <SettingsRow label="Créé" tip={!card.ownerOk ? "Ce compte n'a plus l'accès complet : le jeton ne marche plus. Remplace-le." : !mine ? "Seul son créateur peut l'afficher, le copier ou rallumer l'accès. Tu peux couper l'accès, ou remplacer le jeton : le nouveau sera à ton nom." : undefined}>
              {[card.createdAt ? `le ${fmt.date(card.createdAt, { day: "numeric", month: "long", year: "numeric" })}` : null, card.createdBy ? `par ${card.createdBy}` : null].filter(Boolean).join(" ") || "—"}
            </SettingsRow>
            <SettingsRow label="Accès actif">
              <Switch checked={card.enabled} disabled={pending || (!mine && !card.enabled)} aria-label="Accès actif" onCheckedChange={(on) => exec(() => setCockpitAccessAction(on), { success: on ? "Accès rallumé" : "Accès coupé" })} />
            </SettingsRow>
            <SettingsRow label="Nouveau jeton"><Button type="button" variant="outline" className={SETTINGS_BUTTON} onClick={() => setConfirm(true)}><RefreshCw />Remplacer</Button></SettingsRow>
          </>
        ) : null}
      </SettingsCard>
      <SettingsCard title="Adresses">
        <CopyRow label="API" value={base ? `${base}/api/v1` : ""} />
        <CopyRow label="MCP" tip="Pour Claude." value={base ? `${base}/api/mcp` : ""} />
      </SettingsCard>

      <ConfirmDialog open={confirm} onOpenChange={setConfirm} loading={pending} confirmLabel="Remplacer le jeton"
        title="Remplacer le jeton ?" description={mine ? "L'ancien ne marchera plus aussitôt." : "L'ancien ne marchera plus aussitôt. Le nouveau sera à ton nom."}
        onConfirm={() => { void issue(false); }} />
    </>
  );
}
