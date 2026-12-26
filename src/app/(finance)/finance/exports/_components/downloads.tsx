"use client";
import * as React from "react";
import { Download, FileArchive, FileSpreadsheet, Loader2, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { plainClick } from "../../_components/use-url";

export interface DownloadItem { key: string; label: string; hint: string; zip: boolean; /** Raison pour laquelle il n'y a rien à télécharger. */ off?: string }
const LOST = "Pas de réponse du serveur : vérifie ta connexion, puis réessaie.";
const nameOf = (r: Response): string => /filename\*=UTF-8''([^;]+)/i.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? /filename="?([^";]+)/i.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "export.csv";

/**
 * Les fichiers de la période. Chaque ligne est un vrai lien ; d'un simple clic, on demande d'abord au serveur, pour qu'un refus
 * s'affiche ici, en clair, au lieu d'arriver sous la forme d'un fichier d'erreur.
 */
export function Downloads({ items, period }: { items: readonly DownloadItem[]; period: string }) {
  const [busy, setBusy] = React.useState<string | null>(null), [error, setError] = React.useState<{ key: string; period: string; text: string } | null>(null);
  const get = async (item: DownloadItem, href: string) => {
    if (busy) return;
    setBusy(item.key); setError(null);
    const stop = new AbortController();
    try {
      const r = await fetch(href, { signal: stop.signal });
      if (!r.ok) throw new Error((r.headers.get("content-type") ?? "").startsWith("text/plain") ? await r.text() : LOST);
      if (r.redirected) { window.location.assign(r.url); return; } // session expirée : la page de connexion
      if (item.zip) { stop.abort(); window.location.assign(href); return; } // l'archive peut être lourde : le navigateur l'enregistre au fil de l'eau
      const url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
      a.href = url; a.download = decodeURIComponent(nameOf(r)); a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { setError({ key: item.key, period, text: e instanceof TypeError ? LOST : (e as Error).message || LOST }); }
    finally { setBusy(null); }
  };
  return (
    <ul className="divide-y divide-mk-line">
      {items.map((item) => {
        const href = `/finance/exports/${item.key}?periode=${period}`, Icon = item.zip ? FileArchive : FileSpreadsheet, failed = error?.key === item.key && error.period === period ? error.text : null;
        const body = (
          <>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-mk-chip text-mk-icon"><Icon className="size-5" strokeWidth={1.7} aria-hidden /></span>
            <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold leading-snug text-mk-strong lg:text-[14px]">{item.label}<span className="ml-2 text-[12px] font-medium text-mk-sub">{item.zip ? "ZIP" : "CSV"}</span></span><span className="mt-0.5 block text-[14px] leading-snug text-mk-sub lg:text-[13px]">{item.off ?? item.hint}</span></span>
          </>
        );
        return (
          <li key={item.key}>
            {item.off ? <div className="flex min-h-16 items-center gap-3 px-4 py-3 opacity-70 sm:px-5">{body}</div> : (
              <a href={href} aria-label={`Télécharger : ${item.label}`} aria-busy={busy === item.key} onClick={(e) => { if (plainClick(e)) { e.preventDefault(); void get(item, href); } }}
                className="flex min-h-16 items-center gap-3 px-4 py-3 transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:bg-surface-2 sm:px-5">
                {body}{busy === item.key ? <Loader2 className="size-5 shrink-0 animate-spin text-accent-2" aria-hidden /> : <Download className={cn("size-5 shrink-0 text-accent-2", busy && "opacity-40")} aria-hidden />}
              </a>
            )}
            {failed ? <p role="alert" className="flex items-start gap-2 px-4 pb-3 text-[14px] leading-relaxed text-mk-logout sm:px-5"><TriangleAlert className="mt-[3px] size-4 shrink-0" aria-hidden />{failed}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}
