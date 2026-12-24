import { ArrowUpRight } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import type { MarketingOrigin } from "@/lib/marketing/studio-client-server";
import { fmt } from "@/lib/utils";

const LINK = "inline-flex min-h-10 items-center gap-1 text-[13px] font-medium text-accent-2 hover:underline";

/** « Vient de Marketing » : les ventes signées qui ont amené ce client. Un client créé à la main n'a pas cette carte. */
export function MarketingOriginCard({ deals, finance }: { deals: MarketingOrigin[]; finance: boolean }) {
  if (!deals.length) return null;
  return (
    <Card>
      <CardHeader title="Vient de Marketing" />
      <CardBody className="divide-y divide-border">
        {deals.map((d, i) => (
          <div key={i} className="py-4 first:pt-0 last:pb-0">
            {deals.length > 1 ? <p className="mb-3 truncate text-[13.5px] font-medium">{d.name}</p> : null}
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-[13.5px]">
              <dt className="text-muted">Signé le</dt><dd className="text-right">{d.signedAt ? fmt.dateLong(d.signedAt) : d.signed ? "—" : "Pas encore signé"}</dd>
              <dt className="text-muted">Closer</dt><dd className="truncate text-right">{d.closer ?? "—"}</dd>
              <dt className="text-muted">Setter</dt><dd className="truncate text-right">{d.setter ?? "—"}</dd>
              {d.showAmount ? <><dt className="text-muted">Montant signé HT</dt><dd className="text-right tabular font-medium">{d.amount == null ? "—" : d.amount % 1 ? fmt.eurCents(d.amount) : fmt.eur(d.amount)}</dd></> : null}
            </dl>
            {/* Marketing et Finance sont d'autres applications : un vrai chargement de page, et seulement pour un compte qui y a accès. */}
            {d.href || (finance && d.saleId) ? (
              <div className="mt-1 flex flex-wrap gap-x-5">
                {d.href ? <a href={d.href} className={LINK}>Ouvrir le prospect<ArrowUpRight className="size-3.5" /></a> : null}
                {finance && d.saleId ? <a href={`/finance/ventes/${d.saleId}`} className={LINK}>Voir la vente dans Finance<ArrowUpRight className="size-3.5" /></a> : null}
              </div>
            ) : null}
          </div>
        ))}
      </CardBody>
    </Card>
  );
}
