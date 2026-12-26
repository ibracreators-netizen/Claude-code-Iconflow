/** Erreur de l'API : statut HTTP, code stable, phrase en français. À part, pour servir aussi aux ressources du Cockpit. */
export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); this.name = "ApiError"; }
}
export const badRequest = (m: string) => new ApiError(400, "entree_invalide", m);
