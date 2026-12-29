# API du cockpit fondateur

Cette API relie **ton cockpit** (ton outil de pilotage, quel qu'il soit) à IconFlow. Avec un seul jeton, le cockpit
peut **lire** tes données Studio et Marketing, et ton IconFlow Cockpit, en **créer** et les **mettre à jour**, comme si c'était toi.

Deux portes, les mêmes possibilités :

- **REST** (JSON) : `https://<ton-app>/api/v1` — pour une app, un script, un tableur, n'importe quel serveur.
- **MCP** : `https://<ton-app>/api/mcp` — pour un cockpit piloté par Claude (outils `studio_*` et `cockpit_*`).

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

- **Afficher / Copier** : le jeton reste le même tant que tu ne le remplaces pas. Le jeton appartient à
  l'administrateur qui l'a créé : **lui seul** peut l'afficher ou le copier. Les autres administrateurs à accès complet
  voient la carte sans ces deux boutons (et sans aucun caractère du jeton), avec la phrase « Jeton créé par <nom> :
  seul son créateur peut l'afficher ou le copier. Tu peux couper l'accès, ou remplacer le jeton : le nouveau sera à
  ton nom. »
- **Remplacer le jeton** : un nouveau jeton est créé, **l'ancien cesse aussitôt de marcher** (et ne remarchera jamais,
  même si la version repart de 1). À faire si le jeton a circulé (capture d'écran, message, adresse d'une page…). Un
  autre administrateur à accès complet peut le faire : il devient le créateur du nouveau jeton, qui est à son nom.
- **Accès actif** : coupe tout accès d'un clic ; n'importe quel administrateur à accès complet peut **couper**.
  **Rallumer** (le même jeton remarche) est réservé à l'administrateur qui a créé le jeton ; un autre administrateur
  ne peut que le remplacer.
- Si le créateur du jeton perd l'accès complet, est désactivé ou supprimé, **l'accès est coupé** : le jeton ne remarche
  pas tout seul si ce compte retrouve ses droits. Il faut le rallumer (créateur) ou le remplacer.
- Si deux changements arrivent en même temps (deux onglets, deux administrateurs), le second est refusé avec « Le jeton
  vient de changer : recharge la page. » : rien n'est écrasé.

En résumé, pour un jeton créé par quelqu'un d'autre, un administrateur à accès complet peut seulement **couper l'accès**
ou **remplacer le jeton**.

Le jeton est à ton nom : tout ce que le cockpit fait est attribué à ton compte, et marqué « via le cockpit (API) ».
Voici exactement où cette mention apparaît :

- **Studio, journal d'activité** : chaque écriture laisse une ligne terminée par « · via le cockpit (API) » (fiche
  client, brief et concepts, livrable, tâche, facture, document, base de connaissances, planning). Tu la lis dans
  « Activité récente » du tableau de bord, dans l'onglet « Activité » de la fiche du client (« Journal d'activité »),
  sur la page d'un membre dans Équipe & accès, et par `GET /api/v1/activite`. Il n'y a pas de mention sur la fiche
  elle-même (le brief, la facture…) : seulement dans le journal.
- **Espace du client** : la mention n'y apparaît **jamais**. Les lignes que l'API ajoute elle-même sont de type
  « note », réservées à l'agence ; et sur les lignes que le client voit (livrable envoyé en validation, facture
  envoyée…), la mention est retirée.
- **Marketing, chronologie** : sur la fiche d'un prospect, sur la fiche d'un contact, et dans les dernières actions de
  la page d'un membre de l'équipe Marketing, chaque événement écrit par l'API affiche « par <toi> · via le cockpit
  (API) ». Ailleurs dans Marketing (listes, pipeline, tâches), il n'y a pas de mention.

Si tu perds l'accès complet (ou si ton compte est désactivé), le jeton cesse de marcher : un autre administrateur le
remplace, et il passe à son nom.

Si la carte affiche « L'accès API n'est pas disponible », elle dit pourquoi : la clé service de Supabase manque chez
l'hébergeur, la table `app_settings` manque dans la base (exécute `supabase/migrations/0002_studio_v2.sql` puis les
suivantes), la base a refusé l'écriture (mauvaise clé), ou la base ne répond pas.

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
  (`suivant` = l'`offset` de la page suivante, ou `null`). Les totaux portent sur toutes les lignes (la base est lue
  page par page, jamais tronquée à 1 000). Un total n'est jamais faux en silence : le journal d'activité annonce sa
  fenêtre (`total: null`, 500 dernières entrées), le rapport KPI se dit `"partiel": true` au-delà de 20 000 saisies sur
  la période, et une liste démesurée (plus de 100 000 lignes) répond 500 plutôt que d'être coupée.
- Erreur : `{ "error": { "code": "…", "message": "…" } }`, message en français.
- Sans base reliée (démo) : `"demo": true` en plus.
- Pagination : `?limit=` (1 à 200, défaut 50) et `?offset=`.
- Jamais mis en cache (`Cache-Control: no-store`).
- Dates : `AAAA-MM-JJ` pour un jour, ISO 8601 avec fuseau pour un instant (`2026-12-08T09:00:00+01:00`).
- Fuseau : « aujourd'hui », « ce mois-ci », « en retard », l'échéance passée d'une facture, les fins de contrat et les
  jours du planning se calculent dans le **fuseau de l'espace** (réglages Marketing, `Europe/Paris` par défaut), celui
  que le résumé annonce dans `fuseau`.
- Identifiants : ceux que l'API renvoie (des UUID). Un identifiant qui ne peut pas exister donne `404` pour une fiche et
  `400` pour un filtre ou une référence (`client_id`, `brief_id`…).

### Écrire

- `POST /api/v1/<ressource>` crée (réponse **201**), `PATCH /api/v1/<ressource>/<id>` modifie seulement les champs
  envoyés, `POST /api/v1/<ressource>/<id>/<action>` agit (transition, archivage, déplacement, note).
- `POST /api/v1/prospects` et `POST /api/v1/contacts` rapprochent la personne d'une fiche existante (e-mail, puis
  téléphone) : **201** si une fiche est créée, **200** si une fiche existante est retrouvée (`"cree": false`).
- Corps JSON avec `Content-Type: application/json`, 256 Ko au plus.
- Validation stricte : un champ inconnu est refusé, tout comme `id`, `created_at` ou un champ interne. Les textes sont
  nettoyés (caractères invisibles, espaces), les tailles sont limitées.
- Filtres de liste : un filtre inconnu, ou une valeur inconnue (`?priorite=urgent` au lieu de `urgente`), est refusé
  (400, avec les valeurs possibles) : jamais une liste vide trompeuse.

## 4. Les ressources

Remplace `{id}` par l'identifiant reçu dans une liste.

### Résumé du fondateur

`GET /api/v1/resume` : le tableau de bord en un appel, **uniquement à partir de tes vraies données** (rien d'estimé) :
clients (actifs, par étape), facturation (encaissé ce mois-ci, à encaisser, en retard, pièces par statut), revenus
récurrents (même calcul que Facturation › Revenus récurrents), briefs et livrables en attente de validation, tâches
ouvertes et en retard, prospects ouverts par étape, KPI déclarés des 30 derniers jours (closes, cash collecté, CA signé,
taux de closing), appels des 7 prochains jours. Chaque bloc indique sa **période**. Sans donnée : 0, une liste vide, ou
`null` pour un taux qui n'a pas de base.

Côté facturation : l'encaissé compte les paiements à leur date (une facture marquée payée à la main compte à sa date de
paiement) ; « à encaisser » est le **reste dû** des factures émises, paiements et avoirs déduits, retards compris ;
« en retard » est la part dont l'échéance est passée.

```bash
curl -s "$ICONFLOW_URL/api/v1/resume" -H "Authorization: Bearer $COCKPIT_TOKEN"
```

### Studio

| Ressource | Lire | Créer | Modifier | Actions |
|---|---|---|---|---|
| `clients` | liste (`statut`, `etape`, `q`, `archives`), fiche (avec contacts et notes de suivi) | oui | oui (dont `etape`, `notes_suivi`, `sante`, `fin_contrat`) | `archiver`, `desarchiver` |
| `etapes` | étapes du pipeline clients | | | |
| `briefs` | liste (`client_id`, `mois`, `statut`, `corbeille`), fiche avec ses concepts | oui, avec concepts (naît en rédaction) | `titre`, `mois`, `echeance`, `assigne_id`, `concepts` (renommer un concept ne change pas le statut ; changer son texte remet le brief en rédaction, comme dans Studio), `nouveaux_concepts` | `transition` |
| `livrables` | liste (`client_id`, `mois`, `statut`), fiche | oui | oui | `transition` (vers `attente_client`) |
| `taches` | liste (`client_id`, `assigne_id`, `statut`, `priorite`, `ouvertes`, `en_retard`), fiche | oui | oui | `deplacer` |
| `factures` | liste (`client_id`, `statut`, `type`, `state`), fiche avec totaux et reste dû (voir plus bas) | oui (toujours en brouillon ; datée d'aujourd'hui sauf `emise_le`, et `echeance` jamais avant l'émission) | un brouillon : tout ; une pièce émise : `notes`, `echeance` et `statut` | |
| `documents` | liste (`client_id` ou `interne`, `type`, `q`, `archives`), fiche (texte et HTML) | oui (contenu en texte simple) | oui | `archiver`, `desarchiver` |
| `connaissances` | liste (`categorie`, `segment`, `q`, `epingle`), fiche | oui | oui | |
| `planning` | événements (`from`, `to`, `client_id`, `type` ; par défaut aujourd'hui → +60 jours ; un jour se lit de 00:00 à 23:59 dans le fuseau de l'espace, la réponse donne `fenetre`), fiche | oui | | |
| `activite` | journal d'activité (`client_id`), lecture seule, sur ses **500 dernières entrées** : `offset` + `limit` ≤ 500 (sinon 400) ; `fin_de_fenetre: true` si des entrées plus anciennes existent | | | |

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

#### Factures, devis et avoirs

`statut` est ce qui est enregistré ; `state` est l'état **calculé** à partir des paiements et des avoirs, le même que dans
Studio et Finance. C'est lui qu'il faut afficher.

| Champ | Contenu |
|---|---|
| `state`, `state_libelle` | facture : `brouillon`, `envoyee` (à encaisser), `partielle`, `en_retard` (échéance passée et reste dû), `payee`, `creditee` (couverte par des avoirs), `annulee` ; devis : `envoye`, `accepte`, `facture`, `expire`, `refuse` ; avoir : `emis`, `regle` |
| `paid`, `credited`, `due` | déjà payé, avoirs déduits, reste dû (TTC, en euros) |
| `numero` | « Brouillon » tant que la pièce n'est pas émise : le numéro définitif est donné à l'émission |

Mêmes règles que dans Studio, avec les mêmes messages :

- une pièce émise ne change plus : lignes et date d'émission sont refusées (409), `notes` et `echeance` restent
  modifiables. Pour corriger : un avoir, ou `"statut":"brouillon"` tant qu'il n'y a ni paiement ni avoir (la pièce garde
  son numéro) ;
- `"statut":"envoyee"` émet la pièce : il faut au moins une ligne et un total différent de zéro (400 sinon) ;
- une facture avec un paiement ou un avoir ne s'annule pas (409) ; « en retard » se calcule, inutile de le poser ;
- les acomptes et les paiements en plusieurs fois se saisissent dans Finance, pas par l'API.

```bash
# Les factures en retard, avec leur reste dû
curl -s "$ICONFLOW_URL/api/v1/factures?type=facture&state=en_retard" -H "Authorization: Bearer $COCKPIT_TOKEN"

# Émettre un brouillon (il prend son numéro et devient visible dans l'espace du client)
curl -s -X PATCH "$ICONFLOW_URL/api/v1/factures/{id}" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" -d '{"statut":"envoyee"}'
```

### Marketing

| Ressource | Lire | Créer | Modifier | Actions |
|---|---|---|---|---|
| `prospects` | liste (`etape`, `type_etape`, `setter_id`, `closer_id`, `q`), fiche avec ses 100 dernières tâches, les 100 derniers événements de sa chronologie et son client dans Studio (`client_studio`) | oui (rapproche le contact par e-mail ou téléphone ; voir plus bas) | `etape`, `setter_id`, `closer_id`, `valeur`, `montant_signe`, `resultat_appel`, `issue`, `notes`, `besoin`, `budget`, `prochaine_action_le`… | `note` |
| `contacts` | liste (`q`, `etiquette`), fiche avec ses 50 dernières affaires | oui | oui | |
| `taches-marketing` | liste (`statut`, `type`, `assigne_id`, `prospect_id`, `en_retard`), fiche | oui (rattachée à un prospect) | oui, dont `statut` (`faite`, `annulee`, `ouverte`) | |
| `etapes-marketing` | étapes du pipeline des prospects, avec leurs effectifs | | | |
| `membres` | équipe de l'espace Marketing à qui attribuer un prospect ou une tâche (comptes commerciaux, et membres de l'agence à accès complet ou avec un module Marketing, comme dans l'app) | | | |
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

**Prospect déjà en cours.** Si le contact a déjà une affaire ouverte, `POST /api/v1/prospects` n'en crée pas une
deuxième : il répond **200** avec `"cree": false` et applique à l'affaire existante, comme un `PATCH` (chaque changement
dans la chronologie, automatisations comprises), les champs envoyés parmi `etape`, `valeur`, `titre`, `setter_id` et
`closer_id`. `notes` est posée si l'affaire n'en a pas encore ; sinon elle s'ajoute à la chronologie comme une note
(rien n'est écrasé). Une valeur `null` n'efface rien ici : utilise `PATCH /api/v1/prospects/{id}`.

Les étapes se désignent par leur identifiant ou leur clé (`nouveau_lead`, `audit_reserve`, `proposition`, `gagne`…,
voir `GET /api/v1/etapes-marketing`). Les automatisations internes de l'espace Marketing tournent comme dans l'app
(tâche de relance après un absent, signature ci-dessous). L'API n'envoie elle-même aucun e-mail.
Exception à connaître : si tu as activé la règle « Lead sans rendez-vous » avec e-mail (éteinte par défaut), un prospect
créé par l'API avec un e-mail et sans étape peut recevoir cette relance, comme n'importe quel nouveau lead.

**Prospect signé.** `"issue": "signe"` ou une étape de type `gagne` (l'une pose l'autre), en création comme en
modification, crée le client dans Studio, à l'étape Onboarding, ou le relie au client qui a déjà le même e-mail. La fiche
du prospect le rend en lecture seule :

```json
"client_studio": { "id": "…", "nom": "Durand SAS", "etape": "onboarding" }
```

Passer une affaire signée à une étape de type `perdu` change son `issue` en `non_signe`. `"etape": "perdu"` et
`"issue": "signe"` dans la même demande : refusé (400).

`etape` est la clé de l'étape actuelle dans Studio, comme dans `clients`. `client_studio` vaut `null` tant qu'aucun client
n'est relié : pas encore signé, aucun nom connu, un client du même nom existe déjà (l'administrateur choisit dans l'app),
création automatique coupée, client supprimé depuis dans Studio, ou Studio en erreur. Dans tous ces cas la signature est
enregistrée, et l'app dit quoi faire sur la fiche du prospect. Règles complètes :
[docs/features/marketing.md](features/marketing.md#un-prospect-closé-devient-un-client-studio-sans-migration-décembre-2026).

### IconFlow Cockpit

La page `/cockpit` : l'agence, la santé et l'argent personnel, chaque chiffre avec son pourcentage, sa couleur et sa
phrase ([docs/features/cockpit.md](features/cockpit.md)). Le cockpit lu et rempli est celui que voit le compte du jeton.

| Adresse | Rôle |
|---|---|
| `GET /cockpit?fenetre=7\|30\|90` | la vue complète : scores, maillon faible et son levier, `chiffres[]` (`cle`, `valeur`, `pourcentage`, `couleur`, `dit`, `courbe`…), fortune, liens santé et business, état des sources |
| `POST /cockpit-mesures` | `{ "mesures": [{ "cle", "valeur", "jour"?, "compte"? }] }`, 500 au plus |
| `POST /cockpit-soldes` | `{ "soldes": [{ "compte", "montant" }], "jour"? }`, par nom de compte |
| `POST /cockpit-mot-du-jour` | `{ "texte" }`, 1 200 caractères au plus, en haut du Cockpit aujourd'hui |

- **Santé et argent personnel ne sortent que si tu l'as autorisé** dans Cockpit › Connexions (éteint au départ). Sinon ces
  parties sont absentes, comme le score général, et `prive.message` dit où l'autoriser. Écrire reste possible ; la réponse
  ne dit alors rien de ce qui est déjà noté, et un nom de compte inconnu est refusé sans citer les autres.
- **Le compte de l'agence relié à Finance** (Airwallex) suit la règle de la trésorerie : il sort avec ou sans autorisation, dans
  `compte_relie` (`solde`, `releve`, `sans_facture`, `dit`…), absent sans banque reliée. Ni nom de payeur, ni libellé. Il se lit
  tout seul : ne l'envoie pas dans `cockpit-soldes`.
- **Whop** suit la même règle, dans `whop` : `ce_mois` (`paiements`, `paye`, `frais`, `reste` en euros, `autres_devises` à part), `sans_facture`, `contestes`, `releve`,
  `dit`… Absent si Whop n'est pas relié. Ni nom de client, ni produit. `frais` et `reste` valent `null` quand Whop ne dit pas ses frais en euros.
- `cle` : `ig_vues`, `ig_abonnes`, `ig_visites`, `pub_depense` (€), `pub_clics`, `pub_leads`, `sommeil` (heures),
  `recuperation` (%), `vfc` (ms), `fc_repos` (bpm), `activite` (minutes), `pas`, `energie` (1 à 5), `verse` (€).
- `jour` : `AAAA-MM-JJ`, aujourd'hui (heure de Paris) par défaut, jamais à venir. Une nuit compte pour le jour du réveil.
- `compte` : seulement pour Instagram et la publicité, obligatoire dès que plusieurs comptes sont suivis.
- Renvoyer une mesure la remplace. Une valeur que tu as saisie toi-même n'est **jamais** remplacée. Une erreur dans une
  liste : rien n'est écrit. Sans la migration 0031 : `503`.

```bash
curl -s -X POST "$ICONFLOW_URL/api/v1/cockpit-mesures" -H "Authorization: Bearer $COCKPIT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"mesures":[{"cle":"ig_vues","valeur":12400,"compte":"@iconflow","jour":"2026-12-24"},{"cle":"recuperation","valeur":61}]}'
```

L'iPhone a sa propre porte, `POST /api/cockpit/sante`, avec sa propre clé, qui ne sait qu'écrire des mesures de santé.

## 5. Codes d'erreur

| Statut | Code | Quand |
|---|---|---|
| 400 | `entree_invalide` | champ inconnu ou interdit (`id`, `created_at`…), type, taille, date, filtre ou valeur de filtre inconnus, identifiant invalide dans un filtre ou une référence, journal lu au-delà de 500 entrées, JSON invalide |
| 400 | `jeton_dans_adresse` | le jeton est dans l'adresse : utilise l'en-tête, puis remplace le jeton |
| 401 | `non_autorise` | « Jeton invalide ou révoqué. » : absent, faux, remplacé, accès coupé, compte qui n'a plus l'accès complet |
| 403 | `acces_refuse` | action refusée par l'app pour ce compte |
| 404 | `introuvable` | ressource, élément ou action inconnus (dont un identifiant qui ne peut pas exister) |
| 405 | `methode_non_permise` | `DELETE` (aucune suppression), `PUT`, ou méthode non prévue à cette adresse |
| 409 | `conflit` | doublon, transition impossible depuis l'état actuel, ou facture déjà émise, payée ou avec un avoir (le message dit ce qui est possible) |
| 413 / 415 | `trop_volumineux` / `type_non_supporte` | corps de plus de 256 Ko, ou pas du JSON |
| 429 | `trop_de_requetes` | plus de **120 requêtes par minute** pour ce jeton, par instance du serveur (en-tête `Retry-After: 60`) ; ou plus de 30 requêtes refusées (jeton absent, faux ou révoqué) par minute depuis la même adresse IP |
| 500 | `erreur_interne` | erreur inattendue (base, réseau) : « Une erreur est survenue. Réessaie dans un instant. » Jamais de détail technique ni de texte de la base dans la réponse (il est dans le journal du serveur, sans le jeton) |
| 503 | `indisponible` | IconFlow Cockpit seulement : la base n'est pas à jour (migration 0031) |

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
| `cockpit_lire` | `{ fenetre }` | `GET /api/v1/cockpit` |
| `cockpit_enregistrer` | `{ mesures: [{ cle, valeur, jour, compte }] }` | `POST /api/v1/cockpit-mesures` |
| `cockpit_soldes` | `{ soldes: [{ compte, montant }], jour }` | `POST /api/v1/cockpit-soldes` |
| `cockpit_mot_du_jour` | `{ texte }` | `POST /api/v1/cockpit-mot-du-jour` |

Une demande à donner à Claude, chaque matin : « Lis mes vues et abonnés Instagram et ma dépense publicitaire d'hier, note-les
dans le Cockpit par compte, puis lis le Cockpit et écris le mot du jour. N'invente aucun chiffre. »

Les outils appellent exactement le même code que le REST : mêmes validations, mêmes réponses, mêmes erreurs (en
français, sans détail technique, pour les outils `studio_*` comme pour les outils de briefs).

Avec le jeton du cockpit, `/api/mcp` applique les mêmes limites que le REST (120 requêtes par minute, échecs freinés par
adresse IP) et accepte un lot JSON-RPC de **20 messages au plus**, exécutés l'un après l'autre : chaque message du lot
compte dans la limite de 120 par minute. Un lot plus grand est refusé (erreur JSON-RPC `-32600`, « Lot trop grand
(20 messages au plus). ») ; un corps de plus de 256 Ko aussi (413).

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
  en « Terminé », ou supprime dans Studio. Une facture émise ne se supprime pas : elle s'annule ou se corrige par un
  avoir. (Supprimer définitivement un client, dans Studio, efface aussi ses factures.)
- **Saisir un paiement ou relier un avoir à sa facture** : dans Finance ([docs/features/finance.md](features/finance.md)). L'API lit
  le résultat : `paid`, `due` et `state` de chaque facture. Dépenses, TVA et coordonnées de facturation n'y sont pas.
- **Envoyer un message ou un e-mail** à un client ou à un prospect. Un brief créé reste en rédaction, une facture en
  brouillon ; passer un brief en « attente client » ou un livrable en validation le rend visible dans l'espace du client
  (comme dans Studio), sans rien lui envoyer.
- Lire un jeton d'intégration (Meta…), un mot de passe, un jeton de lien public ou une clé serveur : aucune ressource ne
  les contient.
- Gérer l'équipe et les accès, les intégrations, les fichiers ou les réglages : uniquement dans l'app.

## 9. Sécurité, en bref

- Le jeton n'est jamais stocké : il est recalculé à partir de la clé service et d'un réglage gardé en base (version,
  nombre aléatoire tiré à chaque création ou remplacement, créateur, accès actif). Le réglage seul ne permet pas de
  fabriquer le jeton. « Remplacer » change la version et le nombre aléatoire : l'ancien jeton ne marche plus, et ne
  remarche jamais, même si le réglage est effacé puis recréé.
- Le réglage est rangé dans la table `app_settings` (clé `cockpit_api`, migration 0002) : la RLS n'y donne que la
  **lecture** aux membres de l'agence, aucune écriture ; seul le serveur l'écrit, avec la clé service, pour un
  administrateur à accès complet. Un membre qui n'a que des modules (par exemple « Réglages marketing ») ne peut donc
  ni rallumer un accès coupé, ni remettre un ancien jeton, ni effacer le réglage. Ce qu'un membre de l'agence peut y
  lire (version, nombre aléatoire, créateur) ne suffit pas à fabriquer le jeton : il faut la clé service.
- La table `marketing_settings` (que le module « Réglages marketing » peut écrire) n'est jamais lue pour le jeton : un
  réglage qui y serait resté d'une version précédente est ignoré, et les jetons de l'ancien format sont refusés. Crée
  simplement un nouveau jeton.
- Chaque écriture du réglage est conditionnelle (sur la ligne lue) : deux changements simultanés ne remettent jamais
  une ancienne version.
- Seul le créateur du jeton peut l'afficher, le copier, ou rallumer un accès coupé : un autre administrateur qui
  partirait de l'agence n'en garde pas de copie à ton nom, et ne peut pas remettre en service un jeton qu'il ne voit
  pas. Il peut seulement couper l'accès ou remplacer le jeton (qui passe alors à son nom).
- Chaque requête revérifie la signature, l'accès actif, la version, le nombre aléatoire, et que le compte du jeton
  existe, n'est pas désactivé et a toujours l'accès complet.
- La signature est vérifiée avant toute lecture en base. 120 requêtes par minute par jeton signé ; un jeton absent
  ou faux ne compte que pour l'adresse IP (30 refus par minute, puis 429), et un jeton bien signé mais révoqué compte
  aussi comme un refus pour cette adresse. Ces compteurs sont en mémoire,
  **par instance du serveur** (sur un hébergement qui lance plusieurs instances, la limite vaut pour chacune), et
  bornés : un flot de faux jetons ne peut ni les remplir ni ralentir le serveur.
- Le jeton (et la clé du lien santé) n'apparaît jamais dans les journaux d'erreurs du serveur. Une erreur inattendue (base, réseau) répond 500
  avec un message générique ; le détail ne va qu'au journal.
- Vérification hors ligne : `pnpm dlx tsx scripts/cockpit-api-selfcheck.ts`.
