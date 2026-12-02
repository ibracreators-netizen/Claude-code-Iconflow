# API du cockpit fondateur

Cette API relie **ton cockpit** (ton outil de pilotage, quel qu'il soit) à IconFlow. Avec un seul jeton, le cockpit
peut **lire** tes données Studio et Marketing, en **créer** et les **mettre à jour**, comme si c'était toi.

Deux portes, les mêmes possibilités :

- **REST** (JSON) : `https://<ton-app>/api/v1` — pour une app, un script, un tableur, n'importe quel serveur.
- **MCP** : `https://<ton-app>/api/mcp` — pour un cockpit piloté par Claude (outils `studio_*`).

> ⚠️ Ce jeton donne **les mêmes droits que toi**. Garde-le côté serveur de ton cockpit (variable d'environnement,
> coffre de secrets), **jamais** dans une page web publique, une appli mobile, un dépôt Git ou un message.

## 1. Créer le jeton

1. Connecte-toi à Studio avec un compte **administrateur à accès complet**.
2. Ouvre **Paramètres** › carte **« Accès API · cockpit fondateur »** (invisible pour les autres comptes).
3. Clique sur **Créer le jeton**, puis **Copier**. Colle-le dans la configuration de ton cockpit, par exemple :

```bash
export COCKPIT_TOKEN="colle-ici-le-jeton"      # côté serveur seulement
export ICONFLOW_URL="https://<ton-app>"
```

Sur la même carte :

- **Afficher / Copier** : le jeton reste le même tant que tu ne le remplaces pas.
- **Remplacer le jeton** : un nouveau jeton est créé, **l'ancien cesse aussitôt de marcher**. À faire si le jeton a
  circulé (capture d'écran, message, adresse d'une page…).
- **Accès actif** : coupe tout accès d'un clic ; rallumé, le même jeton remarche.

Le jeton est à ton nom : tout ce que le cockpit fait est attribué à ton compte, et marqué « via le cockpit (API) » dans
le journal d'activité de Studio et dans la chronologie des prospects. Si tu perds l'accès complet (ou si ton compte est
désactivé), le jeton cesse de marcher : un autre administrateur le remplace, et il passe à son nom.

Aucune variable d'environnement n'est à ajouter : le jeton est dérivé de la clé service de Supabase (déjà en place).
En démo (sans base reliée), il marche sur ton serveur local et les écritures vont dans la base de démonstration.

## 2. S'authentifier

Chaque requête porte l'en-tête :

```
Authorization: Bearer <jeton>
```

**Jamais** dans l'adresse : une requête avec `?token=…` (ou tout paramètre qui contient le jeton) est refusée, même si
le jeton est bon, car les adresses finissent dans les journaux et l'historique. Si c'est arrivé, remplace le jeton.

```bash
curl -s "$ICONFLOW_URL/api/v1" -H "Authorization: Bearer $COCKPIT_TOKEN"
```

`GET /api/v1` répond qui est connecté et décrit chaque ressource : filtres, champs acceptés en création et en
modification, actions. C'est la référence à jour.

## 3. Format des réponses

- Succès : `{ "data": … }`. Les listes ajoutent `"pagination": { "limit", "offset", "total", "suivant" }`
  (`suivant` = l'`offset` de la page suivante, ou `null`).
- Erreur : `{ "error": { "code": "…", "message": "…" } }`, message en français.
- Sans base reliée (démo) : `"demo": true` en plus.
- Pagination : `?limit=` (1 à 200, défaut 50) et `?offset=`.
- Jamais mis en cache (`Cache-Control: no-store`).
- Dates : `AAAA-MM-JJ` pour un jour, ISO 8601 avec fuseau pour un instant (`2026-12-08T09:00:00+01:00`).

### Écrire

- `POST /api/v1/<ressource>` crée (réponse **201**), `PATCH /api/v1/<ressource>/<id>` modifie seulement les champs
  envoyés, `POST /api/v1/<ressource>/<id>/<action>` agit (transition, archivage, déplacement, note).
- Corps JSON avec `Content-Type: application/json`, 256 Ko au plus.
- Validation stricte : un champ inconnu est refusé, tout comme `id`, `created_at` ou un champ interne. Les textes sont
  nettoyés (caractères invisibles, espaces), les tailles sont limitées.

## 4. Les ressources

Remplace `{id}` par l'identifiant reçu dans une liste.

### Résumé du fondateur

`GET /api/v1/resume` : le tableau de bord en un appel, **uniquement à partir de tes vraies données** (rien d'estimé) :
clients (actifs, par étape), facturation (encaissé ce mois-ci, à encaisser, en retard, pièces par statut), revenus
récurrents (même calcul que Facturation › Revenus récurrents), briefs et livrables en attente de validation, tâches
ouvertes et en retard, prospects ouverts par étape, KPI déclarés des 30 derniers jours (closes, cash collecté, CA signé,
taux de closing), appels des 7 prochains jours. Chaque bloc indique sa **période**. Sans donnée : 0, une liste vide, ou
`null` pour un taux qui n'a pas de base.

```bash
curl -s "$ICONFLOW_URL/api/v1/resume" -H "Authorization: Bearer $COCKPIT_TOKEN"
```

### Studio

| Ressource | Lire | Créer | Modifier | Actions |
|---|---|---|---|---|
| `clients` | liste (`statut`, `etape`, `q`, `archives`), fiche (avec contacts et notes de suivi) | oui | oui (dont `etape`, `notes_suivi`, `sante`, `fin_contrat`) | `archiver`, `desarchiver` |
| `etapes` | étapes du pipeline clients | | | |
| `briefs` | liste (`client_id`, `mois`, `statut`, `corbeille`), fiche avec ses concepts | oui, avec concepts (naît en rédaction) | `titre`, `mois`, `echeance`, `assigne_id`, `concepts`, `nouveaux_concepts` | `transition` |
| `livrables` | liste (`client_id`, `mois`, `statut`), fiche | oui | oui | `transition` (vers `attente_client`) |
| `taches` | liste (`client_id`, `assigne_id`, `statut`, `priorite`, `ouvertes`, `en_retard`), fiche | oui | oui | `deplacer` |
| `factures` | liste (`client_id`, `statut`, `type`), fiche avec totaux | oui (toujours en brouillon) | oui, dont `statut` | |
| `documents` | liste (`client_id` ou `interne`, `type`, `q`, `archives`), fiche (texte et HTML) | oui (contenu en texte simple) | oui | `archiver`, `desarchiver` |
| `connaissances` | liste (`categorie`, `segment`, `q`, `epingle`), fiche | oui | oui | |
| `planning` | événements (`from`, `to`, `client_id`, `type` ; par défaut aujourd'hui → +60 jours) | oui | | |
| `activite` | journal d'activité (`client_id`), lecture seule | | | |

```bash
# Clients actifs
curl -s "$ICONFLOW_URL/api/v1/clients?statut=active" -H "Authorization: Bearer $COCKPIT_TOKEN"

# Créer un client, directement à l'étape « En cours »
curl -s -X POST "$ICONFLOW_URL/api/v1/clients" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"nom":"Maison Exemple","secteur":"Cosmétique","honoraires_mensuels":2500,"etape":"in_progress"}'

# Mettre à jour la santé et les notes de suivi
curl -s -X PATCH "$ICONFLOW_URL/api/v1/clients/{id}" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" -d '{"sante":"attention","notes_suivi":"Relancer lundi."}'

# Créer un brief vidéo avec deux concepts (il naît en rédaction, invisible du client)
curl -s -X POST "$ICONFLOW_URL/api/v1/briefs" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"client_id":"{id}","titre":"01 · Routine du soir","type":"video","mois":"2026-12",
       "concepts":[{"titre":"Hook miroir","concept":"Face cam","hooks":["Tu fais cette erreur ?"],"corps":"…","ctas":["Réserve"]},
                   {"texte":"Avant / après 30 jours"}]}'

# Passer le brief en contrôle (redaction → attente_ibra → attente_client pour une vidéo, valide pour un statique)
curl -s -X POST "$ICONFLOW_URL/api/v1/briefs/{id}/transition" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" -d '{"statut":"attente_ibra"}'

# Créer une tâche, puis la marquer terminée
curl -s -X POST "$ICONFLOW_URL/api/v1/taches" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" -d '{"titre":"Préparer le bilan mensuel","priorite":"haute","echeance":"2026-12-05"}'
curl -s -X POST "$ICONFLOW_URL/api/v1/taches/{id}/deplacer" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" -d '{"statut":"termine"}'

# Facture en brouillon (rien n'est envoyé au client)
curl -s -X POST "$ICONFLOW_URL/api/v1/factures" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"client_id":"{id}","lignes":[{"libelle":"Retainer décembre","quantite":1,"prix_unitaire_ht":2500,"tva_pct":20}],"echeance":"2026-12-31"}'

# Planning de la semaine
curl -s "$ICONFLOW_URL/api/v1/planning?from=2026-12-07&to=2026-12-13" -H "Authorization: Bearer $COCKPIT_TOKEN"
```

### Marketing

| Ressource | Lire | Créer | Modifier | Actions |
|---|---|---|---|---|
| `prospects` | liste (`etape`, `type_etape`, `setter_id`, `closer_id`, `q`), fiche avec tâches et chronologie | oui (rapproche le contact par e-mail ou téléphone) | `etape`, `setter_id`, `closer_id`, `valeur`, `montant_signe`, `resultat_appel`, `issue`, `notes`, `besoin`, `budget`, `prochaine_action_le`… | `note` |
| `contacts` | liste (`q`, `etiquette`), fiche avec ses affaires | oui | oui | |
| `taches-marketing` | liste (`statut`, `type`, `assigne_id`, `prospect_id`, `en_retard`), fiche | oui (rattachée à un prospect) | oui, dont `statut` (`faite`, `annulee`, `ouverte`) | |
| `etapes-marketing` | étapes du pipeline des prospects, avec leurs effectifs | | | |
| `membres` | équipe à qui attribuer un prospect ou une tâche | | | |
| `kpi` | rapport déclaré des closers et des setters (`jours`, défaut 30), membres et liens de saisie | | | |
| `appels` | appels à venir (`jours`, défaut 7) | | | |

```bash
# Prospects à l'étape « Proposition envoyée »
curl -s "$ICONFLOW_URL/api/v1/prospects?etape=proposition" -H "Authorization: Bearer $COCKPIT_TOKEN"

# Créer un prospect (le contact est créé ou retrouvé)
curl -s -X POST "$ICONFLOW_URL/api/v1/prospects" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"nom":"Paul Durand","email":"paul@exemple.fr","entreprise":"Durand SAS","valeur":4000,"etape":"audit_reserve"}'

# Changer d'étape, attribuer un closer, saisir le montant signé (tout s'écrit dans la chronologie)
curl -s -X PATCH "$ICONFLOW_URL/api/v1/prospects/{id}" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" -d '{"etape":"gagne","closer_id":"{id-membre}","issue":"signe","montant_signe":3500}'

# KPI des 7 derniers jours
curl -s "$ICONFLOW_URL/api/v1/kpi?jours=7" -H "Authorization: Bearer $COCKPIT_TOKEN"
```

Les étapes se désignent par leur identifiant ou leur clé (`nouveau_lead`, `audit_reserve`, `proposition`, `gagne`…,
voir `GET /api/v1/etapes-marketing`). Les automatisations internes de l'espace Marketing tournent comme dans l'app
(tâche de relance après un absent, passage en « Gagné » après une signature) ; aucune n'envoie d'e-mail depuis l'API.

## 5. Codes d'erreur

| Statut | Code | Quand |
|---|---|---|
| 400 | `entree_invalide` | champ inconnu ou interdit (`id`, `created_at`…), type, taille, date, filtre inconnu, JSON invalide |
| 400 | `jeton_dans_adresse` | le jeton est dans l'adresse : utilise l'en-tête, puis remplace le jeton |
| 401 | `non_autorise` | « Jeton invalide ou révoqué. » : absent, faux, remplacé, accès coupé, compte qui n'a plus l'accès complet |
| 403 | `acces_refuse` | action refusée par l'app pour ce compte |
| 404 | `introuvable` | ressource, élément ou action inconnus |
| 405 | `methode_non_permise` | `DELETE` (aucune suppression), `PUT`, ou méthode non prévue à cette adresse |
| 409 | `conflit` | doublon, ou transition impossible depuis l'état actuel (le message dit ce qui est possible) |
| 413 / 415 | `trop_volumineux` / `type_non_supporte` | corps de plus de 256 Ko, ou pas du JSON |
| 429 | `trop_de_requetes` | plus de **120 requêtes par minute** pour ce jeton (en-tête `Retry-After: 60`) |
| 500 | `erreur_interne` | erreur inattendue : jamais de détail technique dans la réponse (il est dans le journal du serveur, sans le jeton) |

## 6. CORS (facultatif)

Par défaut, **aucun en-tête CORS** : l'API est faite pour être appelée **côté serveur** (recommandé, le jeton ne quitte
pas ton serveur). Si ton cockpit doit l'appeler depuis un navigateur que tu contrôles (outil interne), ajoute chez
l'hébergeur la variable facultative :

```
API_ALLOWED_ORIGINS=https://cockpit.exemple.fr,https://autre.exemple.fr
```

Seules ces origines reçoivent `Access-Control-Allow-Origin` (et la réponse aux requêtes `OPTIONS`). Le jeton reste
visible par quiconque utilise ce navigateur : ne le fais jamais pour une page publique.

## 7. Avec Claude (MCP)

Le même jeton ouvre `/api/mcp`. En plus des outils de briefs existants (`lister_clients`, `lister_briefs`,
`creer_brief`), il donne :

| Outil | Rôle | REST équivalent |
|---|---|---|
| `studio_aide` | ce que le cockpit peut faire | `GET /api/v1` |
| `studio_resume` | tableau de bord du fondateur | `GET /api/v1/resume` |
| `studio_lister` | `{ ressource, filtres, limit, offset }` | `GET /api/v1/<ressource>` |
| `studio_lire` | `{ ressource, id }` | `GET /api/v1/<ressource>/<id>` |
| `studio_creer` | `{ ressource, donnees }` | `POST /api/v1/<ressource>` |
| `studio_modifier` | `{ ressource, id, donnees }` | `PATCH /api/v1/<ressource>/<id>` |
| `studio_action` | `{ ressource, id, action, donnees }` | `POST /api/v1/<ressource>/<id>/<action>` |

Les outils appellent exactement le même code que le REST : mêmes validations, mêmes réponses, mêmes erreurs.

**Claude Desktop** (ou tout client MCP qui accepte un en-tête), par exemple avec `mcp-remote` :

```json
{
  "mcpServers": {
    "iconflow": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://<ton-app>/api/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer <colle-ici-le-jeton>" }
    }
  }
}
```

**claude.ai** (connecteurs personnalisés) n'accepte pas de jeton collé : il passe par OAuth (voir [MCP.md](./MCP.md)),
qui ne donne que les outils de briefs. Pour un cockpit piloté par Claude via l'API (Agent SDK, Messages API avec
serveur MCP distant), passe le jeton dans l'en-tête `Authorization` du serveur MCP.

```bash
# Essai rapide en ligne de commande
curl -s "$ICONFLOW_URL/api/mcp" -H "Authorization: Bearer $COCKPIT_TOKEN" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"studio_resume","arguments":{}}}'
```

## 8. Ce qui n'est pas possible

- **Supprimer définitivement** quoi que ce soit (pas de `DELETE`) : archive le client ou le document, passe la tâche
  en « Terminé », ou supprime dans Studio.
- **Envoyer un message ou un e-mail** à un client ou à un prospect. Un brief créé reste en rédaction, une facture en
  brouillon ; passer un brief en « attente client » ou un livrable en validation le rend visible dans l'espace du client
  (comme dans Studio), sans rien lui envoyer.
- Lire un jeton d'intégration (Meta…), un mot de passe, un jeton de lien public ou une clé serveur : aucune ressource ne
  les contient.
- Gérer l'équipe et les accès, les intégrations, les fichiers ou les réglages : uniquement dans l'app.

## 9. Sécurité, en bref

- Le jeton n'est jamais stocké : il est recalculé à partir de la clé service et d'un numéro de version gardé en base.
  « Remplacer » change la version, l'ancien jeton ne marche plus.
- Chaque requête revérifie la signature, l'accès actif, la version, et que ton compte existe, n'est pas désactivé et a
  toujours l'accès complet.
- 120 requêtes par minute par jeton ; trop d'échecs d'une même adresse IP sont aussi freinés.
- Le jeton n'apparaît jamais dans les journaux d'erreurs du serveur.
- Vérification hors ligne : `pnpm dlx tsx scripts/cockpit-api-selfcheck.ts`.
