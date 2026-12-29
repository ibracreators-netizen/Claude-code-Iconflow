import { leaveRetiredPage } from "../retired";

/**
 * Ancienne page « Automatisations » : retirée de l'interface, les leads arrivent maintenant dans GoHighLevel. Le seul
 * réglage resté à l'écran, la création du client dans Studio, est dans Réglages › Intégrations.
 */
export default async function Page() { return leaveRetiredPage(); }
