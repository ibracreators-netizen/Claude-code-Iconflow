import type { Profile } from "@/lib/data/types";
import { canAccessSpace, type Space } from "@/lib/permissions";
import type { SpaceLink } from "@/components/layout/space-switcher";

/** Les quatre applications d'Ibra Group, dans l'ordre du commutateur et du hub. `icon` : l'icône de l'application installée (carrée). */
export const SPACES: Array<Omit<SpaceLink, "active"> & { space: Space; icon: string }> = [
  { space: "studio", label: "Studio", href: "/studio", logo: "/brand/iconflow-logo-96.png", logoOnDark: true, icon: "/brand/studio-icon-192.png" },
  { space: "marketing", label: "Marketing", href: "/marketing", logo: "/brand/marketing-logo-96.png", icon: "/brand/marketing-icon-192.png" },
  { space: "finance", label: "Finance", href: "/finance", logo: "/brand/finance-logo-96.png", icon: "/brand/finance-icon-192.png" },
  { space: "cockpit", label: "Cockpit", href: "/cockpit", logo: "/brand/cockpit-logo-96.png", icon: "/brand/cockpit-icon-192.png" },
];

/** Applications ouvertes à ce compte. Un commercial ou un comptable n'en a jamais qu'une. */
export const openSpaces = (profile: Pick<Profile, "role" | "permissions">) => SPACES.filter((s) => canAccessSpace(profile, s.space));

/**
 * Liens du commutateur « Ibra Group » : seulement les applications ouvertes à ce compte. Un seul espace (membre de
 * Studio, commercial, comptable) : undefined, pas de commutateur du tout.
 */
export function spaceLinks(profile: Pick<Profile, "role" | "permissions">, active: Space): SpaceLink[] | undefined {
  const open = openSpaces(profile);
  if (open.length < 2) return undefined;
  return open.map((s) => ({ label: s.label, href: s.href, logo: s.logo, logoOnDark: s.logoOnDark, active: s.space === active }));
}
