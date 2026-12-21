# IconFlow — site vitrine

Le site d'IconFlow, le studio créatif des marques skincare et haircare.
Site statique construit avec [Astro](https://astro.build), CSS maison, très peu de JavaScript.

Ce qui reste à fournir avant la mise en ligne est listé dans [A-REMPLIR.md](A-REMPLIR.md).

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
| Mur de créas (ajouter, retirer ou classer une créa) | `src/config/site.ts` → `mur` + fichiers dans `public/creas/` |
| Volets « Le problème » (textes et schémas) | `src/pages/index.astro` → `probleme` |
| Volets « Ce que contient un batch » (textes et schémas) | `src/config/site.ts` → `offre.inclus` |
| Dégradés et halos verts (boutons, titres, section sombre) | `src/styles/tokens.css` → « Accent lumineux » |
| Premier écran (hero + bande « Marques clientes », arc lumineux) | `src/pages/index.astro` → styles `.premier-ecran`, `.hero` |
| Section « La méthode » de l'accueil (trois cartes illustrées) | `src/components/Methode.astro` |
| Aperçu cliquable d'IconFlow Studio (menu, vues, contenus) | `src/components/Studio.astro` |
| Reliefs au pointeur (fenêtre Studio, liseré des cartes) | script en bas de `src/layouts/Base.astro` |
| Envoi du formulaire (webhook, script PHP, destinataire) | `src/config/site.ts` → `formulaire` |
| Identité légale | `src/config/site.ts` → `legal` |
| Logos des marques clientes, équipe | `src/config/site.ts` + `public/logos-clientes/`, `public/equipe/` |
| Questions fréquentes | `src/config/faq.ts` |
| Un cas client | un fichier dans `src/content/cas/` |
| Un témoignage | un fichier dans `src/content/temoignages/` |
| Couleurs, polices, espacements | `src/styles/tokens.css` |
| Textes d'une page | le fichier de la page dans `src/pages/` |

### Ajouter un cas client

1. Copiez `src/content/cas/cas-1.md` sous le nom de la marque, par exemple `ma-marque.md`.
   Le nom du fichier donne l'adresse : `/realisations/ma-marque/`.
2. Déposez les créas dans `public/creas/ma-marque/` (vidéos mp4 compressées, images webp).
3. Remplissez les champs du fichier. Aucun code à toucher.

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
- Les particules du premier écran sont dessinées par un petit script en bas de `src/pages/index.astro`
  (nombre, vitesse, couleurs). Elles s'arrêtent dès que le hero sort de l'écran.
- La deuxième ligne du titre du hero est en vert métallique, avec un reflet qui passe toutes les 7 secondes
  (styles `.hero-texte h1 em`).
- Tout s'arrête si la personne a demandé moins d'animations dans son système.

### Premier écran

Le premier écran est sombre : de grandes nappes vertes en biais, un pli sombre et un grain fin
(`.hero-fond` dans `src/pages/index.astro`). Tant qu'on n'a pas défilé, le menu y est séparé en trois
morceaux de verre (logo, liens, bouton) ; il redevient une seule pilule au défilement (option
`enteteSombre` du gabarit, styles dans `src/layouts/Base.astro`). Le hero et la bande « Marques clientes » tiennent ensemble dans la hauteur de la fenêtre : on voit tout
sans défiler, sur ordinateur, tablette et grand téléphone. Sur un petit téléphone, le hero reste entier
et la bande commence juste dessous. La taille du titre suit la largeur et la hauteur de la fenêtre.
Si vous allongez le titre ou le texte, vérifiez que le premier écran tient toujours.

### Blocs nuit

Toutes les cartes et tous les panneaux sont sombres. La recette est dans `src/styles/base.css`
(« Bloc nuit ») : les classes `.carte`, `.panneau` et `.bloc-nuit` posent le fond sombre et la lueur
verte, et inversent les jetons de couleur à l'intérieur (`--encre` devient blanc, `--trait` un filet
clair, etc.). Un nouveau bloc : ajoutez la classe `bloc-nuit` (et `fort` pour une lueur plus marquée).
Pour un contenu qui doit rester clair à l'intérieur (un écran de téléphone), ajoutez la classe `jour`.

### Témoignages

Un fichier par témoignage dans `src/content/temoignages/`. Une vidéo YouTube : champs `youtube`
(identifiant), `poster` (image dans `public/temoignages/`), `nom`, `marque`, `etiquette`. Un avis
écrit : `citation`, `titre`, `source`, `date`, `note`, et `nom` si vous l'avez. La vidéo n'est chargée
depuis YouTube qu'au clic.

### Logos des marques

Liste `logosClientes` dans `src/config/site.ts`, fichiers dans `public/logos-clientes/`. Le fond est
sombre : il faut des logos blancs sur fond transparent (SVG ou PNG). Les proportions sont lues dans le
fichier. `echelle` grossit ou réduit un logo (1 = normal). Sur téléphone, les logos défilent.

### Aperçu d'IconFlow Studio

L'aperçu reprend l'espace client : menu, vue d'ensemble, « À valider » et le détail d'un batch. On peut
cliquer dans le menu, et « Valider le batch » montre l'état validé. Rien n'est envoyé : c'est une
démonstration. Les contenus (menu, libellés, lignes) se changent dans `src/components/Studio.astro`.
Le batch montré suit le premier palier de l'offre et les créas de la liste `mur`.

### Mur de créas

Le mur (`src/components/MurCreas.astro`) se trouve sur l'accueil et sur la page Réalisations.

- Pour ajouter une créa : déposez le fichier dans `public/creas/`, puis ajoutez une ligne dans `mur`
  (`src/config/site.ts`). Les proportions sont lues dans le fichier, les filtres se mettent à jour seuls.
- Une vidéo demande deux fichiers : le mp4 et sa première image en webp. Le mp4 ne se charge qu'à l'ouverture.
- Une vidéo peut aussi rester sur YouTube : laissez `video` vide et mettez son identifiant dans `youtube`
  (les 11 caractères après `watch?v=`), avec sa première image en webp. Le lecteur YouTube sans cookie
  n'est créé qu'à l'ouverture de la créa. Si YouTube refuse la lecture, la créa s'affiche en image avec
  un bouton « Voir la vidéo sur YouTube ». Le lecteur montre le titre YouTube de la vidéo : vérifiez-le.
  Un mp4 sur le site reste le plus sûr (pas d'interface YouTube, pas de dépendance).
- Sous 18 créas, chaque colonne reprend toutes les créas dans un ordre décalé. À partir de 18, chaque
  colonne montre des créas différentes.
- Le défilement s'arrête au survol, au clavier, hors écran et avec le bouton « Mettre en pause ».
  Si la personne a demandé moins d'animations, le mur devient une grille fixe.

### Volets

Les sections « Le problème » et « Ce que contient un batch » utilisent `src/components/Volets.astro` :
un seul volet ouvert à la fois, côte à côte sur grand écran, empilés sur mobile. Chaque volet a un nom
court (`court`), un titre, un texte, des lignes de schéma (`lignes`) et une pastille (`statut`).
Sans JavaScript, tous les volets restent ouverts.

## Arborescence

```
src/
  config/site.ts        offre, prix, boutons, liens, coordonnées (fichier unique)
  config/faq.ts         questions fréquentes
  content/cas/          un fichier par cas client
  content/temoignages/  un fichier par témoignage
  components/           Telephone, Bouton, Etiquette, Carrousel, Accordeon,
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

- Pages : Accueil, Offre, Réalisations (liste et page par cas), Comment ça marche, À propos, FAQ,
  Éligibilité, Mentions légales, Confidentialité, 404.
- SEO : titre et description par page, Open Graph, `sitemap-index.xml`, `robots.txt`,
  données structurées Organization et FAQPage.
- Aucun outil de suivi, aucun cookie, polices hébergées sur le site : pas de bandeau cookies nécessaire.
- Les animations se coupent pour les visiteurs qui ont demandé moins de mouvement.

## Autres branches

- Branche `legacy/studio` : export complet du code de studio.iconflow.fr (version ChatGPT Sites, v39 —
  commit projet 02e8804e), déposé tel quel pour référence et reprise de la logique métier.
- Schéma Supabase : voir `supabase/schema.sql` sur `legacy/studio` (structure seule, sans données).

Aucune clé privée ni donnée client dans ce dépôt.
