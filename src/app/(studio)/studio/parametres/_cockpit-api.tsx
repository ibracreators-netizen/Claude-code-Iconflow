"use client";
import * as React from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, Copy, Eye, EyeOff, KeySquare, Lock, Plug, RefreshCw, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useAction } from "@/lib/hooks/use-action";
import { issueCockpitTokenAction, revealCockpitTokenAction, setCockpitAccessAction } from "@/lib/actions/cockpit-api";
import type { CockpitCard } from "@/lib/api/auth-server";
import { fmt } from "@/lib/utils";

/** Origine du site (sans adresse publique configurée) ; vide pendant le rendu serveur, sans écart d'hydratation. */
const noop = () => () => {};
const useOrigin = () => React.useSyncExternalStore(noop, () => window.location.origin, () => "");
const FIELD = "flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2";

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

function CopyRow({ label, value, hint }: { label: string; value: string; hint: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <div className="space-y-1.5">
      <p className="text-[12.5px] font-medium text-fg-2">{label} <span className="font-normal text-muted">· {hint}</span></p>
      <div className="flex items-center gap-2">
        <div className={FIELD}>
          <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} className="min-w-0 flex-1 bg-transparent font-mono text-[12.5px] text-fg outline-none" />
        </div>
        <Button type="button" variant="secondary" size="sm" disabled={!value} aria-label={`Copier l'adresse ${label}`}
          onClick={async () => { if (await copyText(value)) { setCopied(true); setTimeout(() => setCopied(false), 1600); } }}>
          {copied ? <Check /> : <Copy />}<span className="hidden sm:inline">{copied ? "Copié" : "Copier"}</span>
        </Button>
      </div>
    </div>
  );
}

/**
 * Carte « Accès API · cockpit fondateur » (Studio › Paramètres), pour un administrateur à accès complet : les adresses de
 * l'API et de MCP, le jeton (créé, masqué, affiché ou copié à la demande, remplacé) et l'interrupteur d'accès.
 * Seul l'administrateur qui a créé le jeton peut l'afficher, le copier, ou rallumer un accès coupé ; les autres peuvent
 * seulement couper l'accès ou remplacer le jeton (qui passe alors à leur nom).
 */
export function CockpitApiCard({ card, appUrl, demo }: { card: CockpitCard; appUrl: string | null; demo: boolean }) {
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
    if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1600); toast.success("Jeton copié. Colle-le dans la configuration serveur de ton cockpit."); }
    else toast.error("Copie impossible : clique sur « Afficher », puis sélectionne le jeton.");
  };
  const issue = (first: boolean) => exec(() => issueCockpitTokenAction(), {
    success: first ? "Jeton créé. Copie-le dans ton cockpit." : "Nouveau jeton prêt : l'ancien ne marche plus.",
    onSuccess: (r) => { setToken(r.token); setShown(true); setConfirm(false); },
  });

  const mine = card.state === "ok" && card.mine;
  const status = card.state !== "ok" ? null : !card.enabled ? <Badge tone="neutral" dot>Accès coupé</Badge> : !card.ownerOk ? <Badge tone="warning" dot>À remplacer</Badge> : <Badge tone="success" dot>Actif</Badge>;
  const value = shown && token ? token : masked ?? "";

  return (
    <Card id="acces-api">
      <CardHeader
        title={<span className="flex items-center gap-2"><Plug className="size-4 text-accent-2" />Accès API · cockpit fondateur</span>}
        description="Relie ton cockpit à Studio : il lit tes données, les crée et les met à jour comme toi, par l'API ou par MCP."
        action={status ?? (demo ? <Badge tone="warning" dot>Mode démo</Badge> : null)}
      />
      <CardBody className="space-y-4 text-[13.5px] text-fg-2">
        <div className="grid gap-3">
          <CopyRow label="API" hint="REST, JSON" value={base ? `${base}/api/v1` : ""} />
          <CopyRow label="MCP" hint="pour un cockpit piloté par Claude" value={base ? `${base}/api/mcp` : ""} />
        </div>

        {card.state === "unavailable" ? (
          <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3" role="status"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" /><p className="min-w-0 break-words">{card.message}</p></div>
        ) : card.state === "none" ? (
          <div className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
            <p>Aucun jeton pour l&apos;instant. Crée-le, puis colle-le dans la configuration de ton cockpit.</p>
            <Button type="button" onClick={() => issue(true)} loading={pending} className="w-full sm:w-auto"><KeySquare />Créer le jeton</Button>
          </div>
        ) : (
          <div className="space-y-3 rounded-lg border border-border p-3">
            <div className="space-y-1.5">
              <p className="text-[12.5px] font-medium text-fg-2">Jeton <span className="font-normal text-muted">· en-tête Authorization: Bearer</span></p>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className={FIELD}>
                  <input readOnly value={value} onFocus={(e) => { if (shown) e.currentTarget.select(); }} aria-label="Jeton du cockpit"
                    className={`min-w-0 flex-1 bg-transparent font-mono text-[12.5px] outline-none ${card.enabled ? "text-fg" : "text-muted line-through"}`} />
                </div>
                {mine ? (
                  <div className="grid grid-cols-2 gap-2 sm:flex">
                    <Button type="button" variant="secondary" size="sm" onClick={() => { void reveal(); }} disabled={pending && !token}>{shown ? <><EyeOff />Masquer</> : <><Eye />Afficher</>}</Button>
                    <Button type="button" variant={copied ? "secondary" : "primary"} size="sm" onClick={() => { void copyToken(); }}>{copied ? <><Check />Copié</> : <><Copy />Copier</>}</Button>
                  </div>
                ) : null}
              </div>
              <p className="text-[12.5px] text-muted">{card.createdAt ? `Créé le ${fmt.date(card.createdAt, { day: "numeric", month: "long", year: "numeric" })}` : "Créé"}{card.createdBy ? ` par ${card.createdBy}` : ""}. Les actions faites avec ce jeton sont à son nom, marquées «&nbsp;via le cockpit (API)&nbsp;» dans le journal d&apos;activité et la chronologie des prospects.</p>
            </div>
            {!mine && card.ownerOk ? (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-surface-2 p-3" role="note"><Lock className="mt-0.5 size-4 shrink-0 text-muted" /><p>Jeton créé par {card.createdBy ?? "un autre administrateur"} : seul son créateur peut {card.enabled ? "l'afficher ou le copier" : "l'afficher, le copier ou rallumer l'accès"}. {card.enabled ? "Tu peux couper l'accès, ou remplacer le jeton" : "Tu peux remplacer le jeton"} : le nouveau sera à ton nom.</p></div>
            ) : null}
            {!card.ownerOk ? (
              <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3" role="status"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" /><p>Le compte qui a créé ce jeton n&apos;a plus l&apos;accès complet : le jeton ne marche plus. Remplace-le pour qu&apos;il passe à ton nom.</p></div>
            ) : null}
            <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex min-h-9 items-center justify-between gap-3 sm:justify-start">
                <span className="text-[13.5px] font-medium text-fg">Accès actif</span>
                <Switch checked={card.enabled} disabled={pending || (!mine && !card.enabled)} aria-label="Accès actif"
                  onCheckedChange={(on) => exec(() => setCockpitAccessAction(on), { success: on ? "Accès rallumé : le même jeton remarche." : "Accès coupé : aucune requête ne passe." })} />
              </label>
              <Button type="button" variant="secondary" size="sm" onClick={() => setConfirm(true)} className="w-full sm:w-auto"><RefreshCw />Remplacer le jeton</Button>
            </div>
          </div>
        )}

        <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" /><p>Ce jeton donne les mêmes droits que toi : garde-le côté serveur de ton cockpit, jamais dans une page web publique.</p></div>
        <p className="text-[12.5px] text-muted">
          Mode d&apos;emploi (ressources, exemples, erreurs, MCP)&nbsp;: <code className="font-mono text-[12px]">docs/API.md</code>. Aucune suppression ni aucun envoi au client ne passe par l&apos;API.
          {demo ? " En démo, les écritures vont dans la base de démonstration en mémoire." : ""}
        </p>
      </CardBody>

      <ConfirmDialog open={confirm} onOpenChange={setConfirm} loading={pending} confirmLabel="Remplacer le jeton"
        title="Remplacer le jeton ?" description={mine ? "L'ancien jeton cessera aussitôt de marcher : ton cockpit sera coupé jusqu'à ce que tu y colles le nouveau." : "L'ancien jeton cessera aussitôt de marcher : le cockpit qui l'utilise sera coupé. Le nouveau jeton sera à ton nom."}
        onConfirm={() => { void issue(false); }} />
    </Card>
  );
}
