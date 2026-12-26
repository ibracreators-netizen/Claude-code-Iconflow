"use client";
import * as React from "react";
import { AppsGrid } from "@/components/marketing/apps-grid";
import { MK_ICONS } from "@/components/marketing/mk-icon";
import type { MkIconKey } from "@/lib/marketing/apps";

export interface AppsGroup { key: string; title: string; apps: Array<{ key: string; label: string; href: string; icon: MkIconKey; words: string }> }

/** Applications de Marketing : la page donne le nom des icônes, la grille commune reçoit les icônes elles-mêmes. */
export function AppsView({ groups }: { groups: AppsGroup[] }) {
  const shown = React.useMemo(() => groups.map((g) => ({ ...g, apps: g.apps.map((a) => ({ ...a, icon: MK_ICONS[a.icon] })) })), [groups]);
  return <AppsGrid groups={shown} />;
}
