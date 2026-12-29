"use client";
import * as React from "react";
import { linkError, type SavedLink } from "@/lib/finance/paylink";
import { safeHttpsUrl } from "@/lib/safe-url";
import { cn } from "@/lib/utils";
import { TextField } from "../../_components/fields";
import { euros } from "../../_lib/format";

/** Où le client paie : un lien de Marketing › Paiements, en un geste, ou un autre, collé. `due` : ce que la facture demande. */
export function PayLinkField({ value, onChange, links, due }: { value: string; onChange: (value: string) => void; links: readonly SavedLink[]; due: number | null }) {
  const [left, setLeft] = React.useState(false), url = safeHttpsUrl(value), chosen = links.find((l) => l.url === url) ?? null;
  const other = chosen && chosen.price !== null && due !== null && Math.abs(chosen.price - due) >= 0.005 ? chosen.price : null;
  return (
    <div>
      <div onBlur={() => setLeft(true)}><TextField label="Lien de paiement" type="url" inputMode="url" autoCapitalize="none" autoComplete="off" placeholder="https://whop.com/checkout/…" value={value} onChange={(v) => { onChange(v); setLeft(false); }} error={left ? linkError(value) : null} /></div>
      {links.length ? (
        <div role="group" aria-label="Tes liens de paiement" className="mt-2 flex flex-wrap gap-2">
          {links.map((l) => (
            <button key={l.url} type="button" aria-pressed={l === chosen} onClick={() => onChange(l === chosen ? "" : l.url)}
              className={cn("inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium transition lg:min-h-8 lg:text-[13px]", l === chosen ? "border-accent bg-accent-soft text-accent-2" : "border-mk-input bg-surface text-mk-text hover:border-accent hover:text-accent-2")}>
              <span className="truncate">{l.name}</span>{l.price !== null ? <span className="shrink-0 tabular-nums">· {euros(l.price)}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      {other !== null ? <p className="mt-2 text-[14px] text-mk-warn-strong">Ce lien encaisse {euros(other)}, la facture demande {euros(due)}.</p> : null}
    </div>
  );
}
