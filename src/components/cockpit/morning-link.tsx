"use client";
import * as React from "react";
import Link from "next/link";
import { MORNING_HREF } from "@/lib/cockpit/missing";

const EVENT = "cockpit:matin";
/** « Faire mon point du matin » : ouvre la fenêtre du point, sur la page du cockpit comme depuis une autre. */
export function MorningLink({ className, children }: { className?: string; children: React.ReactNode }) {
  return <Link href={MORNING_HREF} className={className} onClick={() => window.dispatchEvent(new Event(EVENT))}>{children}</Link>;
}
/** Prévenu quand on demande le point du matin. `start` : aussi à l'arrivée sur la page par ce lien. */
export function useMorning(then: () => void, start = false) {
  const run = React.useRef(then);
  React.useEffect(() => { run.current = then; });
  React.useEffect(() => {
    const go = () => run.current();
    if (start && window.location.hash === `#${MORNING_HREF.split("#")[1]}`) { window.history.replaceState(null, "", window.location.pathname + window.location.search); go(); }
    window.addEventListener(EVENT, go);
    return () => window.removeEventListener(EVENT, go);
  }, [start]);
}
