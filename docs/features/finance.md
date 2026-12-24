# IconFlow Finance

La comptabilité de l'agence : ventes signées, factures, paiements, dépenses, TVA. Finance est une application à part
(`/finance`), à côté de Studio et de Marketing. Elle est faite pour un comptable, qui n'ouvre qu'elle.

## Ce que fait chaque écran

| Écran | Adresse | À quoi il sert |
|---|---|---|
| Tableau de bord | `/finance` | Encaissé, facturé, à encaisser, en retard, dépenses, résultat et TVA à prévoir, par mois, trimestre ou année. La liste « À faire ». |
| Ventes signées | `/finance/ventes` | Chaque prospect signé dans Marketing : montant, facturé, encaissé, reste. On y crée ses factures, en une ou plusieurs fois. |
| Factures et devis | `/finance/factures` | Factures, devis et avoirs : préparer, émettre, corriger par un avoir, relancer. |
| Encaissements | `/finance/encaissements` | Les paiements reçus, et les factures qui restent à encaisser. |
| Dépenses | `/finance/depenses` | Ce que l'agence paie, avec le justificatif en photo ou en PDF. |
| Clients | `/finance/clients` | Ce que chaque client a payé et ce qu'il doit, ses coordonnées de facturation. |
| TVA et exports | `/finance/exports` | La TVA de la période et les fichiers à télécharger (tableaux et justificatifs). |
| Équipe et accès | `/finance/equipe` | Inviter un comptable, choisir ses pages, couper son accès. |
| Réglages | `/finance/reglages` | L'en-tête des factures, la banque, la TVA, la numérotation. |

**Rechercher** (`Ctrl` ou `⌘` + `K`, ou la loupe sur téléphone) trouve une page, un nom, un numéro ou un montant. « 1 200 »
trouve aussi 1 200,50 € ; « 1200,00 » ne trouve que le montant exact. Le montant TTC, le HT et le reste dû comptent.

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
client marchent comme avant, sans lien ni bloc Finance, et Finance dit que la base n'est pas à jour. Aucune variable d'environnement à ajouter.

Ensuite : remplir l'émetteur dans Finance › Réglages, puis inviter le comptable depuis Finance › Équipe et accès.

## Pour les développeurs

- Calculs : `src/lib/finance/calc.ts`. Règles : `rules.ts`. Aucun calcul d'argent dans une page.
- Ce que Marketing et Studio montrent de Finance : `src/lib/finance/sync-server.ts` (`saleBilling`, `financeLinks`).
- Vérifications, sans base ni réseau : `pnpm dlx tsx scripts/finance-selfcheck.ts` (calculs, et chiffres de Studio et de Finance
  identiques au centime) ; `pnpm dlx tsx scripts/finance-sync-selfcheck.ts` (les trois applications, de bout en bout).
- Base : `supabase/tests/finance.sql`.
