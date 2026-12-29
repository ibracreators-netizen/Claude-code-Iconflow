# IconFlow Cockpit

Une seule page, `/cockpit`, qui relie l'agence, la santé et l'argent personnel : de la publicité jusqu'à la fortune. Chaque chiffre porte un pourcentage, une couleur et une phrase. C'est un outil **personnel** : il contient ta santé et ton argent.

## Les couleurs

| Couleur | Pourcentage | Ce que ça veut dire |
|---|---|---|
| Vert | 67 % et plus | ça tient |
| Orange | de 34 à 66 % | à surveiller |
| Rouge | 33 % et moins | ça freine le reste |

Le pourcentage compare le chiffre à **ton objectif** si tu en as choisi un, sinon à un **repère** reconnu quand il existe (7 heures de sommeil, 7 000 pas par jour, 6 mois de dépenses de côté…), sinon à **ta normale** : la moyenne des trois périodes précédentes. Faire comme d'habitude, à moins de 5 % près, vaut 67 %, juste au vert. Un taux calculé sur moins de cinq cas s'affiche sans pourcentage : c'est trop peu pour juger.

**Le score** réunit trois piliers : Santé, Business, Argent perso. Il en faut deux. Il vaut la moyenne des piliers, tirée vers le plus bas des trois : c'est une chaîne, elle vaut ce que vaut son maillon le plus faible. **Le maillon à regarder** est le chiffre d'agence le plus bas ; quand c'est calculable, la page dit ce que son retour à ta normale rapporterait (ou ton objectif, si tu fais déjà mieux que d'habitude), sur tes propres chiffres. Une seule vente ou un seul rendez-vous d'écart n'est jamais montré comme un maillon. **Ce qui va ensemble** compare tes semaines de santé à tes semaines d'agence, à partir de huit semaines communes. Rien ne s'affiche tant que le hasard, ou deux courbes qui montent en même temps, suffiraient à l'expliquer. C'est un lien, pas une preuve.

**La frise** sous les anneaux donne les quatre étapes en un coup d'œil : Attirer, Vendre, Encaisser, Pour toi. Un toucher descend à l'étape.

**Arrêter ne met pas au vert.** Plus de leads, de ventes ni d'encaissements : l'agence compte pour 0 %. Santé plus notée : la dernière moyenne reste deux semaines, datée ; ensuite la note ne passe plus au vert sans elle.

**Des périodes comparables.** Les leads, rendez-vous et ventes se lisent à l'heure près, comme Marketing › KPI. L'argent se lit du même jour au même jour, d'un mois à l'autre : ce qui tombe le 1er y est toujours une fois. Les vues, la pub et les pas s'arrêtent hier, la journée en cours n'étant pas finie. Les périodes d'avant sont lues telles qu'elles étaient à leur dernier jour : le mois en cours n'est pas jugé sur des ventes qui n'ont pas encore eu le temps de se signer.

Le Cockpit ne donne ni conseil médical ni conseil d'investissement.

## Les chiffres

La chaîne se lit sur 7, 30 ou 90 jours. La santé, toujours sur 7 jours. Une valeur inconnue s'affiche « — », avec le geste qui la fait apparaître : jamais 0.

| Étape | Chiffre | Comment il est compté |
|---|---|---|
| Attirer | Vues Instagram | vues de la période, tous les comptes suivis |
| | Abonnés Instagram | dernier relevé de chaque compte (information, sans note) |
| | Budget pub | dépense publicitaire (information, sans note) |
| | Leads | prospects arrivés dans Marketing |
| | Coût par lead | budget pub ÷ tous les leads arrivés depuis le premier jour de dépense connu ; jugé à partir de 7 jours |
| Vendre | Prise de rendez-vous | leads qui ont un rendez-vous ÷ leads |
| | Présence | présents ÷ rendez-vous passés dont le résultat est noté |
| | Closing | ventes ÷ rendez-vous tenus |
| | Signé HT | montant des ventes, à la date de signature |
| Encaisser | Encaissé HT | paiements reçus, hors taxes |
| | Payé à l'heure | sur ce qui a été payé depuis un mois et ce qui reste dû, la part qui n'est pas en retard |
| | Marge | ce qui reste de l'encaissé une fois les dépenses payées |
| | Trésorerie | solde de l'agence (compte relié et comptes saisis) ÷ dépenses d'un mois moyen (mois complets seulement) |
| Pour toi | Versé pour toi | ce que tu as noté comme arrivé sur ton compte perso |
| | Fortune gagnée | évolution de ta fortune, sur les comptes déjà suivis au début ; une dette ajoutée en route suspend le calcul (un prêt reçu n'est pas un gain) |
| | Mois de liberté | argent disponible ÷ ce que tu dépenses par mois |
| | Fortune nette | ce que tu possèdes moins tes dettes, sans le compte de l'agence |
| Santé | Sommeil, récupération, variabilité cardiaque, cœur au repos, énergie | moyenne des jours notés |
| | Activité | minutes additionnées sur 7 jours, repère 150 (OMS) |
| | Pas | moyenne des 7 dernières journées **entières** (aujourd'hui n'est pas fini : il compte demain), repère 7 000 ([The Lancet Public Health, 2025](https://pubmed.ncbi.nlm.nih.gov/40713949/)) |

Un même effort ne compte qu'une fois dans le score : l'activité si elle est mesurée, sinon les pas ; la récupération, sinon la variabilité cardiaque et le cœur au repos. Les autres restent affichés. Ce que seule une montre mesure (récupération, variabilité cardiaque, cœur au repos, activité) n'apparaît que s'il en arrive un jour.

Les chiffres d'agence viennent de Marketing et de Finance, avec les mêmes calculs : le Cockpit ne recopie rien. La règle complète de chaque chiffre est dans son info-bulle, et dans `src/lib/cockpit/catalogue.ts`.

## Le compte de l'agence relié (Airwallex)

Relié dans Finance › Réglages › Connexions, il se lit tout seul. Sans lui, rien ne change dans le Cockpit.

- **La trésorerie** : le solde relié du jour (le dernier lu) plus les comptes « Compte de l'agence » saisis à la main. Un compte saisi dont le nom dit Airwallex (« Airwalex », « Air Wallex »…) est le même argent : il n'est plus compté dès le premier relevé, et Mon argent le dit. Avant ce premier relevé, c'est lui qui sert ; sans lui, le passé reste « — » et **rien n'est comparé** à une période qui n'était pas relevée.
- **Pas de dépense notée dans Finance** : le nombre de mois reste inconnu, le solde se voit.
- **De l'argent reçu sans facture n'est pas du chiffre d'affaires.** Il ne s'ajoute ni à l'encaissé, ni à la marge, ni à la note. L'étape « Encaisser » le signale et mène à Finance › Encaissements.
- **L'argent que l'agence se verse à elle-même** (reconnu à l'émetteur, à l'équipe, ou tiré d'un autre compte à elle) n'est jamais réclamé comme une facture : il est « à ranger ».
- **Une ligne dans « Encaisser »** seulement si elle apprend quelque chose : un virement attend un geste (facture, montant en euros, rangement), la banque en a repris un ou baissé son montant, le relevé date d'avant-hier ou plus, ou la trésorerie ne se calcule pas encore.
- **Mon argent** : en tête des comptes de l'agence, avec l'heure du relevé. Il ne se modifie pas. Une autre devise s'affiche à côté, jamais convertie.
- **Une panne du relevé** se lit dans la ligne « Finance » des sources et dans Connexions. Le dernier solde connu reste. Si la base de la banque ne se lit pas du tout, la trésorerie reste « — » : jamais un total à moitié.
- À l'ouverture du Cockpit, la banque se relit en arrière-plan si son relevé a plus de dix minutes.

## Whop

Relié dans Finance › Réglages › Connexions. Une ligne « Whop ce mois-ci » reste sous « Encaissé » : ce que les clients ont payé, remboursements déduits, et une phrase (ce qui attend sa facture, un remboursement à corriger, un client qui conteste, sinon ce qui te reste une fois les frais déduits). Elle mène à Finance › Encaissements › Whop.

- **Un paiement sans facture n'est pas du chiffre d'affaires** : comme pour un virement, « Encaissé » ne compte que ce qui est rattaché.
- **Des totaux seulement** : ni nom de client, ni e-mail, ni produit, dans la page comme dans l'API.
- **Une panne de Whop** se lit dans la ligne « Finance » des sources et dans Connexions. Les derniers chiffres lus restent.

## Qui voit quoi

- Seul un **administrateur à accès complet** entre dans le Cockpit, et chacun a **le sien**. Un autre administrateur ne voit ni ta santé ni ton argent : c'est la base qui le garantit, pas seulement l'écran.
- **Ton second compte** : dans Cockpit › Connexions, tu peux ouvrir ton cockpit à un autre compte administrateur. Il doit l'accepter depuis ce compte, l'adresse du propriétaire sous les yeux ; ensuite les deux regardent et remplissent le même, et un bandeau le rappelle sur chaque page de l'invité. Chacun peut couper le lien. Il tombe aussi dès que l'un des deux perd l'accès complet ou est désactivé, et ne revient pas tout seul. La clé du lien santé ne se crée que depuis le compte propriétaire.
- **Claude** (jeton de Studio › Paramètres) lit les chiffres de l'agence. Il ne lit ta santé et ton argent personnel que si tu allumes le réglage dans Cockpit › Connexions. Il est éteint au départ. Il peut écrire dans tous les cas.
- **L'iPhone** (lien santé) écrit des mesures de santé, et ne lit rien.

## Remplir le Cockpit

- **Le point du matin** : la nuit et l'énergie, en deux touchers. Hier et avant-hier se rattrapent. L'activité n'est demandée que si les pas n'arrivent pas tout seuls.
- **Mes soldes** : tous les comptes d'un coup, une fois par mois suffit. Une dette s'écrit en positif.
- **Une valeur que tu saisis n'est jamais remplacée** par une source automatique. Pour laisser la source reprendre la main, efface ta valeur.
- Une seule valeur par jour, et par compte pour Instagram et la publicité. « iconflow », « @IconFlow » et le lien du profil sont le même compte.
- **Pub arrêtée** : le cockpit le dit (« plus rien depuis l'arrêt de ta pub, le 2 mars ») seulement si chaque jour après le dernier euro est connu, à zéro, jusqu'à avant-hier au moins. Un relevé coupé n'est jamais présenté comme une pub arrêtée. Pour l'enregistrer, note les jours à 0 €.
- **Appels sans résultat** : tant que la plupart des rendez-vous passés n'ont pas de résultat, la phrase « Pour 10 leads… » ne compte pas de présents.

## Les connexions

| Source | Comment | État |
|---|---|---|
| Marketing, Finance, publicité reliée à Marketing | lues en direct | en place |
| Apple Santé (iPhone, montre et apps qui y écrivent) | lien santé, ci-dessous | en place |
| Instagram, publicité, soldes | Claude les lit chez eux et les note ici ([API.md](../API.md)), ou à la main | en place |
| Airwallex | clé en lecture seule, guide dans Finance › Réglages › Connexions | en place |
| Whop | clé en lecture seule, guide dans Finance › Réglages › Connexions | en place |
| Meta en direct | demande une application à créer chez Meta | pas encore |

### Lien santé

L'écran Cockpit › Connexions donne les étapes une par une, avec des boutons « Copier ». En résumé :

1. **Créer ma clé**. Elle s'affiche une seule fois. En créer une autre coupe la première.
2. Sur l'iPhone, une des deux façons. L'adresse est `https://<ton-app>/api/cockpit/sante`, l'en-tête `Authorization` = `Bearer <ta clé>` (`x-cle` = ta clé marche aussi).

**Le piège : un iPhone verrouillé ne donne pas accès à Santé.** Un envoi réglé « à 7 h » échoue si l'écran est éteint. Fais-le partir quand tu ouvres une app, chaque matin : Raccourcis › Automatisation › App › « est ouverte » › exécuter immédiatement.

**Sans montre**, l'iPhone n'envoie que tes pas : un seul champ `pas` dans le Raccourci, environ 5 minutes. Le sommeil se note dans le point du matin, que l'écran Connexions apprend à ouvrir tout seul au réveil. Les autres mesures sont repliées sous « Si tu portes une montre un jour ».

**Un Raccourci iPhone** (gratuit). Pour chaque mesure : « Rechercher des échantillons de santé » sur les 2 derniers jours, « Répéter avec chaque élément » avec un Texte, puis « Combiner le texte » par nouvelles lignes. À la fin, « Obtenir le contenu de l'URL », méthode POST, corps JSON : un champ par mesure, une ligne par relevé.

```json
{
  "sommeil": "2026-12-24T23:40:00+01:00 | 2026-12-25T01:10:00+01:00 | Sommeil lent\n2026-12-25T01:10:00+01:00 | 2026-12-25T01:18:00+01:00 | Éveil",
  "vfc": "2026-12-25T03:12:00+01:00 | 52 ms",
  "fc_repos": "2026-12-25T06:00:00+01:00 | 54",
  "activite": "2026-12-25T00:00:00+01:00 | 32 min",
  "pas": "2026-12-25T00:00:00+01:00 | 6 240"
}
```

- Sommeil : `début | fin | phase`. Tout compte comme du sommeil, sauf l'éveil et « au lit ». Phases lues en français, en anglais, ou par leur code (0 au lit, 2 éveil, 1, 3, 4 et 5 sommeil). Seulement du « au lit » : rien n'est noté, et la réponse le dit.
- Les autres : `début | valeur`. L'unité peut suivre le nombre. Minutes d'exercice et pas se **regroupent par jour** dans le Raccourci, sinon l'iPhone et la montre comptent deux fois ; plus de 24 lignes pour un même jour sont refusées avec cette explication.
- Dates au format ISO 8601, avec l'heure. « 25 déc. 2026 à 00:12 » et « 25/12/2026 00:12 » passent aussi.
- Une ligne illisible est laissée de côté et comptée dans la réponse. Un envoi dont tous les champs sont vides est refusé : l'iPhone était verrouillé, ou le Raccourci n'a pas l'accès à Santé.

**L'app « Health Auto Export »** (3 minutes ; l'envoi automatique est payant) : nouvelle automatisation, type **REST API**, format **JSON**, **Health Metrics**. Mesures à choisir : *Sleep Analysis*, *Heart Rate Variability*, *Resting Heart Rate*, *Apple Exercise Time*, *Step Count*. Réglages : **Summarize Data allumé**, regroupement **par jour**, période **Previous 7 Days**. Évite *Since Last Sync* (la journée arriverait par petits bouts) et *Batch Requests*.

**Le format simple**, pour tout autre outil :

```json
{ "jour": "2026-12-25", "sommeil": 7.4, "vfc": 52 }
```

Clés acceptées : `sommeil` (heures), `recuperation` (%), `vfc` (ms), `fc_repos` (battements par minute), `activite` (minutes), `pas`, `energie` (1 à 5). Une liste d'objets marche aussi. `jour` absent : aujourd'hui.

L'état du lien se lit dans Connexions : dernier envoi reçu et ce qu'il contenait (sans les valeurs), ou dernier envoi refusé et pourquoi.

**Ce que fait la lecture**, dans tous les formats (pour Health Auto Export, selon la documentation de l'éditeur (relevée le 25 décembre 2026 : [forme générale et dates](https://help.healthyapps.dev/en/health-auto-export/export-format/), [mesures et sommeil](https://help.healthyapps.dev/en/health-auto-export/export-format/health-metrics), [envoi REST](https://help.healthyapps.dev/en/health-auto-export/automations/rest-api) ; le [wiki GitHub](https://github.com/Lybron/health-auto-export/wiki/API-Export---JSON-Format) y renvoie)) :

- le jour est celui du lieu où tu es, tel que l'iPhone l'écrit (`2026-12-25 00:00:00 +0400` est le 25) ; une nuit compte pour **le jour du réveil** ;
- les unités annoncées sont converties (heures, minutes, secondes) ; les calories (kcal) et le reste sont ignorés ;
- plusieurs lignes par jour : pas et activité s'additionnent, cœur et VFC font la moyenne ; deux appareils qui mesurent la même nuit ou les mêmes pas ne comptent pas deux fois ;
- un envoi partiel ne fait jamais baisser le total d'un jour ; renvoyer la même chose ne crée pas de doublon ; avec le Raccourci, la moyenne d'avant-hier (journée coupée au milieu) comble un vide sans remplacer ce qui est noté ;
- une valeur impossible (48 h de sommeil) ou un jour à venir est laissé de côté.

**Sécurité** : la clé est aléatoire (32 octets) et seule son empreinte est gardée. Elle ne va jamais dans l'adresse. 256 Ko par envoi, 30 envois par minute et par clé, 60 par adresse ; compteurs en mémoire, par instance du serveur. Les réponses ne disent rien de ce qui est déjà enregistré ; le journal ne reçoit ni clé ni mesure. Un compte qui n'est plus administrateur n'a plus de lien santé.

## Pour les développeurs

- Base : migration `0031_cockpit.sql` (voir [SETUP.md](../SETUP.md)). Sans elle, le Cockpit garde les chiffres de l'agence et dit que la base n'est pas à jour ; le reste de l'application n'est pas touché.
- `src/lib/cockpit/` : `load.ts` (lecture de l'écran), `load-core.ts` (sources isolées, partagées avec l'API), `store.ts` et ses deux réalisations, `operations.ts` (les gestes), `schemas.ts` (saisie), `health*.ts` (lien santé), `engine.ts` (calcul), `bank.ts` (compte relié : caisse d'un jour, phrases). Le Cockpit reçoit les soldes et un résumé (`BankFacts`), jamais les virements.
- La clé service passe outre les règles de la base : `SupabaseCockpit` met donc le propriétaire dans chaque requête.
- En démo (sans base), six mois de données **inventées**, étiquetées « (exemple) ». Elles sont propres au Cockpit : les démos de Marketing et de Finance ne changent pas.
- `cockpit_connections.account`, pour la santé, garde ce que contenait le dernier envoi reçu (« sommeil, pas »), jamais une valeur.
- Un seul gardien : `requireCockpit()` (`session.ts`), pour chaque page et le cadre ; `getCockpitStore()` pour les actions.
- Vérifications : `scripts/cockpit-selfcheck.ts` (calcul et phrases), `scripts/cockpit-data-selfcheck.ts` (hors ligne), `scripts/cockpit-db-check.ts` (base locale avec PostgREST), `supabase/tests/cockpit.sql` (droits).
