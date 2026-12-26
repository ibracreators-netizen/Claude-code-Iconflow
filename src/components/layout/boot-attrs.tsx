"use client";
import * as React from "react";

/**
 * Filet de sécurité des réglages d'affichage posés avant le premier affichage par le script du layout racine
 * (thème, style Studio ou Marketing, barre repliée, écran de démarrage déjà vu).
 * Si React doit refaire la page dans le navigateur (erreur d'hydratation, extension qui modifie la page), il remet
 * <html> à ses seuls attributs d'origine : sans ce rappel, le thème, la couleur de l'espace et l'écran de démarrage
 * repartiraient à zéro. Sans effet visible dans le cas normal (mêmes valeurs).
 */
/**
 * Pages au style Marketing : l'espace lui-même, IconFlow Finance (/finance) et IconFlow Cockpit (/cockpit), de même style, la page publique de saisie des
 * KPI (/kpi/<jeton>) et le lien d'onboarding des recrues (/bienvenue/<jeton>). La page /bienvenue du mot de passe (sans
 * jeton) reste au style Studio. Même règle que le script de démarrage du layout racine.
 */
export const isMarketingPath = (path: string) => path.startsWith("/marketing") || path.startsWith("/finance") || path.startsWith("/cockpit") || path.startsWith("/kpi/") || path.startsWith("/bienvenue/");

export function BootAttrs() {
  React.useLayoutEffect(() => {
    const d = document.documentElement;
    try {
      const t = localStorage.getItem("iconflow-theme");
      d.dataset.theme = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
      if (!d.dataset.app) d.dataset.app = isMarketingPath(location.pathname) ? "marketing" : "studio";
      if (localStorage.getItem("iconflow-nav") === "collapsed") d.dataset.nav = "collapsed";
      if (localStorage.getItem("iconflow-splash") || window.matchMedia?.("(display-mode: standalone)").matches) d.dataset.splash = "off";
    } catch {
      if (!d.dataset.theme) d.dataset.theme = "light";
    }
  }, []);
  return null;
}
