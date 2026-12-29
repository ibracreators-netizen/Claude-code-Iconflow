/**
 * Commandes à coller dans le terminal du serveur pour enregistrer une clé. Chacune vise une version précise du script : ce qui a été relu et
 * essayé est ce qui s'exécute. Modifié depuis, il se publie, puis son identifiant se remplace ici.
 */
const RAW = "https://raw.githubusercontent.com/ibracreators-netizen/Claude-code-Iconflow";
const SCRIPTS = { airwallex: "5215e67a093f7713508710dd2a7cf648dd14f9a2", whop: "19139eb7a60c26aaa3299ca884158e1895ce8998" } as const;
export const terminal = (name: keyof typeof SCRIPTS): string => `curl -fsSL ${RAW}/${SCRIPTS[name]}/scripts/ajouter-${name}.sh -o /tmp/${name}.sh && bash /tmp/${name}.sh`;
