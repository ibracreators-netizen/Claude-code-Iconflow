"use client";
import * as React from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { DEFAULT_TERMS } from "@/app/(print)/print/factures/[id]/document";
import { BTN_LIGHT, Notice, Panel } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { saveIssuer, saveNumbering, savePrefs } from "@/lib/actions/finance";
import { checkBic, checkIban, checkSiret, checkVat, formatCompany, formatIban, frenchVat, type Check } from "@/lib/finance/identifiers";
import { isAbroad, issuerMissing, type FinancePrefs, type FinanceSettings, type Issuer } from "@/lib/finance/types";
import { rateText, readRate } from "../../_lib/amount";
import { plural } from "../../_lib/format";
import { ActionForm } from "../../_components/action-form";
import { NoteField, SegmentField, SwitchField, TextField, VatField } from "../../_components/fields";
import { FormSheet } from "../../_components/sheet";
import { useFinanceAction } from "../../_components/use-action";
import { InvoicePreview } from "./preview";

export interface Series { type: "facture" | "devis" | "avoir"; label: string; last: number; lastNumber: string | null; next: string; nextRank: number; chosen: boolean }
type PrefsText = { vat_basis: FinancePrefs["vat_basis"]; vat_exempt: boolean; pct: string; terms: string };
const shown = (i: Issuer): Issuer => ({ ...i, siret: formatCompany(i.siret), iban: formatIban(i.iban) });
const daysOf = (t: string): number | null => (/^\d{1,3}$/.test(t.trim()) && Number(t) <= 365 ? Number(t) : null);
const WHO = ["legal_name", "legal_form", "capital", "address", "postal_code", "city", "country", "siret", "rcs", "tax_id", "vat_number", "email", "phone"] as const, BANK = ["iban", "bic", "bank", "terms"] as const;

/** Les réglages, section par section ; chacune s'enregistre seule. L'aperçu suit la saisie. */
export function SettingsView({ settings, series, year, today, bank }: { settings: FinanceSettings; series: Series[] | null; year: string; today: string; /** La section Banque, pour un administrateur. */ bank?: React.ReactNode }) {
  const [issuer, setIssuer] = React.useState(() => shown(settings.issuer));
  const [prefs, setPrefs] = React.useState<PrefsText>(() => ({ vat_basis: settings.prefs.vat_basis, vat_exempt: settings.prefs.vat_exempt, pct: rateText(settings.prefs.default_vat_pct), terms: String(settings.prefs.payment_terms_days) }));
  const set = (k: keyof Issuer) => (value: string) => setIssuer((i) => ({ ...i, [k]: value }));
  const saved = settings.issuer, missing = [...issuerMissing(saved), ...(!settings.prefs.vat_exempt && !saved.vat_number.trim() ? ["N° de TVA"] : [])];
  const live: FinancePrefs = { vat_basis: prefs.vat_basis, vat_exempt: prefs.vat_exempt, default_vat_pct: readRate(prefs.pct) ?? settings.prefs.default_vat_pct, payment_terms_days: daysOf(prefs.terms) ?? settings.prefs.payment_terms_days };
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-6">
      <div className="min-w-0 space-y-4 lg:space-y-5">
        {missing.length ? <Notice tone="warn" icon={TriangleAlert} title="À compléter avant d'envoyer une facture" className="text-mk-warn-strong">{missing.join(", ")}.</Notice> : <Notice tone="success" icon={CircleCheck} className="text-accent-2">Rien ne manque dans ces réglages.</Notice>}
        {bank}
        <IssuerForm issuer={issuer} saved={saved} exempt={prefs.vat_exempt} set={set} />
        <BankForm issuer={issuer} saved={saved} set={set} />
        <PrefsForm abroad={isAbroad(issuer.country)} prefs={prefs} saved={settings.prefs} set={(patch) => setPrefs((p) => ({ ...p, ...patch }))} />
        {series ? <Numbers series={series} year={year} /> : null}
      </div>
      <InvoicePreview className="lg:sticky lg:top-[84px]" issuer={issuer} prefs={live} today={today} number={series?.find((s) => s.type === "facture")?.next ?? `F-${year}-0001`} />
    </div>
  );
}

interface Part { issuer: Issuer; saved: Issuer; set: (k: keyof Issuer) => (value: string) => void }
/** Les espaces d'un numéro ne comptent pas : « 732829320 00074 » enregistré revient en « 732 829 320 00074 ». */
const same = (k: keyof Issuer, a: string, b: string): boolean => { const tidy = (v: string) => (["siret", "vat_number", "iban", "bic"].includes(k) ? v.replace(/[\s.\-]/g, "").toUpperCase() : v.replace(/[^\S\n]+/g, " ").trim()); return tidy(a) === tidy(b); };
const changed = (issuer: Issuer, saved: Issuer, keys: readonly (keyof Issuer)[]): boolean => keys.some((k) => !same(k, issuer[k], saved[k]));
const fields = <K extends keyof Issuer>(issuer: Issuer, keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, issuer[k]])) as Record<K, string>;
/** Un numéro ne se juge qu'une fois sa case quittée : pas de rouge pendant la frappe. */
function useChecked() {
  const [left, setLeft] = React.useState<Record<string, boolean>>({});
  return { leave: (k: string) => () => setLeft((l) => ({ ...l, [k]: true })), typing: (k: string) => setLeft((l) => ({ ...l, [k]: false })), all: (...keys: string[]) => setLeft(Object.fromEntries(keys.map((k) => [k, true]))), error: (k: string, c: Check) => (left[k] && !c.ok ? c.error : null) };
}

function IssuerForm({ issuer: i, saved, exempt, set }: Part & { exempt: boolean }) {
  const a = useFinanceAction(), c = useChecked(), siret = checkSiret(i.siret), vat = checkVat(i.vat_number, siret.ok ? siret.value : null), abroad = isAbroad(i.country);
  const guess = !abroad && siret.ok && siret.value && !i.vat_number.trim() ? frenchVat(siret.value) : null;
  const send = () => {
    c.all("siret", "vat"); if (!siret.ok) return a.fail(siret.error); if (!vat.ok) return a.fail(vat.error);
    a.run(() => saveIssuer(fields(i, WHO)), { success: "Émetteur enregistré" });
  };
  return (
    <Panel title="Émetteur" description="Ton entreprise, telle qu'elle s'imprime en haut de chaque facture.">
      <ActionForm action={a} submitLabel="Enregistrer" disabled={!changed(i, saved, WHO)} onSubmit={send}>
        <TextField label="Raison sociale" value={i.legal_name} onChange={set("legal_name")} maxLength={200} autoComplete="organization" />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Forme juridique" value={i.legal_form} onChange={set("legal_form")} maxLength={80} placeholder="SASU, SARL, EI…" autoComplete="off" />
          <TextField label="Capital" value={i.capital} onChange={set("capital")} maxLength={80} placeholder="1 000 €" autoComplete="off" />
        </div>
        <NoteField label="Adresse" optional={false} value={i.address} onChange={set("address")} />
        <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-3">
          <TextField label="Code postal" value={i.postal_code} onChange={set("postal_code")} maxLength={20} autoComplete="postal-code" />
          <TextField label="Ville" value={i.city} onChange={set("city")} maxLength={120} autoComplete="off" />
        </div>
        <TextField label="Pays" value={i.country} onChange={set("country")} maxLength={80} autoComplete="off" />
        <div className="grid gap-4 sm:grid-cols-2 sm:items-start sm:gap-3">
          {abroad ? <><TextField label="N° d'enregistrement" value={i.rcs} onChange={set("rcs")} maxLength={120} autoComplete="off" /><TextField label="Identifiant fiscal (EIN)" optional value={i.tax_id} onChange={set("tax_id")} maxLength={40} autoComplete="off" /></> : <><div onBlur={c.leave("siret")}><TextField label="SIRET" inputMode="numeric" value={i.siret} onChange={(v) => { set("siret")(v); c.typing("siret"); }} placeholder="14 chiffres" autoComplete="off" error={c.error("siret", siret)} /></div>
          <TextField label="RCS" optional value={i.rcs} onChange={set("rcs")} maxLength={120} placeholder="Paris B 123 456 782" autoComplete="off" /></>}
        </div>
        <div onBlur={c.leave("vat")}>
          <TextField label="N° de TVA" optional={exempt} value={i.vat_number} onChange={(v) => { set("vat_number")(v); c.typing("vat"); }} autoCapitalize="characters" placeholder="FR + 11 chiffres" autoComplete="off" error={c.error("vat", vat)} />
          {guess ? <button type="button" onClick={() => set("vat_number")(guess)} className="mt-1 inline-flex min-h-10 items-center text-left text-[14px] font-medium text-accent-2 underline-offset-4 hover:underline">Utiliser {guess}, calculé d&apos;après le SIRET</button> : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-3">
          <TextField label="E-mail" type="email" inputMode="email" autoCapitalize="none" value={i.email} onChange={set("email")} maxLength={254} autoComplete="off" />
          <TextField label="Téléphone" optional type="tel" inputMode="tel" value={i.phone} onChange={set("phone")} maxLength={40} autoComplete="off" />
        </div>
      </ActionForm>
    </Panel>
  );
}

function BankForm({ issuer: i, saved, set }: Part) {
  const a = useFinanceAction(), c = useChecked(), iban = checkIban(i.iban), bic = checkBic(i.bic);
  const send = () => { c.all("iban", "bic"); if (!iban.ok) return a.fail(iban.error); if (!bic.ok) return a.fail(bic.error); a.run(() => saveIssuer(fields(i, BANK)), { success: "IBAN et mentions enregistrés" }); };
  return (
    <Panel title="IBAN et mentions" description="Où tes clients te paient, et le texte en bas de tes factures.">
      <ActionForm action={a} submitLabel="Enregistrer" disabled={!changed(i, saved, BANK)} onSubmit={send}>
        <div onBlur={c.leave("iban")}><TextField label="IBAN" value={i.iban} onChange={(v) => { set("iban")(v); c.typing("iban"); }} autoCapitalize="characters" placeholder="FR76…" autoComplete="off" error={c.error("iban", iban)} /></div>
        <div className="grid grid-cols-2 items-start gap-3">
          <div onBlur={c.leave("bic")}><TextField label="BIC" optional value={i.bic} onChange={(v) => { set("bic")(v); c.typing("bic"); }} autoCapitalize="characters" autoComplete="off" error={c.error("bic", bic)} /></div>
          <TextField label="Banque" optional value={i.bank} onChange={set("bank")} maxLength={120} autoComplete="off" />
        </div>
        <div>
          <NoteField label="Conditions de règlement" optional={false} rows={5} value={i.terms} onChange={set("terms")} placeholder={DEFAULT_TERMS} hint={i.terms.trim() ? undefined : "Tant que cette case est vide, le texte en gris s'imprime."} />
          {i.terms.trim() ? null : <button type="button" onClick={() => set("terms")(DEFAULT_TERMS)} className="mt-1 inline-flex min-h-10 items-center text-[14px] font-medium text-accent-2 underline-offset-4 hover:underline">Reprendre ce texte</button>}
        </div>
      </ActionForm>
    </Panel>
  );
}

function PrefsForm({ abroad, prefs: p, saved, set }: { abroad: boolean; prefs: PrefsText; saved: FinancePrefs; set: (patch: Partial<PrefsText>) => void }) {
  const a = useFinanceAction(), pct = readRate(p.pct), terms = daysOf(p.terms);
  const still = p.vat_basis === saved.vat_basis && p.vat_exempt === saved.vat_exempt && pct === saved.default_vat_pct && terms === saved.payment_terms_days;
  const send = () => {
    if (pct === null) return a.fail("Choisis un taux de TVA."); if (terms === null) return a.fail("Le délai de paiement est entre 0 et 365 jours.");
    a.run(() => savePrefs({ vat_basis: p.vat_basis, vat_exempt: p.vat_exempt, default_vat_pct: pct, payment_terms_days: terms }), { success: "TVA et conditions enregistrées" });
  };
  return (
    <Panel title="TVA et conditions" description="Proposées pour chaque nouvelle facture. Celles déjà émises ne changent pas.">
      <ActionForm action={a} submitLabel="Enregistrer" disabled={still} onSubmit={send}>
        <SwitchField label={abroad ? "Factures sans TVA" : "Franchise de TVA"} hint={abroad ? "Société hors de France : ni TVA facturée, ni TVA récupérée." : "Ton agence ne facture pas de TVA et n'en récupère pas."} value={p.vat_exempt} onChange={(vat_exempt) => set({ vat_exempt })} />
        {p.vat_exempt ? null : <SegmentField label="La TVA de tes ventes compte" value={p.vat_basis} onChange={(vat_basis) => set({ vat_basis })} options={[{ value: "encaissements", label: "Quand le client paie" }, { value: "debits", label: "Dès la facture" }]}
          hint={p.vat_basis === "debits" ? "C'est l'option pour les débits : elle se demande aux impôts, vois avec ton comptable." : "C'est le cas général pour des prestations de services."} />}
        <div className="grid grid-cols-2 items-start gap-3">
          {p.vat_exempt ? null : <VatField label="Taux habituel" value={p.pct} onChange={(v) => set({ pct: v })} />}
          <TextField label="Délai de paiement" inputMode="numeric" value={p.terms} onChange={(v) => set({ terms: v })} maxLength={3} autoComplete="off" hint="En jours après la facture" error={p.terms.trim() && terms === null ? "Entre 0 et 365 jours." : null} />
        </div>
      </ActionForm>
    </Panel>
  );
}

function Numbers({ series, year }: { series: Series[]; year: string }) {
  const [open, setOpen] = React.useState<Series | null>(null);
  return (
    <Panel flush title="Numérotation" description={`Un numéro se donne tout seul quand tu émets la pièce, à la suite, sans trou. Année ${year}.`}>
      <ul className="divide-y divide-mk-line">
        {series.map((s) => (
          <li key={s.type} className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1"><p className="text-[15px] font-semibold text-mk-strong lg:text-[14px]">{s.label}</p><p className="mt-0.5 text-[14px] leading-snug text-mk-sub">Dernier : {s.lastNumber ?? "aucun"}<br />Prochain : <span className="font-medium text-mk-strong">{s.next}</span></p></div>
            <Button type="button" variant="outline" className={BTN_LIGHT} aria-label={`Modifier le prochain numéro : ${s.label}`} onClick={() => setOpen(s)}>Modifier</Button>
          </li>
        ))}
      </ul>
      {open ? <NumberForm series={open} year={year} onClose={() => setOpen(null)} /> : null}
    </Panel>
  );
}
function NumberForm({ series: s, year, onClose }: { series: Series; year: string; onClose: () => void }) {
  const a = useFinanceAction(), [text, setText] = React.useState(String(s.nextRank)), next = /^\d{1,7}$/.test(text.trim()) ? Number(text) : null, prefix = s.next.slice(0, s.next.lastIndexOf("-") + 1);
  const save = (value: number | null) => a.run((confirm) => saveNumbering({ type: s.type, year, next: value, confirm }), { success: value === null ? "La numérotation reprend à la suite" : `Prochain numéro : ${prefix}${String(value).padStart(4, "0")}`, onDone: onClose });
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} title={`Prochain numéro : ${s.label.toLowerCase()}`} description={`Utile si tu as commencé l'année dans un autre logiciel. ${s.last ? `Le dernier donné ici est ${s.lastNumber}.` : ""}`} action={a} submitLabel="Enregistrer" onSubmit={() => (next === null ? a.fail("Le prochain numéro est un nombre entier.") : save(next))}
      aside={s.chosen ? <Button type="button" variant="ghost" className="h-12 px-3 text-[14px] text-mk-text lg:h-10" onClick={() => save(null)}>Reprendre à la suite</Button> : undefined}>
      <TextField label="Prochain numéro" inputMode="numeric" value={text} onChange={setText} maxLength={7} autoComplete="off" hint={next !== null ? `La prochaine pièce portera le numéro ${prefix}${String(next).padStart(4, "0")}.` : undefined} />
      {!a.question && next !== null && next > s.last + 1 ? <p className="text-[14px] leading-relaxed text-mk-sub">{plural(next - s.last - 1, "numéro sera sauté", "numéros seront sautés")}.</p> : null}
    </FormSheet>
  );
}
