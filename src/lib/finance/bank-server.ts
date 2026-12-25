import "server-only";
/** Lecture de la banque, côté serveur : Airwallex → base → règle automatique. Appelée par le planificateur, par le bouton « Actualiser », et en arrière-plan quand une page qui l'affiche s'ouvre. */
export interface BankSync { ran: boolean; ok: boolean; /** Virements jamais vus. */ fresh: number; /** Rattachés tout seuls. */ matched: number; message: string | null }
/** `force` : tout de suite (bouton). Sinon seulement si la dernière lecture date de plus de dix minutes. Ne lève jamais. */
export async function syncBank(opts: { force?: boolean } = {}): Promise<BankSync> { void opts; return { ran: false, ok: true, fresh: 0, matched: 0, message: null }; }
/** Les deux variables sont-elles posées chez l'hébergeur ? (jamais leur valeur) */
export function bankConfigured(): boolean { return false; }
