import { toast } from "sonner";
import type { StudioNotice } from "@/lib/marketing/studio-client";

/** Un client pas encore créé n'est pas une erreur : la vente, elle, est enregistrée. Le message reste plus longtemps. */
const WAITING = { duration: 9000 };

/** Ce qu'un clic a donné dans Studio. */
export function toastStudio(n: StudioNotice) { if (n.ok) toast.success(n.text); else toast.warning(n.text, WAITING); }
/** Un geste enregistré dans Marketing et, s'il signait une vente, ce qu'il a donné dans Studio. */
export function toastSaved(done: string, studio: StudioNotice | null | undefined) {
  if (!studio) toast.success(done);
  else if (studio.ok) toast.success(done, { description: studio.text });
  else toast.warning(done, { description: studio.text, ...WAITING });
}
