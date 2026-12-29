# Architecture

## Principes

1. **Supabase est la source de vérité.** La RLS autorise chaque lecture et écriture ; les transitions métier passent par des RPC atomiques. L'interface ne fait jamais autorité.
2. **Compatibilité ascendante.** Les tables legacy (clients, profiles, briefs, livrables, validations, avatars, brand_dossiers, brain_entries, agency_client_management…) sont conservées à l'identique ; la v2 n'ajoute que des colonnes et des tables.
3. **Un seul contrat de données.** `src/lib/data/store.ts` décrit toutes les opérations. Deux implémentations : `SupabaseStore` (production) et `DemoStore` (mémoire, pour explorer sans backend). Les pages ne connaissent que le contrat.
4. **Server Components + Server Actions.** Les pages lisent via `getStore()` ; les mutations passent par `src/lib/actions/*` qui renvoient toujours `{ ok, data | error }` avec un message français (`humanError`).

## Arborescence

```
src/
  app/
    login/                   connexion (mot de passe, lien magique, démo)
    auth/callback, finish    retour des liens email (code PKCE ou jetons en fragment), déconnexion
    bienvenue/               première connexion : choix du mot de passe
    (studio)/studio/…        espace agence
    (portal)/app/…           espace client
    (print)/print/…          vues imprimables (factures)
  components/
    ui/                      primitives (bouton, champ, badge, carte, dialogue…)
    shared/                  statuts, graphiques, timeline, navigation mensuelle
    layout/                  shell (sidebar, topbar, palette ⌘K), navigation
  lib/
    data/                    types, contrat, implémentations, données démo
    actions/                 server actions par module
    auth/session.ts          session + garde de rôle (requireAgency / requireClient)
    supabase/                clients serveur / navigateur / proxy
  proxy.ts                   garde de routes (Next 16)
supabase/
  migrations/0001_baseline.sql   schéma legacy idempotent
  migrations/0002_studio_v2.sql  extension v2
  migrations/0003_avatars.sql    bucket public des photos de profil
  migrations/0004_team.sql       droits par module, retrait d'accès, invitations
  migrations/0005_access_rls.sql droits par module appliqués par la RLS, journal signé, dernier administrateur protégé
  legacy/                        dump prod 2026-10-30 + propositions historiques
```

## Droits par membre (espace agence)

`profiles.permissions` : `null` = accès complet (administrateur) ; sinon la liste des modules autorisés (`src/lib/permissions.ts`). La garde est appliquée quatre fois, avec la même liste :

1. navigation, badges et tableau de bord filtrés dans le shell et les pages (`allowedModules`) ;
2. `requireAgency("<module>")` dans chaque page, `getStoreFor("<module>")` dans chaque server action (studio comme portail) ;
3. **la base** : `my_has_module('<module>')` dans chaque politique RLS (0005). Lecture ouverte à tout membre pour les données de référence (clients, briefs, livrables, profils, journal) ; lecture et écriture soumises au module pour les données privées (factures, tâches, documents, fichiers et storage, messagerie, planning, performance, Brain) ; écriture toujours soumise au module ;
4. les RPC (`transition_livrable`, `agency_transition_brief`, `agency_save_client_management`) vérifient le module.

`profiles.disabled_at` : `my_role()` devient `null`, donc toute politique refuse le compte immédiatement, même avec un jeton encore valide ; la session applicative est refusée et, quand la clé service est disponible, le compte Auth est banni.

Gestion des comptes (`profiles_agency_manage` + trigger `protect_last_admin`) : module « Équipe & accès » requis ; un membre limité ne modifie que les comptes clients et les membres limités, n'ajoute que des modules qu'il possède et n'accorde jamais l'accès complet ; il reste toujours un administrateur actif. Le journal `activity_log` est signé (`actor_id = auth.uid()`) et n'est ni modifiable ni effaçable.

## Rôles et périmètres

| Rôle | Lecture | Écriture |
|---|---|---|
| `agency` (accès complet) | tout | tout |
| `agency` (limité) | données de référence + données privées de ses modules | ses modules uniquement (RLS `my_has_module()`) |
| `client` | son client, briefs non « rédaction », livrables, validations, avatars, dossier de marque, documents/fichiers partagés, factures non brouillon, messages, activité, événements non internes, métriques | décisions (RPC), choix d'avatar, dossier de marque, messages, dépôt de fichiers (`Dépôt client`) |

## Circuits métier (inchangés depuis le legacy)

- **Brief vidéo** : rédaction → contrôle Ibra (`attente_ibra`) → attente client → validé. Correction client = retour en rédaction + `script_version + 1`. Toute modification de contenu d'un brief soumis le remet en rédaction.
- **Brief statique** : rédaction → contrôle Ibra → validé (Ibra seul).
- **Livrable** : contrôle agence → attente client → validé / correction demandée → (re)proposé au client.
- Chaque décision client est tracée dans `validations` (`item_kind` script / rushs / crea).

## Design system

Tokens dans `src/app/globals.css` (Tailwind v4 `@theme`) : vert Iconflow `#5BE683`, surfaces sombres/claires, rayons 8–22 px, ombres douces, police Inter, une seule famille dans toute l'app (Studio, Marketing, portail) — seules la taille et la graisse varient. Marketing a son thème (`:root[data-app="marketing"]`, style LeadConnector). Les graphiques utilisent une palette catégorielle validée (contraste + daltonisme) par surface.

## Réglages

Un seul modèle pour toutes les applications et l'espace client : `src/components/settings`.

- Une entrée « Réglages » par application, une rubrique par page. Ordinateur : le menu des rubriques reste à gauche (`frame.tsx`,
  `menu.tsx`). Téléphone : la liste, avec la valeur actuelle de chaque rubrique, ou « À compléter ».
- Des cartes de lignes « nom · réglage » (`kit.tsx`, `fields.tsx`). Aucune phrase d'explication sous un titre ou un champ ; une info-bulle
  (`tip`) seulement pour ce qui ne se devine pas. Une marche à suivre s'ouvre dans une fenêtre (`connect.tsx`).
- « Enregistrer » n'apparaît que si quelque chose a changé (`SaveBar`). Un interrupteur s'enregistre tout de suite.
- « Mon compte » (`account.tsx`) est le même partout : photo, nom, mot de passe, thème, installation, déconnexion.

`scripts/reglages-selfcheck.ts` veille à tout cela, aux anciennes adresses et aux liens.

## Montée en charge

- Requêtes scopées et indexées (client_id, mois, statut, position).
- Rendu serveur par requête, pas d'état global ; sessions Supabase rafraîchies dans `proxy.ts`.
- Fichiers volumineux directement du navigateur vers Storage (pas de transit serveur).
- Prêt pour Vercel Edge/Node ; pas de dépendance à un processus long.
