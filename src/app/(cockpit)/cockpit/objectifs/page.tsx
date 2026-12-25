import type { Metadata } from "next";
import { ZoneWord } from "@/components/cockpit/bits";
import { CountedList, TargetsForm } from "@/components/cockpit/targets";
import { ReadError } from "@/app/(finance)/finance/_components/read-error";
import { METRIC_KEYS } from "@/lib/cockpit/catalogue";
import type { Zone } from "@/lib/cockpit/types";
import { requireCockpit } from "@/lib/cockpit/session";
import { cockpitSetup, cockpitView } from "@/lib/cockpit/load";

export const metadata: Metadata = { title: "Objectifs" };

const SCALE: { zone: Zone; range: string; w: string }[] = [{ zone: "rouge", range: "0 à 33 %", w: "w-[34%]" }, { zone: "orange", range: "34 à 66 %", w: "w-[33%]" }, { zone: "vert", range: "67 % et plus", w: "w-[33%]" }];

/** Objectifs : ce que tu vises, et ce qui compte dans ton score. */
export default async function ObjectifsPage() {
  await requireCockpit();
  const [view, setup] = await Promise.all([cockpitView("30"), cockpitSetup()]);
  return (
    <div className="mx-auto w-full max-w-[860px] space-y-8">
      <div>
        <h1 className="sr-only">Objectifs</h1>
        <p className="max-w-[62ch] text-[16px] leading-relaxed text-mk-text">Un objectif change la couleur d&apos;un chiffre. Sans objectif, je compare à un repère connu, ou à ce que tu fais d&apos;habitude.</p>
        <ul aria-label="Les trois couleurs" className="mt-4 flex gap-1.5">{SCALE.map((s) => <li key={s.zone} data-zone={s.zone} className={s.w}><span aria-hidden className="block h-2.5 rounded-full bg-(--z)" /><ZoneWord zone={s.zone} className="mt-2 text-[13px] leading-4" /><span className="block text-[13px] text-mk-sub tabular-nums">{s.range}</span></li>)}</ul>
      </div>
      {setup.ok ? (
        <>
          <TargetsForm targets={setup.data.settings.targets} metrics={view.metrics} />
          <section aria-labelledby="ck-counted"><h2 id="ck-counted" className="text-[19px] font-semibold tracking-[-0.01em] text-mk-strong">Ce qui compte dans ton score</h2><p className="mb-3 mt-0.5 text-[15px] leading-relaxed text-mk-text">Éteins un chiffre qui ne te parle pas : il reste affiché, sans peser.</p><CountedList off={setup.data.settings.prefs.off} hidden={METRIC_KEYS.filter((k) => view.metrics[k].hidden)} /></section>
        </>
      ) : <ReadError message={setup.message} />}
    </div>
  );
}
