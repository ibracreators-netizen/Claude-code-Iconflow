# À REMPLIR

Plus aucun emplacement `[À REMPLIR]` n'est visible sur le site. Quand une information manque, le site
affiche un texte neutre ou masque la partie concernée. Voici ce que vous pouvez encore compléter.

Rien n'a été inventé : pas de chiffre, de logo, de témoignage ni de marque cliente. Les témoignages
affichés sont repris mot pour mot de icon-flow.fr (voir « À confirmer »).

## 1. Dans `src/config/site.ts` (le fichier unique de configuration)

| Champ | À fournir | En attendant, le site affiche |
|---|---|---|
| `watch` | Watch my Brand : ce que fait le service (une phrase), trois points, prix, engagement | Une page courte : « Écrivez-nous : on vous le présente et on vous donne son tarif. » |
| `liens.agenda` | Lien de réservation de l'appel de 15 minutes | « On vous écrit pour fixer un appel de 15 minutes. » |
| `liens.lab` | URL IconFlow Lab | Un bouton « Nous écrire pour le rejoindre » (e-mail) |
| `equipe` | Photos, noms, rôles (fichiers dans `public/equipe/`) | La section « L'équipe » est masquée |
| `legal.outils` | Outils qui reçoivent les demandes (CRM, agenda en ligne) et leur pays d'hébergement | Seul l'hébergeur est cité dans la politique de confidentialité |
| `logo` | Logo complet, à déposer dans `public/brand/` | Pictogramme + nom en texte |
| `studio.lien` | Facultatif : adresse de connexion à IconFlow Studio pour vos clients (vide = aucun lien affiché) | Section IconFlow Studio, page Fresh Batch |
| `formulaire.url` | Facultatif : adresse d'un webhook (GoHighLevel, Formspree…) | Envoi du formulaire |
| `formulaire.destinataire` | Facultatif : adresse qui reçoit les demandes (sinon `email`) | Script `envoi.php` |

## 2. Dans les fichiers de contenu

| Fichier | À fournir |
|---|---|
| `src/content/cas/` | abd beauty, SilkHair et Bazik sont en place avec l'étiquette « Visuels test ». Si l'une devient cliente : effacer `statut`, puis ajouter ses résultats réels |
| `src/content/temoignages/avis-1.md` à `-4.md` | Facultatif : le nom de chaque auteur (champ `nom`), absent des captures Trustpilot |
| `src/config/faq.ts` | Réponse à « Vous travaillez seulement en français ? » (question masquée tant qu'elle est vide) |

## 3. À confirmer avant la mise en ligne

Ces points sont déjà en place sur le site, mais reposent sur une hypothèse.

- **Créas du hero** (`public/creas/iconflow/`) et image de partage (`public/brand/og.jpg`) : ce sont
  vos créas existantes, récupérées sur votre ancien site. Elles montrent des produits et des noms de
  marques réels. À confirmer : chaque marque est d'accord pour apparaître. Sinon, remplacez les fichiers.
- **Mentions légales** : société, adresse, numéro et directeur de la publication sont repris de votre ancien
  site. À confirmer. La phrase sur « l'accord des marques » est retirée tant que vous ne l'avez pas confirmée.
- **Formulaire d'éligibilité** : `envoi.php` a besoin d'un hébergement avec PHP. Sans lui, ou en cas de panne,
  le visiteur peut envoyer sa demande par e-mail, déjà rédigée. Pour recevoir les demandes directement :
  hébergement avec PHP, ou `formulaire.url` (webhook).
- **Hébergeur** : prérempli avec « Hostinger International Ltd, 61 Lordou Vironos Street, 6023 Larnaca,
  Chypre ». À vérifier sur votre facture Hostinger (`legal.hebergeur`).
- **Vert d'accent** : `#11AE4B`, relevé sur le pictogramme IconFlow. À ajuster dans
  `src/styles/tokens.css` si le logo définitif diffère.
- **Cas clients : abd beauty, SilkHair, Bazik** (visuels de votre dossier Drive). Vos dossiers s'appellent
  « visuels test collab » : chaque marque porte donc l'étiquette « Visuels test », sans chiffre ni résultat.
  - À confirmer : ces marques sont-elles clientes, et sont-elles d'accord pour apparaître ?
  - Les résumés et les noms des mises en scène sont de moi, d'après les images. À relire.
  - Les quatre cas vides ont été retirés.
- **Services** : la page Offre devient Fresh Batch, dans un menu « Services » avec Watch my Brand. Tant que
  `watch.accroche` est vide, la page Watch my Brand n'est pas proposée aux moteurs de recherche. Son bouton
  « Nous écrire » ouvre un e-mail.
- **Accueil allégé** : à votre demande (« un vrai site web, pas une landing page »), le détail est passé sur
  les pages. La FAQ courte et le calculateur ne sont plus sur l'accueil.
- **Durée de conservation des données** : 3 ans après le dernier contact (`legal.dureeConservation`).
- **Expéditeur des e-mails du formulaire** : `no-reply@iconflow.fr` (`formulaire.expediteur`). Cette
  adresse doit exister sur votre domaine chez Hostinger, sinon les messages risquent d'arriver en spam.
- **Adresse du site** : `https://iconflow.fr`, écrite à trois endroits : `src/config/site.ts`,
  `astro.config.mjs` et `public/robots.txt`.
- **Section IconFlow Studio** (accueil et page Fresh Batch, textes dans `studio`) : les quatre points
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
- **Témoignages** : iconflow.fr n'a pas pu être lu d'ici (le site répond par une page de vérification).
  Les témoignages viennent donc de votre autre site, icon-flow.fr :
  - 4 vidéos de la chaîne YouTube IconFlow (Baal R · Aimables, Arthur, Hugo · Curmelis, Hafid · Woxie),
    avec les étiquettes affichées là-bas (UGC, Scale, Performance, Skincare DTC). Leur contenu n'a pas
    été visionné : à vérifier qu'aucune ne promet un résultat chiffré. La vidéo n'est chargée depuis
    YouTube qu'après un clic ; la page Confidentialité le précise.
  - 4 avis écrits, recopiés mot pour mot des captures Trustpilot (27, 26, 26 et 24 mai 2025). Les
    captures ne montrent pas de nom : ils sont signés « Avis publié sur Trustpilot » et leur date.
  - Deux avis de ces captures ne sont pas repris : celui du 24 mai 2025 qui parle de « gérer mes pubs »
    (le site dit qu'IconFlow ne gère pas les campagnes) et le long avis du 27 mai 2025. À ajouter si
    vous le souhaitez.
  - Le titre de la section est devenu « Ce qu'en disent nos clients. »
  Choix validé par vous le 21 décembre 2026. Reste à confirmer : l'accord des personnes filmées.
- **Pubs de la section Réalisations** : iconflow.fr n'a toujours pas pu être lu d'ici (page de vérification). Les créas
  viennent donc du portfolio d'icon-flow.fr (21 créas). La section en montre 14 :
  - les 3 vidéos et les 4 statics déjà en place ;
  - 7 vidéos ajoutées, lues depuis votre chaîne YouTube à l'ouverture de la créa (crème et sérum à
    l'oliban, 3 vidéos sérum face caméra, soin pour boucles en magasin, duo autour d'un soin du teint).
    Le lecteur YouTube affiche le titre de la vidéo et le nom de la chaîne : titres actuels « Crème
    Oliban », « Serum Oliban », « 002 », « 003 », « 004 », « 01 UGC », « 02 Ophélie Melissa Bertin ».
    À renommer sur YouTube si vous voulez autre chose à l'écran.
  - La vidéo du duo (soin du teint) est classée en skincare : à confirmer.
  - Non reprises, à ajouter si vous le souhaitez : la routine au toner (YouTube répond « vidéo
    indisponible » dans le lecteur), la vidéo dont le titre YouTube contient un terme que le site
    n'emploie pas, et les créas hors skincare et haircare (blanchiment des dents ×3, histoires
    personnalisées pour enfants ×2, complément alimentaire, vêtement gainant, costume rouge, la vidéo
    sur IconFlow, la vidéo avec la tasse).
  - **Statics** : vous en comptez 8, je n'en ai trouvé que 4 en skincare et haircare sur icon-flow.fr.
    Les 4 autres sont à m'envoyer (fichiers ou dossier partagé).
  - Plus sûr que YouTube : m'envoyer les mp4 d'origine. Ils seraient hébergés sur le site, comme les
    3 premières vidéos, sans interface YouTube.
- **Tout le site dans le thème du hero** : à votre demande, les blocs sombres sont remplacés par des
  cartes blanches sur fond ivoire, avec étiquettes noires, boutons noirs à flèche verte et les trois
  couleurs du hero (vert, jaune, orange). Choix faits, à confirmer :
  - le bouton du menu reste vert, pour qu'il se voie à côté des liens ;
  - le palier mis en avant, la carte « Sans engagement » et l'appel « 300 € par jour » portent le vert ;
  - les volets fermés sont vert, jaune, orange ;
  - l'aperçu d'IconFlow Studio est en mode clair, d'après vos deux captures (ordinateur et téléphone). Vos
    captures montrent l'espace agence : j'en ai repris le style, avec le contenu de l'espace client ;
  - les vignettes des témoignages vidéo restent noires tant qu'il n'y a pas d'image de la vidéo.
- **Menu détaché en haut de page** : à votre demande, le menu est séparé en trois (logo, liens, bouton)
  tant qu'on n'a pas défilé, puis il se rassemble. Je l'ai appliqué à toutes les pages, pas seulement à
  l'accueil, pour que le menu se comporte partout pareil.
- **Premier écran de l'accueil** : il suit la maquette que vous avez retenue (fond clair, gros titre avec
  « skincare » et « haircare » en étiquettes, bandeau blanc avec un portrait rond).
  - La phrase sous le titre est la vôtre : « Ne manquez plus jamais de créatives pour votre compte Meta. »
    J'ai seulement ajouté le point final.
  - Le jaune et l'orange s'ajoutent au vert dans ce hero. Le brief demandait un seul accent : ce choix
    suit vos références.
  - Le bouton principal est noir avec une flèche verte, dans le hero comme sur tout le site.
  - Chiffres du bandeau : « 5 à 14 nouveaux concepts par semaine » vient de vos trois batchs,
    « 3 formats » de votre offre. Aucun chiffre inventé.
  - La mention « Dès 300 € par jour de budget pub » n'est plus dans le hero. Elle reste dans l'offre.
  - Le visage du portrait et les deux vignettes viennent de vos pubs : même réserve d'accord que pour
    les créas.
- **Logos des marques** (`logosClientes`, fichiers dans `public/logos-clientes/`) : Doux Cachemire,
  Afrikaan Locks, Kōya Paris et Dry Monday, sous le titre « Elles ont travaillé avec IconFlow ».
  - À confirmer : chaque marque est d'accord pour apparaître sur le site.
  - Ils n'apparaissent plus sur le premier écran : la bande est juste dessous, on la voit en défilant.
  - Les logos sont affichés en noir sur le fond clair (l'or d'Afrikaan Locks et la goutte turquoise de
    Dry Monday ne sont donc pas en couleur). À confirmer avec les marques si besoin.
  - Le fichier d'Afrikaan Locks est petit (170 px de large) : il peut paraître un peu flou sur un écran
    très net. Un fichier SVG ou plus grand réglerait ça.
- **« Trois temps » de la page Comment ça marche** (`src/components/Methode.astro`) : les trois schémas (« Votre
  compte Meta » avec Gagnante / S'essouffle / À remplacer, « Batch du vendredi », « Une recette,
  réutilisée ») illustrent le texte, sans chiffre. Le titre est « Trois temps. Chaque semaine. ». À relire.
- **Couleurs** : les couleurs du thème sont réglées dans `src/styles/tokens.css`.
- **Section « Réalisations » de l'accueil** (liste `pubs`) : à votre demande, elle remplace le mur de
  créas incliné. Titre : « Voilà à quoi ressemblent des pubs qu'on désire. » (accord corrigé). Elle suit
  votre capture de référence : étiquette sombre, titre à gauche, flèches, grandes cartes blanches à faire
  défiler. Choix faits, à confirmer :
  - les titres des cartes (« Le masque visage », « L'huile anti-chute »…) sont de moi : ils décrivent ce
    qu'on voit, sans nom de marque. À remplacer par vos noms dans `pubs` → `titre` ;
  - votre référence affiche des chiffres par projet (« +15 % »). Je n'en ai mis aucun : chaque carte
    donne le format et l'emplacement de la pub, qui sont vérifiables ;
  - les filtres ne sont plus sur l'accueil, seulement sur la page Réalisations ;
  - sur la page Réalisations, la même section porte l'étiquette « Les pubs ».
  Même réserve que pour le hero : chaque marque visible doit être d'accord.
- **Schémas des volets « Le problème »** (`probleme` dans `src/pages/a-propos.astro`) : les lignes
  (« Votre pub gagnante », « Rien en attente », « Coût par achat : en hausse »…) illustrent le texte,
  sans chiffre. À relire.
- **Schémas des volets « Ce que contient un batch »** (`offre.inclus`) : les lignes reprennent vos
  textes. À confirmer : « 9:16 : Stories et Reels », « 4:5 : Fil », « 1:1 : Carré », et « Supports : sans limite ».
- **Volets en couleur** : le brief demandait un seul accent. Les volets fermés utilisent le vert, le
  jaune et l'orange du hero.
- **Titres réécrits** : « Vos pubs s'essoufflent. Plus vite que vous ne les remplacez. » et
  « Ce que contient un batch. Tout est prêt à publier. », avec la question « Avez-vous assez de
  nouvelles créas pour tenir le rythme ? ».
- **Seuils du calculateur** : 500 € par jour tombe dans Batch 600, 800 € dans Batch 1000.

## Passer le site sur iconflow.fr

Le domaine est géré chez IONOS. Deux lignes à changer dans IONOS → Domaines → iconflow.fr → DNS :

| Type | Nom | Valeur actuelle | Nouvelle valeur |
|---|---|---|---|
| A | `@` | `162.159.140.166` | `2.24.52.203` |
| CNAME | `www` | `lunar.dns-parking.com` | `iconflow.fr` |

- Ne touchez pas à la ligne MX (`smtp.google.com`) : elle fait fonctionner vos e-mails.
- L'ancien site, avec toutes ses pages (dont `/merci`), ne sera plus visible à cette adresse.
- Une fois les lignes changées, il reste à déclarer le domaine sur le serveur pour activer le HTTPS.

## 4. Informations vues sur votre ancien site

Relevées sur icon-flow.fr. Pour les corriger : `src/config/site.ts`.

- E-mail et Instagram : repris à votre demande (`contact@iconflow.fr`, `icon_flow.fr`).
- Entité (reprise dans les mentions légales) : Icon Flow LLC, Wyoming, n° 2026-002051366, 1309 Coffeen Avenue STE 1200, Sheridan, WY 82801
- Directeur de la publication (repris) : Ibrahima Gassama

L'ancien lien de prise de rendez-vous ouvrait un appel de 30 minutes. Il n'a pas été repris : le
nouveau parcours annonce un appel de 15 minutes.

## 5. Vérifier qu'aucun emplacement n'est visible

```bash
npm run build && grep -rl "\[À REMPLIR" dist
```

La commande ne doit rien afficher.
