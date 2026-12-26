"use client";
import * as React from "react";
import { SETTINGS_BUTTON, SettingsCard, SettingsRow } from "@/components/settings/kit";
import { Button } from "@/components/ui/button";
import { saveNumbering } from "@/lib/actions/finance";
import { TextField } from "../../_components/fields";
import { FormSheet } from "../../_components/sheet";
import { useFinanceAction } from "../../_components/use-action";
import { plural } from "../../_lib/format";

export interface Series { type: "facture" | "devis" | "avoir"; label: string; last: number; lastNumber: string | null; next: string; nextRank: number; chosen: boolean }

/** Le prochain numéro de chaque pièce. Il se donne tout seul, à la suite ; on ne le change que si l'année a commencé dans un autre logiciel. */
export function NumbersCard({ series, year }: { series: Series[]; year: string }) {
  const [open, setOpen] = React.useState<Series | null>(null);
  return (
    <SettingsCard>
      {series.map((s) => <SettingsRow key={s.type} label={s.label}><span className="whitespace-nowrap font-medium text-fg tabular-nums">{s.next}</span><Button type="button" variant="outline" className={SETTINGS_BUTTON} aria-label={`Modifier : ${s.label}`} onClick={() => setOpen(s)}>Modifier</Button></SettingsRow>)}
      {open ? <NumberForm series={open} year={year} onClose={() => setOpen(null)} /> : null}
    </SettingsCard>
  );
}

function NumberForm({ series: s, year, onClose }: { series: Series; year: string; onClose: () => void }) {
  const a = useFinanceAction(), [text, setText] = React.useState(String(s.nextRank)), next = /^\d{1,7}$/.test(text.trim()) ? Number(text) : null, prefix = s.next.slice(0, s.next.lastIndexOf("-") + 1);
  const save = (value: number | null) => a.run((confirm) => saveNumbering({ type: s.type, year, next: value, confirm }), { success: value === null ? "La numérotation reprend à la suite" : `Prochain numéro : ${prefix}${String(value).padStart(4, "0")}`, onDone: onClose });
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} title={s.label} description={s.lastNumber ? `Dernier numéro donné : ${s.lastNumber}` : undefined} action={a} submitLabel="Enregistrer" onSubmit={() => (next === null ? a.fail("Le prochain numéro est un nombre entier.") : save(next))}
      aside={s.chosen ? <Button type="button" variant="ghost" className="h-12 px-3 text-[14px] text-mk-text lg:h-10" onClick={() => save(null)}>Reprendre à la suite</Button> : undefined}>
      <TextField label="Numéro" inputMode="numeric" value={text} onChange={setText} maxLength={7} autoComplete="off" hint={next !== null ? `${prefix}${String(next).padStart(4, "0")}` : undefined} />
      {!a.question && next !== null && next > s.last + 1 ? <p className="text-[14px] leading-relaxed text-mk-sub">{plural(next - s.last - 1, "numéro sauté", "numéros sautés")}</p> : null}
    </FormSheet>
  );
}
