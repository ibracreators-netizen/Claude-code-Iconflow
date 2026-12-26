import Image from "next/image";
import { notFound } from "next/navigation";
import { shortLink } from "@/lib/finance/paylink";
import { printable } from "@/lib/finance/print-server";
import { cn } from "@/lib/utils";
import { pieceDocument, type DocLine, type DocRow } from "./document";
import { BackLink, PrintButton } from "./print-button";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ vue?: string }> };
/** Lue une seule fois par requête (titre et page). `?vue=client` : aperçu de l'espace client par l'agence. */
const load = async ({ params, searchParams }: Props) => { const piece = await printable((await params).id, (await searchParams).vue === "client"); return piece ? { piece, doc: pieceDocument(piece) } : null; };

/** Le titre est aussi le nom proposé pour le fichier PDF. */
export async function generateMetadata(props: Props) {
  const found = await load(props);
  return { title: { absolute: found ? `${found.doc.name} · ${found.doc.client.name}` : "Impression" } };
}

export default async function InvoicePrintPage(props: Props) {
  const found = await load(props);
  if (!found) notFound();
  const { doc, piece } = found, label = doc.name.replace(/[^\p{L}\p{N} -]/gu, ""), ht = doc.exempt ? "" : " HT";
  return (
    <main className="min-h-dvh bg-[#eceee9] pb-10 text-[13px] leading-normal text-[#111814] print:min-h-0 print:bg-white print:p-0 print:text-[9.5pt]">
      {/* Format et pied de page du papier : numéro de la pièce et numéro de page sur chaque feuille. */}
      <style>{`@page { size: A4; margin: 14mm 14mm 17mm; @bottom-left { content: "${label}"; font: 8pt Inter, Arial, sans-serif; color: #6b7280; } @bottom-right { content: "Page " counter(page) " / " counter(pages); font: 8pt Inter, Arial, sans-serif; color: #6b7280; } }`}</style>
      <div className="no-print mx-auto flex max-w-[210mm] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 sm:px-0">
        <BackLink href={piece.back} />
        <PrintButton />
        {doc.incomplete ? <p className="w-full pb-1 text-[13px] text-[#92400e]">En orange : à compléter dans Finance (Réglages et Clients). Ton client ne le voit pas, et ça ne s&apos;imprime pas.</p> : null}
      </div>
      <article className="relative mx-auto max-w-[210mm] overflow-hidden bg-white px-5 py-7 shadow-[0_1px_3px_rgb(0_0_0/0.08),0_12px_32px_-12px_rgb(0_0_0/0.18)] sm:min-h-[297mm] sm:rounded-lg sm:p-[15mm] print:m-0 print:min-h-0 print:max-w-none print:overflow-visible print:rounded-none print:p-0 print:shadow-none">
        {doc.watermark ? <p aria-hidden className="pointer-events-none absolute inset-x-0 top-[34%] select-none text-center text-[clamp(64px,17vw,140px)] font-semibold tracking-tight text-black/[0.07] [rotate:-28deg] print:fixed print:text-[140px]">{doc.watermark}</p> : null}

        <header className="flex items-start justify-between gap-6 border-b border-black/10 pb-5">
          <div className="flex items-center gap-3"><Image src="/brand/studio-icon-192.png" alt="" width={44} height={44} priority className="rounded-xl" /><p className="whitespace-nowrap text-lg font-semibold tracking-tight">icon-flow</p></div>
          <div className="text-right">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-black/55">{doc.kind}</p>
            <h1 className="text-[22px] font-semibold tracking-tight">{doc.number}</h1>
            <Lines lines={doc.subtitle} />
          </div>
        </header>

        <section className="mt-6 grid gap-6 sm:grid-cols-2 sm:gap-10 print:grid-cols-2 print:gap-10">
          <Party title="Émetteur" {...doc.issuer} />
          <Party title="Client" {...doc.client} />
        </section>

        <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-2 rounded-lg bg-black/[0.035] px-4 py-3 print:border print:border-black/10 print:bg-transparent">
          {doc.facts.map((f) => <div key={f.label}><dt className="text-[11px] text-black/55">{f.label}</dt><dd className="font-medium">{f.value}</dd></div>)}
        </dl>

        <table className="mt-7 w-full">
          <thead><tr className="border-b border-black/60 text-left text-[11px] font-semibold uppercase tracking-wider text-black/60"><th className="py-2 pr-4">Désignation</th><th className={cn(CELL, "py-2")}>Qté</th><th className={cn(CELL, "py-2")}>PU{ht}</th>{doc.exempt ? null : <th className={cn(CELL, "py-2")}>TVA</th>}<th className="whitespace-nowrap py-2 pl-3 text-right">Total{ht}</th></tr></thead>
          <tbody>
            {doc.rows.map((l) => (
              <tr key={l.id} className="break-inside-avoid border-b border-black/10 align-top">
                <td className="py-2.5 pr-4 print:py-1.5">{l.label}<span className="block text-[12px] text-black/55 sm:hidden print:hidden">{l.qty} × {l.unit}{doc.exempt ? null : ` · TVA ${l.vat}`}</span></td>
                <td className={CELL}>{l.qty}</td><td className={CELL}>{l.unit}</td>{doc.exempt ? null : <td className={CELL}>{l.vat}</td>}
                <td className="whitespace-nowrap py-2.5 pl-3 text-right font-medium tabular print:py-1.5">{l.ht}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totaux et coordonnées bancaires restent ensemble : ils passent à la page suivante d'un bloc. */}
        <div className="mt-6 grid break-inside-avoid gap-7 sm:grid-cols-[1fr_290px] print:grid-cols-[1fr_290px]">
          <div className="space-y-1.5 sm:order-2 print:order-2">
            {doc.totals.map((r) => <Row key={r.label} {...r} />)}
            <Row {...doc.total} strong />
            {doc.settled.map((r, n) => <Row key={n} {...r} />)}
            {doc.rest ? <Row {...doc.rest} strong /> : null}
          </div>
          <div className="sm:order-1 print:order-1">
            {doc.bank && (doc.bank.rows.length || doc.bank.todo.length) ? (
              <div className={doc.bank.rows.length ? undefined : "no-print"}>
                <Title>Règlement par virement</Title>
                <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">{doc.bank.rows.map((r) => <div key={r.label} className="contents"><dt className="text-black/55">{r.label}</dt><dd className="font-medium tabular">{r.value}</dd></div>)}</dl>
                <Lines lines={doc.bank.todo} />
              </div>
            ) : null}
            {doc.online ? (
              <div className={doc.online.url ? undefined : "no-print"}>
                <Title>Payer en ligne</Title>
                {doc.online.url ? <a href={doc.online.url} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block font-medium text-[#0a5c4a] underline underline-offset-4 [overflow-wrap:anywhere]">{shortLink(doc.online.url)}</a> : null}
                <Lines lines={doc.online.todo} />
              </div>
            ) : null}
          </div>
        </div>

        {doc.notes ? <p className="mt-7 break-inside-avoid whitespace-pre-line rounded-lg border border-black/10 px-4 py-3">{doc.notes}</p> : null}
        <footer className="mt-7 break-inside-avoid space-y-1 border-t border-black/10 pt-3 text-[11.5px] leading-relaxed text-black/65 print:text-[8.5pt]">
          <p>{doc.mentions.join(" · ")}</p>
          <Lines lines={doc.terms} />
        </footer>
      </article>
    </main>
  );
}

/** Colonnes de détail : sur téléphone elles passent sous la désignation ; sur le papier elles restent en colonnes. */
const CELL = "hidden whitespace-nowrap py-2.5 pl-3 text-right tabular sm:table-cell print:table-cell print:py-1.5";
const Title = ({ children }: { children: React.ReactNode }) => <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-black/55">{children}</p>;
const Lines = ({ lines }: { lines: DocLine[] }) => <>{lines.map((l, n) => <p key={n} className={l.todo ? "no-print text-[#b45309]" : undefined}>{l.text}{l.piece ? <> <span className="whitespace-nowrap">{l.piece}</span></> : null}</p>)}</>;
const Party = ({ title, name, lines }: { title: string; name: string; lines: DocLine[] }) => <div className="min-w-0 break-words text-black/75"><Title>{title}</Title><p className="mt-1.5 text-[14px] font-semibold text-black">{name}</p><Lines lines={lines} /></div>;
const Row = ({ label, value, strong }: DocRow & { strong?: boolean }) => <div className={cn("flex items-baseline justify-between gap-4", strong && "border-t border-black/60 pt-2 text-[15px] font-semibold")}><span className={strong ? undefined : "text-black/65"}>{label}</span><span className="whitespace-nowrap tabular">{value}</span></div>;
