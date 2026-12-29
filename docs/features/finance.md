# IconFlow Finance

La comptabilité de l'agence : ventes signées, factures, paiements, dépenses, TVA. Finance est une application à part
(`/finance`), à côté de Studio et de Marketing. Elle est faite pour un comptable, qui n'ouvre qu'elle.

## Ce que fait chaque écran

| Écran | Adresse | À quoi il sert |
|---|---|---|
| Tableau de bord | `/finance` | Encaissé, facturé, à encaisser, en retard, dépenses, résultat et TVA à prévoir, par mois, trimestre ou année. La liste « À faire ». |
| Ventes signées | `/finance/ventes` | Chaque prospect signé dans Marketing : montant, facturé, encaissé, reste. On y crée ses factures, en une ou plusieurs fois. |
| Factures et devis | `/finance/factures` | Factures, devis et avoirs : préparer, émettre, corriger par un avoir, relancer. |
| Encaissements | `/finance/encaissements` | Les paiements reçus, les virements de la banque à rattacher, et les factures qui restent à encaisser. |
| Dépenses | `/finance/depenses` | Ce que l'agence paie, avec le justificatif en photo ou en PDF. |
| Clients | `/finance/clients` | Ce que chaque client a payé et ce qu'il doit, ses coordonnées de facturation. |
| TVA et exports | `/finance/exports` | La TVA de la période et les fichiers à télécharger (tableaux et justificatifs). |
| Réglages | `/finance/reglages` | Mon compte, puis une rubrique par page : Entreprise, Paiement, TVA, Numérotation, Connexions, Équipe et accès. |

**Rechercher** (`Ctrl` ou `⌘` + `K`, ou la loupe sur téléphone) trouve une page, un nom, un numéro ou un montant. « 1 200 »
trouve aussi 1 200,50 € ; « 1200,00 » ne trouve que le montant exact. Le montant TTC, le HT et le reste dû comptent.

**Paiement par lien** (Réglages › Paiement › « Par lien ») : chaque facture porte un lien (Whop, Stripe…) au lieu de l'IBAN. On le choisit
parmi ceux de Marketing › Paiements, ou on le colle. Il s'imprime sous « Payer en ligne » et le client a un bouton dans son espace. Il ne se
pose jamais tout seul d'après le montant : un lien peut être un abonnement. En base, il tient dans la note de la facture, sur sa propre ligne.

Les calculs partent des saisies : le comptable les valide. L'application ne fait ni fichier FEC, ni facture électronique agréée.

## Qui voit quoi

| Compte | Finance | Ce qu'il voit de la facturation ailleurs |
|---|---|---|
| Administrateur (accès complet) | tout | tout, avec les liens vers Finance |
| Comptable | les pages cochées à l'invitation ; jamais « Équipe et accès » | rien : il n'ouvre ni Studio ni Marketing |
| Membre de Studio à droits limités | rien | Studio › Facturation si la page est cochée, sans lien vers Finance |
| Setter, closer, media buyer | rien | rien : le bloc « Facturation » d'un prospect ne lui est jamais envoyé |
| Client | rien | ses factures émises, dans son espace |

La page, l'action et la base vérifient chacune le droit.

## Comment les trois applications se tiennent à jour

Il n'y a pas de copie ni de synchronisation à lancer : les trois applications lisent les mêmes lignes.

1. **Un prospect est signé dans Marketing.** Son client est créé dans Studio, en Onboarding, et la vente apparaît dans
   Finance › Ventes signées, « À facturer ».
2. **La facture est préparée**, dans Finance ou dans Studio. C'est la même pièce des deux côtés. Le client ne voit pas un brouillon.
3. **Elle est émise.** Elle prend son numéro définitif et apparaît dans l'espace du client.
4. **Un paiement est saisi dans Finance.** La facture passe « Payée en partie » puis « Payée » dans Finance, dans Studio et
   dans l'espace du client. Si le paiement est retiré, elle redevient à encaisser partout.

Ce qu'on en voit, pour un administrateur :

- **Marketing, fiche d'un prospect signé** : bloc « Facturation » (facturé, encaissé, à encaisser, prochaine échéance, état) et lien vers la vente.
- **Studio, fiche client** : carte « Facturation », lien vers le client et vers sa vente.
- **Studio › Facturation** : « Ouvrir dans Finance » sur chaque pièce ; sur une facture émise, « Faire un avoir dans Finance ».

Un avoir créé dans Studio n'est relié à aucune facture : rien n'est déduit. Un avoir se fait dans Finance, depuis la facture.

Envoyer une facture datée d'avant la dernière facture émise demande une confirmation, dans Studio comme dans Finance : les
numéros ne suivraient plus l'ordre des dates. On peut continuer.

**Client archivé** : ses factures et sa vente restent. **Client supprimé** pour de bon : ses factures et ses paiements
partent avec lui, et sa vente revient « À facturer », sans client. Mieux vaut archiver un client déjà facturé.

## Mise en place

Appliquer `supabase/migrations/0030_finance.sql` (voir [SETUP](../SETUP.md#iconflow-finance)). Sans elle, Studio, Marketing et l'espace
client marchent comme avant, sans lien ni bloc Finance, et Finance dit que la base n'est pas à jour. Aucune variable d'environnement à ajouter, sauf pour la banque (plus bas).

Ensuite : remplir l'émetteur dans Finance › Réglages, puis inviter le comptable depuis Finance › Réglages › Équipe et accès.

## La banque (Airwallex)

Quand un client paie par virement, l'argent arrive dans Finance tout seul. L'application relit Airwallex toutes les dix minutes,
et tout de suite avec « Actualiser ».

- **C'est certain** : la facture passe à « Payée » sans rien faire. Il faut trois choses à la fois : le libellé cite le numéro d'une
  seule facture, cette facture est encore à payer, et le montant est exactement ce qui reste dû. Jamais si ce montant est déjà saisi à
  la main sur cette facture, même il y a longtemps : Finance demande si c'est le même argent.
- **Sinon**, Finance propose la facture la plus vraisemblable, et une personne confirme. Un paiement du même montant déjà saisi à la
  main, à dix jours près, est relié au virement : il ne compte pas deux fois. Dans l'autre sens aussi, Finance pose la question.
- **Le virement dit autre chose** (il cite une facture déjà payée, un numéro inconnu, ou le client n'a rien à payer) : pas de réponse
  toute faite, une question. Finance ne conseille de créer une facture que s'il n'en existe aucune de ce montant.
- **Payé deux fois** : le virement va sur la facture citée, et le trop-perçu s'affiche « à rembourser ».
- **Défaire** : le virement redevient à rattacher, et la règle automatique n'y touche plus. Le paiement né du virement est retiré, la
  facture se rouvre ; un paiement que quelqu'un avait saisi à la main avant reste.
- **« Ce n'est pas un revenu »** : virement de toi à toi, remboursement, prêt. Il sort de la liste, et on peut revenir dessus.
- **Repris par la banque** après avoir payé une facture : Finance le signale. C'est à une personne de retirer le paiement.
  Pareil si la banque baisse le montant après coup, ou reprend un virement en devise.
- **Une autre devise que l'euro** n'est jamais convertie : saisis le paiement en euros à la main, sur sa facture.
- **Un virement illisible** est laissé de côté, et signalé pendant un mois : regarde-le dans Airwallex, puis saisis son paiement à la main.

L'argent reçu sans facture n'est pas du chiffre d'affaires : l'encaissé, la TVA et les exports ne comptent que les paiements rattachés.
Le montant d'un paiement venu d'un virement ne se modifie pas : défais-le, puis rattache-le autrement.

Le solde affiché est le solde disponible, comme dans Airwallex. Les virements et le solde se lisent avec les pages Tableau de bord et
Encaissements ; la page Factures et devis donne les virements sans le solde. Rattacher demande Encaissements ou Factures et devis.
Setters, closers, clients et membres de Studio à droits limités ne voient rien. Le libellé et le nom du payeur restent sur le virement :
ils ne sont recopiés ni dans le paiement, ni dans Studio, ni dans les exports (qui disent « Virement reçu sur Airwallex »).

### Relier Airwallex

Les mêmes étapes sont dans l'application : Réglages › **Connexions** (administrateur seulement), bouton « Relier ». On y voit aussi l'état
de la liaison et, si un relevé ne passe pas, pourquoi.

1. Appliquer `supabase/migrations/0032_finance_banque.sql`.
2. Dans Airwallex (compte Owner, Admin ou Developer) : Settings, Developer, API keys, **New scoped API key**.
3. Cocher deux permissions, et rien d'autre : **Balances : Read** et **Deposits : Read**.
4. Copier l'identifiant (Client ID) et la clé. La clé n'est montrée qu'une fois.
5. Dans le terminal du serveur, coller la commande donnée par l'application (`scripts/ajouter-airwallex.sh`) : elle demande les deux
   valeurs, les vérifie, les enregistre (`AIRWALLEX_CLIENT_ID`, `AIRWALLEX_API_KEY`) et redémarre l'application.

Le premier passage lit un an en arrière. Cette clé peut lire, jamais envoyer d'argent, et l'application ne sait faire que deux lectures.
Pour couper : supprimer la clé dans Airwallex, ou retirer les deux variables. Ce qui a déjà été lu reste.

Si la lecture échoue, Finance garde ce qu'il a et dit pourquoi : clé refusée ou mal recopiée, permission manquante, Airwallex qui ne
répond pas. S'il manque la migration ou `SUPABASE_SERVICE_ROLE_KEY`, Réglages le dit aussi.

## Whop

Quand un client paie par un lien Whop, son paiement arrive dans Finance › Encaissements › **Whop** : qui, combien, pour quel produit, et ce
que Whop a gardé. L'application relit Whop toutes les dix minutes, et tout de suite avec « Actualiser ».

- **Rien ne se rattache tout seul.** Finance propose la facture (e-mail du client, sinon son nom, sinon le montant) et une personne touche
  « Oui ». La vente devient un paiement par carte, dont la référence est son numéro Whop : c'est ce numéro qui empêche de la compter deux fois.
- **Déjà saisi à la main** : Finance propose de relier. Le numéro Whop s'ajoute à la référence, rien n'est compté en plus.
- **Remboursé** chez Whop après avoir payé une facture : Finance le signale, une personne retire le paiement. Remboursé en partie : un bouton
  ramène le paiement à ce qui reste. **Contesté** : signalé à l'accueil et sur la vente, à traiter dans Whop.
- **Tant qu'il porte son numéro Whop**, un paiement ne se modifie pas : on défait d'abord son rattachement.
- **Payé ce mois-ci, frais, ce qui te reste** : remboursements déduits, une somme par devise. Des frais inconnus restent « — ».
- **Un versement de Whop qui arrive sur Airwallex**, en euros ou en dollars, est « à ranger », jamais à facturer : ses ventes sont déjà là. Le
  nom de Whop suffit. Le même montant dans les deux semaines n'est qu'un indice : Finance pose la question, et jamais si le payeur est un client.
- **Une autre devise que l'euro** se saisit en euros à la main, comme pour un virement. Payée en euros mais gardée en dollars par Whop : c'est
  le montant en euros qui compte, celui de la facture.

Mêmes droits que la banque. « Pas un revenu » et l'interrupteur de chaque compte (Réglages › Connexions) demandent le droit Réglages.

### Relier Whop

Les étapes sont dans l'application : Réglages › **Connexions**, « Relier ». Une clé par compte, deux au plus (`WHOP_API_KEY`, `WHOP_API_KEY_2`),
avec quatre droits de lecture : `company:basic:read` (le nom du compte), `payment:basic:read` (ses ventes), `member:email:read` (reconnaître le
client) et `payout:withdrawal:read` (reconnaître les versements). Seul `payment:basic:read` est indispensable. Aucune migration. Un compte qui
ne sert pas à l'agence s'éteint dans Connexions : ses ventes sortent de Finance et du Cockpit. Pour le couper, l'éteindre, puis supprimer sa
clé dans Whop.

## Pour les développeurs

- Calculs : `src/lib/finance/calc.ts`. Règles : `rules.ts`. Aucun calcul d'argent dans une page.
- Ce que Marketing et Studio montrent de Finance : `src/lib/finance/sync-server.ts` (`saleBilling`, `financeLinks`).
- Vérifications, sans base ni réseau : `pnpm dlx tsx scripts/finance-selfcheck.ts` (calculs, et chiffres de Studio et de Finance
  identiques au centime) ; `pnpm dlx tsx scripts/finance-sync-selfcheck.ts` (les trois applications, de bout en bout).
- Banque : `airwallex.ts` lit (un jeton et deux adresses, rien d'autre), `bank-server.ts` range et lance la règle automatique,
  `bank.ts` propose (fonctions pures), `operations.ts` agit (`matchTransfer`, `linkTransfer`, `undoMatch`, `setNotIncome`, `matchCertain`). La base
  verrouille le virement et la facture : un double clic ou deux personnes ne paient jamais deux fois. Rien de ce que répond la banque
  n'est écrit dans un journal.
- `pnpm dlx tsx scripts/finance-bank-selfcheck.ts` : un faux Airwallex et les gestes sur la démo ; avec `BANK_DB_REST`, la même chose
  et la lecture de bout en bout sur une base locale.
- Whop : `whop.ts` lit (trois adresses, `GET` seulement), `whop-server.ts` garde la dernière lecture en mémoire (dix minutes, un compte en panne
  n'efface pas l'autre), `whop-bank.ts` donne aux ventes la forme des virements (fonctions pures), `whop-store.ts` rattache. Rien de Whop n'est
  en base : les paiements portent « Whop pay_… » en référence, les choix sont dans `finance_settings`, clé `whop`.
  `pnpm dlx tsx scripts/whop-selfcheck.ts` : un faux Whop, ses pannes, et les gestes sur la démo.
- Base : `supabase/tests/finance.sql` et `supabase/tests/finance-banque.sql`.
