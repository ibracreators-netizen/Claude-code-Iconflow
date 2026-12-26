# Mise en ligne sur le VPS Hostinger

L'application est construite sur le serveur par Docker Compose (`/docker/studio-test`). L'éditeur de YAML de hPanel ne sert pas : il refuse
les constructions locales (`build:` avec un dossier du serveur et `dockerfile_inline`). Rien ne s'y enregistre, et ce n'est pas nécessaire.

Modèle sans valeurs : [docker-compose.template.yml](docker-compose.template.yml). L'exemple de mise en ligne par GitHub
(`deploy-hostinger.workflow.yml.example`) n'est pas utilisé : il remplacerait le YAML du serveur et perdrait `.env`.

## Les scripts

Ils se lancent sur le serveur, en root, dans une version précise (l'adresse contient le commit). Aucun n'affiche une clé.

| Script | Ce qu'il fait | Si ça se passe mal |
|---|---|---|
| `scripts/mise-en-ligne.sh` | Télécharge un commit, construit à côté, bascule, vérifie que le site répond. | L'ancienne version revient toute seule. |
| `scripts/controle-serveur.sh` | Lecture seule : syntaxe, healthcheck, variables publiques, place des clés. Des noms, jamais une valeur. | Il ne modifie rien. |
| `scripts/ranger-serveur.sh` | Sort les clés du YAML vers `.env`, ajoute le healthcheck. | Refuse si l'application devait recevoir autre chose qu'avant. |
| `scripts/changer-cles.sh` | Demande les nouvelles clés, les essaie, les range dans `.env`, redémarre. | Les clés d'avant reviennent toutes seules. |
| `scripts/ajouter-airwallex.sh`, `scripts/ajouter-whop.sh` | Relient Airwallex et Whop, en lecture seule. | Les réglages d'avant reviennent tout seuls. |

## Où sont les variables

- **Publiques** (`NEXT_PUBLIC_*`) : dans le YAML, en `args` (la construction les lit) et en `environment`.
- **Clés** : dans `.env` seulement. Jamais dans le YAML, dans le dépôt, dans un message ou sur une capture d'écran.

## Changer une clé qui a été vue

1. Créer la nouvelle clé chez le service, sans supprimer l'ancienne.
2. `scripts/changer-cles.sh`, dans le terminal du serveur.
3. Si la clé publique Supabase a changé : reconstruire le site (`mise-en-ligne.sh`, même version), puis `controle-serveur.sh`.
4. Alors seulement, couper l'ancienne. Pour Supabase, deux gestes : Settings › API Keys, désactiver les clés « legacy » ; puis Settings ›
   JWT Keys, « Migrate JWT secret », « Rotate keys », et révoquer l'ancien secret une heure et quart plus tard. Sans ce second geste,
   l'ancienne clé service, signée par ce secret, pourrait encore être acceptée.

Changer la clé service change aussi ce qui en découle : le jeton de Claude (Studio › Réglages › Accès API) et le lien d'onboarding
(Marketing › Ressources). Les deux sont à recopier. `CRON_SECRET` a sa jumelle dans le coffre de Supabase (`iconflow_cron_secret`) : elles
changent ensemble. `MARKETING_ENCRYPTION_KEY` chiffre les accès Google en base : la changer oblige chacun à relier son agenda.
