# IconFlow — site vitrine

Le site d'IconFlow, le studio créatif des marques skincare et haircare.
Site statique construit avec [Astro](https://astro.build), CSS maison, très peu de JavaScript.

Ce qui peut encore être complété ou confirmé est listé dans [A-REMPLIR.md](A-REMPLIR.md).

## Lancer le site en local

Il faut Node.js 22.23.4 ou plus récent.

```bash
npm install
```

```bash
npm run dev
```

Le site s'ouvre sur `http://localhost:4321`. Il se recharge à chaque modification.

## Construire le site

```bash
npm run build
```

Le site prêt à mettre en ligne se trouve dans le dossier `dist/`.

```bash
npm run preview
```

Cette commande sert le dossier `dist/` en local, pour une dernière vérification.
Le formulaire s'envoie par un script PHP : il ne fonctionne qu'une fois le site chez Hostinger
(ou avec `php -S localhost:8000 -t dist`).

## Mettre en ligne sur Hostinger

1. Lancez `npm run build`.
2. Dans hPanel, ouvrez le Gestionnaire de fichiers du site, dossier `public_html`.
3. Envoyez-y **le contenu** de `dist/` (et non le dossier lui-même), fichier `.htaccess` compris.
   Ce fichier est masqué par défaut sur certains ordinateurs.
4. Ouvrez le site et envoyez une demande de test depuis la page Éligibilité.

Avec la CLI Hostinger, depuis la racine du projet :

```bash
hostinger up dist --domain iconflow.fr
```

Le fichier `.htaccess` force le HTTPS, renvoie les adresses inconnues vers la page 404 et règle le
cache des fichiers.

## Où changer quoi

| Pour changer… | Fichier |
|---|---|
| Paliers, prix, contenu de l'offre, garantie, bonus | `src/config/site.ts` |
| Textes des boutons, liens d'agenda et IconFlow Lab, e-mail, réseaux | `src/config/site.ts` |
| Section IconFlow Studio (textes, lien de connexion) | `src/config/site.ts` → `studio` |
| Pubs de la section Réalisations (ajouter, retirer ou classer) | `src/config/site.ts` → `pubs` + fichiers dans `public/creas/` |
| Menu et sous-menu « Services » | `src/config/site.ts` → `menu` |
| Page Watch my Brand (textes, prix) | `src/config/site.ts` → `watch` ; titres et visuels dans `src/pages/services/watch-my-brand.astro` |
| Volets « Le problème » (textes et schémas), page À propos | `src/pages/a-propos.astro` → `probleme` |
| Volets « Ce que contient un batch » (textes et schémas) | `src/config/site.ts` → `offre.inclus` |
| Couleurs du thème (ivoire, vert, jaune, orange) et ombre des cartes | `src/styles/tokens.css` |
| Style des cartes, boutons, étiquettes et mots en étiquette (`.marque`) | `src/styles/base.css` |
| Premier écran (hero clair : titre à étiquettes, bandeau blanc) et bande « Marques clientes » dessous | `src/pages/index.astro` → styles `.hero`, `.plateau`, `.logos` |
| « Trois temps » de la page Comment ça marche (trois cartes illustrées) | `src/components/Methode.astro` |
| Aperçu cliquable d'IconFlow Studio (menu, vues, version téléphone, couleurs `--a-…`) | `src/components/Studio.astro` |
| Reliefs au pointeur (fenêtre Studio, liseré des cartes) | script en bas de `src/layouts/Base.astro` |
| Envoi du formulaire (webhook, script PHP, destinataire) | `src/config/site.ts` → `formulaire` |
| Identité légale | `src/config/site.ts` → `legal` |
| Logos des marques clientes, équipe | `src/config/site.ts` + `public/logos-clientes/`, `public/equipe/` |
| « Ce qu'on crée pour votre marque » (accueil : trois cartes animées, visuels et vitesses) | `src/components/Creations.astro` |
| Mur de pubs qui défile et son bandeau (accueil, avant les cas clients) | `src/components/MurPubs.astro`, boucles vidéo dans `public/creas/mur/` |
| Questions fréquentes (page FAQ, accueil, pages de service) | `src/config/faq.ts` ; `accueil: true` montre la question sur l'accueil |
| Page de vente de l'app interne pour agences (`/agences/`) | `public/agences/` : page posée telle quelle, avec ses extraits vidéo et l'image qui s'affiche quand on partage le lien |
| Un cas client | un fichier dans `src/content/cas/` |
| Un témoignage | un fichier dans `src/content/temoignages/` |
| Couleurs, polices, espacements | `src/styles/tokens.css` |
| Textes d'une page | le fichier de la page dans `src/pages/` |

### Ajouter un cas client

1. Copiez `src/content/cas/modele.txt` sous le nom de la marque, par exemple `ma-marque.md`.
   Le nom du fichier donne l'adresse : `/realisations/ma-marque/`.
2. Déposez les créas dans `public/creas/ma-marque/` : images webp en 1080 × 1350, plus la même en 540 px de
   large avec `-540` à la fin du nom (`portrait.webp` et `portrait-540.webp`), et vidéos mp4 compressées.
3. Remplissez les champs du fichier. Aucun code à toucher.

Le champ `statut` affiche une étiquette (ex. « Visuels test ») et masque la partie « Résultats ». Laissez-le
vide pour une vraie cliente : la page demande alors les résultats.

Tant qu'un cas n'a pas de nom de marque, sa page n'est pas proposée aux moteurs de recherche.

### Préparer une vidéo

Les vidéos des téléphones sont muettes, en boucle et chargées seulement quand elles arrivent à l'écran.
Visez 8 à 10 secondes et moins de 400 Ko. Exemple avec ffmpeg :

```bash
ffmpeg -i source.mp4 -t 8 -an -vf "scale=360:640,fps=25" -c:v libx264 -crf 30 -movflags +faststart pub.mp4
```

Ajoutez une image d'attente (`poster`) au format webp, tirée de la première image de la vidéo.

### Le formulaire d'éligibilité

Deux modes d'envoi, réglés dans `src/config/site.ts` → `formulaire`. Ils peuvent être actifs ensemble.

- `url` : l'adresse d'un webhook (GoHighLevel, Formspree, autre). Vide = non utilisé.
- `scriptPhp` : `true` pour envoyer la demande par e-mail avec `envoi.php`, généré à la construction.
  `false` pour le désactiver.

Le formulaire contrôle les champs, demande le consentement RGPD et contient un champ piège contre
les robots. Sous 300 € par jour, il oriente vers IconFlow Lab au lieu de l'appel.

### Effets et 3D

La 3D est faite en CSS, sans bibliothèque. Le script des reliefs tient en quelques dizaines de lignes.

- Les reliefs au pointeur ne s'activent qu'avec une souris. Sur mobile, la scène reste fixe.
- La fenêtre Studio qui se redresse en entrant à l'écran et les volets utilisent les animations liées au défilement. Un navigateur qui ne les connaît pas affiche la version fixe.
- Le fondu entre les pages est géré par le navigateur, sans script.
- Le hero n'a pas de script : ses éléments se posent une fois à l'arrivée, en CSS.
- Tout s'arrête si la personne a demandé moins d'animations dans son système.

### Premier écran

Le premier écran est clair, sur le fond de la page (`.hero` dans `src/pages/index.astro`). De haut en bas :

- l'étiquette, puis le titre sur trois lignes, avec deux vignettes de pubs dans le texte et les mots
  « skincare » et « haircare » en étiquettes inclinées (verte et orange) ;
- la phrase sous le titre et les deux boutons (le principal est noir, avec une flèche verte) ;
- un bandeau blanc (`.plateau`) : le nombre de concepts par semaine, lu dans les paliers de
  `src/config/site.ts`, un portrait rond tiré d'une pub, et les trois formats livrés.

Les images viennent de `public/creas/iconflow/` : `video-creme.webp` et `static-chute.webp` pour les
vignettes, `video-hydrate.webp` pour le portrait. Pour en changer, remplacez le nom du fichier dans la page.

Le hero tient seul dans la hauteur de la fenêtre, du petit téléphone au grand écran. La bande
« Marques clientes » est juste dessous : on la découvre en défilant. La taille du titre suit la largeur
et la hauteur de la fenêtre. Si vous allongez le titre ou le texte, vérifiez que le premier écran tient toujours.

Tout en haut de chaque page, le menu est détaché en trois morceaux (logo, liens dans leur pilule,
bouton). Il se rassemble en une seule pilule dès qu'on défile, et se sépare de nouveau en revenant en
haut (styles dans `src/layouts/Base.astro`). Sans JavaScript, il reste en une seule pilule.

### Thème clair (celui du premier écran)

Tout le site reprend le style du hero : fond ivoire, cartes blanches à bord fin et ombre douce,
étiquettes en pilule noire à point vert, bouton principal noir à flèche verte, et trois couleurs
d'appoint (vert, jaune, orange).

- Cartes et panneaux : la recette est dans `src/styles/base.css` (« Blocs du site »). Les classes
  `.carte`, `.panneau` et `.bloc-nuit` posent le fond blanc. Le nom `bloc-nuit` date de l'ancien thème
  sombre : il désigne aujourd'hui un bloc clair. Un nouveau bloc : ajoutez la classe `bloc-nuit`.
- Bouton principal : noir partout. Seul le bouton du menu reste vert (classe `bouton-vert`).
- Mot en étiquette dans un titre : `<span class="marque">…</span>` (vert) ou `class="marque orange"`.
- Blocs de couleur : le palier mis en avant, la carte « Sans engagement » et la colonne IconFlow du
  comparatif sont verts ; les volets fermés sont vert, jaune ou orange.
- L'aperçu d'IconFlow Studio est clair lui aussi, avec un menu foncé, comme la vraie application.

### Témoignages

Un fichier par témoignage dans `src/content/temoignages/`. Une vidéo YouTube : champs `youtube`
(identifiant), `poster` (image dans `public/temoignages/`), `nom`, `marque`, `etiquette`. Un avis
écrit : `citation`, `titre`, `source`, `date`, `note`, et `nom` si vous l'avez. La vidéo n'est chargée
depuis YouTube qu'au clic.

### Logos des marques

Liste `logosClientes` dans `src/config/site.ts`, fichiers dans `public/logos-clientes/`. Il faut des
logos d'une seule couleur sur fond transparent (SVG ou PNG) : le site les affiche en noir sur le fond
clair, quelle que soit leur couleur d'origine. Les proportions sont lues dans le fichier. `echelle` grossit ou réduit un logo (1 = normal). Sur téléphone, les logos défilent.

### Aperçu d'IconFlow Studio

L'aperçu reprend l'espace client : menu, vue d'ensemble, « À valider » et le détail d'un batch. On peut
cliquer dans le menu, et « Valider le batch » montre l'état validé. Rien n'est envoyé : c'est une
démonstration. Les contenus (menu, libellés, lignes) se changent dans `src/components/Studio.astro`.
Le batch montré suit le premier palier de l'offre et les pubs de la liste `pubs`.

### Réalisations : les pubs

La section « Voilà à quoi ressemblent des pubs qu'on désire » (`src/components/GaleriePubs.astro`) se
trouve sur l'accueil, juste sous le premier écran, et sur la page Réalisations.

- Présentation : l'étiquette sombre et le titre à gauche, deux flèches à droite, puis une rangée de
  grandes cartes blanches qu'on fait défiler (flèches, doigt ou pavé tactile). Rien ne défile tout seul.
- Chaque carte montre le haut de la pub, son titre court (`titre`), sa catégorie, son type, son format
  et son emplacement. Format et emplacement sont déduits des proportions du fichier
  (9:16 → Stories et Reels, 4:5 et 1:1 → Fil).
- Les filtres (vidéos, statics, skincare, haircare) ne s'affichent que sur la page Réalisations
  (option `filtres` du composant).
- Pour ajouter une pub : déposez le fichier dans `public/creas/`, puis ajoutez une ligne dans `pubs`
  (`src/config/site.ts`). Sans `titre`, la carte reprend la fin de la description `alt`.
- Une vidéo demande deux fichiers : le mp4 et sa première image en webp. Le mp4 ne se charge qu'à l'ouverture.
- Une vidéo peut aussi rester sur YouTube : laissez `video` vide et mettez son identifiant dans `youtube`
  (les 11 caractères après `watch?v=`), avec sa première image en webp. Le lecteur YouTube sans cookie
  n'est créé qu'à l'ouverture de la pub. Si YouTube refuse la lecture, la pub s'affiche en image avec
  un bouton « Voir la vidéo sur YouTube ». Le lecteur montre le titre YouTube de la vidéo : vérifiez-le.
  Un mp4 sur le site reste le plus sûr (pas d'interface YouTube, pas de dépendance).

### Volets

Les sections « Le problème » et « Ce que contient un batch » utilisent `src/components/Volets.astro` :
un seul volet ouvert à la fois, côte à côte sur grand écran, empilés sur mobile. Le volet ouvert est une
carte blanche, les volets fermés sont des onglets de couleur. Chaque volet a un nom
court (`court`), un titre, un texte, des lignes de schéma (`lignes`) et une pastille (`statut`).
Sans JavaScript, tous les volets restent ouverts.

## Arborescence

```
src/
  config/site.ts        offre, prix, boutons, liens, coordonnées (fichier unique)
  config/faq.ts         questions fréquentes
  content/cas/          un fichier par cas client
  content/temoignages/  un fichier par témoignage
  components/           Telephone, Bouton, Etiquette, Accordeon, Volets,
                        Calculateur, Comparatif, Paliers, CarteCas, ARemplir…
  layouts/Base.astro    menu, pied de page, SEO, JSON-LD
  pages/                une page par fichier
  styles/               tokens.css (jetons), base.css
public/
  brand/                logo, favicon, image de partage
  creas/<marque>/       créas montrées dans les téléphones
  logos-clientes/       logos des marques clientes
  equipe/               photos de l'équipe
  robots.txt  .htaccess
```

## Ce que le site contient

- Pages : Accueil, Services (Fresh Batch et Watch my Brand), Réalisations (liste et page par marque),
  Comment ça marche, À propos, FAQ,
  Éligibilité, Mentions légales, Confidentialité, 404.
- L'accueil présente IconFlow et renvoie vers les pages. Le détail est rangé par page : tarifs, contenu du
  batch, Studio, comparatif et garantie sur Fresh Batch ; méthode sur Comment ça marche ; « Le problème »
  sur À propos.
- `/offre/` et `/services/` renvoient vers `/services/fresh-batch/` (`astro.config.mjs`).
- SEO : titre et description par page, Open Graph, `sitemap-index.xml`, `robots.txt`,
  données structurées Organization et FAQPage.
- Aucun outil de suivi, aucun cookie, polices hébergées sur le site : pas de bandeau cookies nécessaire.
- Les animations se coupent pour les visiteurs qui ont demandé moins de mouvement.

## Autres branches

- Branche `legacy/studio` : export complet du code de studio.iconflow.fr (version ChatGPT Sites, v39 —
  commit projet 02e8804e), déposé tel quel pour référence et reprise de la logique métier.
- Schéma Supabase : voir `supabase/schema.sql` sur `legacy/studio` (structure seule, sans données).

Aucune clé privée ni donnée client dans ce dépôt.
