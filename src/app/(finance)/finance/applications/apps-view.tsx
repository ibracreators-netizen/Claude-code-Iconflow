"use client";
import * as React from "react";
import { AppsGrid } from "@/components/marketing/apps-grid";
import { financeApps } from "../_lib/apps";

/** Le serveur envoie les droits ; les icônes sont prises ici, dans le navigateur. */
export function FinanceApps({ allowed }: { allowed: string[] }) {
  return <AppsGrid groups={React.useMemo(() => financeApps(allowed), [allowed])} />;
}
