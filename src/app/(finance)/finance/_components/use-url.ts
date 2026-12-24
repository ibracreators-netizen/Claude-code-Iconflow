"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { withParams, type Patch } from "../_lib/params";

/**
 * Filtres, onglets et période vivent dans l'adresse. `href(patch)` donne le lien, `go(patch)` y va sans remonter la page ;
 * `pending` dure tant que la page n'a pas répondu. `first` s'exécute dans la même transition (état affiché tout de suite).
 */
export function useUrl() {
  const router = useRouter(), pathname = usePathname(), params = useSearchParams();
  const [pending, start] = React.useTransition();
  const href = React.useCallback((patch: Patch) => withParams(pathname, params, patch), [pathname, params]);
  const go = React.useCallback((patch: Patch, opts: { replace?: boolean; first?: () => void } = {}) => start(() => {
    opts.first?.();
    router[opts.replace ? "replace" : "push"](withParams(pathname, params, patch), { scroll: false });
  }), [router, pathname, params]);
  return { get: (key: string): string => params.get(key) ?? "", href, go, pending };
}
/** Clic simple du bouton gauche : on garde la main. Ctrl, ⌘, Maj ou molette : le navigateur ouvre un onglet comme pour tout lien. */
export const plainClick = (e: React.MouseEvent): boolean => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
