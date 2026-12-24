"use client";
import * as React from "react";
import { MkCard, MkRoundGrid, MkRoundLink } from "@/components/marketing/ui";
import { financeApps } from "../_lib/apps";

/** Raccourcis de l'accueil : les pages de travail que ce compte peut ouvrir (l'accueil lui-même en moins). */
export function Shortcuts({ allowed }: { allowed: string[] }) {
  const apps = financeApps(allowed).filter((g) => g.key !== "compte").flatMap((g) => g.apps).filter((a) => a.href !== "/finance");
  if (!apps.length) return null;
  return (
    <MkCard title="Raccourcis" bodyClassName="pt-4">
      <MkRoundGrid>{apps.map((a) => <MkRoundLink key={a.key} href={a.href} icon={a.icon} label={a.label} />)}</MkRoundGrid>
    </MkCard>
  );
}
