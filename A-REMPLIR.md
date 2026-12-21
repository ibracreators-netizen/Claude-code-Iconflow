# À REMPLIR

Tout ce qui manque encore pour mettre le site en ligne. Chaque point apparaît sur le site
sous la forme d'un emplacement jaune `[À REMPLIR : …]`, pour qu'aucun ne passe inaperçu.

Rien n'a été inventé : pas de chiffre, de logo, de témoignage ni de marque cliente.

## 1. Dans `src/config/site.ts` (le fichier unique de configuration)

| Champ | À fournir | Où cela apparaît |
|---|---|---|
| `email` | Adresse e-mail de contact | Pied de page, mentions légales, confidentialité, destinataire du formulaire |
| `reseaux` | Liens des réseaux sociaux | Pied de page |
| `liens.agenda` | Lien de réservation de l'appel de 15 minutes | Page Éligibilité, après l'envoi du formulaire |
| `liens.lab` | URL IconFlow Lab | Calculateur (sous 300 €), page Offre, page Éligibilité |
| `equipe` | Photos, noms, rôles (fichiers dans `public/equipe/`) | Page À propos |
| `logo` | Logo complet, à déposer dans `public/brand/` | Menu et pied de page (aujourd'hui : pictogramme + nom en texte) |
| `legal.raisonSociale` | Raison sociale | Mentions légales, confidentialité |
| `legal.formeJuridique` | Forme juridique | Mentions légales |
| `legal.adresse` | Adresse du siège | Mentions légales, confidentialité |
| `legal.immatriculation` | SIREN ou numéro d'enregistrement | Mentions légales |
| `legal.directeurPublication` | Directeur de la publication | Mentions légales |
| `studio.lien` | Facultatif : adresse de connexion à IconFlow Studio pour vos clients (vide = aucun lien affiché) | Section IconFlow Studio, accueil et page Offre |
| `formulaire.url` | Facultatif : adresse d'un webhook (GoHighLevel, Formspree…) | Envoi du formulaire |
| `formulaire.destinataire` | Facultatif : adresse qui reçoit les demandes (sinon `email`) | Script `envoi.php` |

## 2. Dans les fichiers de contenu

| Fichier | À fournir |
|---|---|
| `src/content/cas/cas-1.md` à `cas-4.md` | 4 cas clients : nom de la marque (avec accord), résumé, contexte, angles testés, 3 indicateurs réels, résultats, 6 à 9 créas (fichiers dans `public/creas/<marque>/`) |
| `src/content/temoignages/temoignage-1.md` à `-3.md` | 3 témoignages réels, vidéo de préférence : nom, fonction, marque, photo, citation ou vidéo |
| `src/config/faq.ts` | Réponse à « Vous travaillez seulement en français ? » |
| `src/pages/confidentialite.astro` | Outils qui reçoivent les demandes (CRM, agenda en ligne) et leur pays d'hébergement ; date de mise en ligne |

## 3. À confirmer avant la mise en ligne

Ces points sont déjà en place sur le site, mais reposent sur une hypothèse.

- **Créas du hero** (`public/creas/iconflow/`) et image de partage (`public/brand/og.jpg`) : ce sont
  vos créas existantes, récupérées sur votre ancien site. Elles montrent des produits et des noms de
  marques réels. À confirmer : chaque marque est d'accord pour apparaître. Sinon, remplacez les fichiers.
- **Mentions légales** : la page indique que les publicités présentées le sont « avec l'accord des marques
  concernées ». À confirmer.
- **Hébergeur** : prérempli avec « Hostinger International Ltd, 61 Lordou Vironos Street, 6023 Larnaca,
  Chypre ». À vérifier sur votre facture Hostinger (`legal.hebergeur`).
- **Vert d'accent** : `#11AE4B`, relevé sur le pictogramme IconFlow. À ajuster dans
  `src/styles/tokens.css` si le logo définitif diffère.
- **Catégories des 4 cas vides** : 2 en skincare, 2 en haircare, pour que les filtres fonctionnent.
  À corriger quand vous remplissez les cas.
- **Durée de conservation des données** : 3 ans après le dernier contact (`legal.dureeConservation`).
- **Expéditeur des e-mails du formulaire** : `no-reply@iconflow.fr` (`formulaire.expediteur`). Cette
  adresse doit exister sur votre domaine chez Hostinger, sinon les messages risquent d'arriver en spam.
- **Adresse du site** : `https://iconflow.fr`, écrite à trois endroits : `src/config/site.ts`,
  `astro.config.mjs` et `public/robots.txt`.
- **Section IconFlow Studio** (accueil et page Offre, textes dans `studio`) : les quatre points
  (dossier de marque, angles et briefs, batchs, retours et validation) et la phrase « L'accès est compris
  dans les trois paliers » sont à confirmer. Corrigez-les s'ils ne décrivent pas ce que vos clients font
  réellement dans le Studio.
- **Aperçu d'IconFlow Studio** : l'interface est redessinée d'après votre vrai espace client (menu,
  vue d'ensemble, « À valider », détail d'un batch). Ce n'est pas une capture. Choix faits, à confirmer :
  - le nom de marque affiché est « Votre marque », pas celui d'un vrai client ;
  - les textes sont au vouvoiement (« Votre espace client », « Votre espace de création. »), alors que
    l'app dit « Ton » ;
  - l'entrée « Avatars » du menu n'est pas montrée, et le bandeau « Aperçu » réservé à l'agence non plus ;
  - le bloc « Performance » ne montre aucun chiffre, et le lien vers l'outil de visionnage n'apparaît pas ;
  - les lignes (« Batch du vendredi », « Scripts de la semaine prochaine », l'échange sur le Concept 03,
    l'historique des décisions) sont des exemples. À relire.
- **Premier écran de l'accueil** : il est sombre (fond nuit, lumière verte), sans téléphone ni vidéo, avec
  les marques clientes en bas du même écran. Le brief demandait un fond clair et une seule section
  sombre : ce choix suit vos retours. Sous les boutons, trois points : « Livré chaque vendredi »,
  « Sans engagement », « Dès 300 € par jour de budget pub ». À relire.
- **Logos des marques** (`logosClientes`, fichiers dans `public/logos-clientes/`) : Doux Cachemire,
  Afrikaan Locks, Kōya Paris et Dry Monday, sous le titre « Elles ont travaillé avec IconFlow ».
  - À confirmer : chaque marque est d'accord pour apparaître sur le site.
  - Les logos sont passés en blanc pour le fond sombre (l'or d'Afrikaan Locks et la goutte turquoise de
    Dry Monday ne sont donc plus en couleur). À confirmer avec les marques si besoin.
  - Le fichier d'Afrikaan Locks est petit (170 px de large) : il peut paraître un peu flou sur un écran
    très net. Un fichier SVG ou plus grand réglerait ça.
- **Section « La méthode » de l'accueil** (`src/components/Methode.astro`) : les trois schémas (« Votre
  compte Meta » avec Gagnante / S'essouffle / À remplacer, « Batch du vendredi », « Une recette,
  réutilisée ») illustrent le texte, sans chiffre. Le titre est « Trois temps. Chaque semaine. ». À relire.
- **Accent lumineux** : les dégradés et halos verts (boutons, mots en italique des titres, section
  Garantie) sont réglés dans `src/styles/tokens.css`, sous « Accent lumineux ».
- **Mur de créas** (accueil et page Réalisations, liste `mur`) : il montre les 7 créas déjà présentes
  sur le site, répétées dans chaque colonne. L'effet est complet à partir de 18 créas environ. Même
  réserve que pour le hero : chaque marque visible doit être d'accord.
- **Schémas des volets « Le problème »** (`probleme` dans `src/pages/index.astro`) : les lignes
  (« Votre pub gagnante », « Rien en attente », « Coût par achat : en hausse »…) illustrent le texte,
  sans chiffre. À relire.
- **Schémas des volets « Ce que contient un batch »** (`offre.inclus`) : les lignes reprennent vos
  textes. À confirmer : « 9:16 : Stories et Reels », « 4:5 : Fil », « 1:1 : Carré », et « Supports : sans limite ».
- **Volets sombres** : le brief demandait une seule section sombre. Les volets ajoutent des panneaux
  sombres sur fond clair, à votre demande.
- **Titres réécrits** : « Vos pubs s'essoufflent. Plus vite que vous ne les remplacez. » et
  « Ce que contient un batch. Tout est prêt à publier. », avec la question « Avez-vous assez de
  nouvelles créas pour tenir le rythme ? ».
- **Seuils du calculateur** : 500 € par jour tombe dans Batch 600, 800 € dans Batch 1000.

## 4. Informations vues sur votre ancien site (non reprises sans votre accord)

Relevées sur icon-flow.fr. Si elles sont toujours exactes, il suffit de les recopier dans
`src/config/site.ts`.

- E-mail : contact@iconflow.fr
- Instagram : https://www.instagram.com/icon_flow.fr/
- Entité : Icon Flow LLC, Wyoming, n° 2026-002051366, 1309 Coffeen Avenue STE 1200, Sheridan, WY 82801
- Directeur de la publication : Ibrahima Gassama

L'ancien lien de prise de rendez-vous ouvrait un appel de 30 minutes. Il n'a pas été repris : le
nouveau parcours annonce un appel de 15 minutes.

## 5. Retrouver tous les emplacements

```bash
grep -rn "À REMPLIR" src
```
