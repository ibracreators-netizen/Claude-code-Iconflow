/*
 * FICHIER UNIQUE DE CONFIGURATION — IconFlow
 * Tout ce qui concerne l'offre, les prix, les boutons, les liens et les
 * coordonnées se change ici, et nulle part ailleurs.
 *
 * Une valeur vide ('' ou []) fait apparaître sur le site un emplacement
 * visible « [À REMPLIR : …] ». La liste complète est dans A-REMPLIR.md.
 */

export const site = {
  nom: 'IconFlow',
  url: 'https://iconflow.fr',
  langue: 'fr',

  positionnement:
    'IconFlow, le studio créatif des marques skincare et haircare. Des créas Meta fraîches chaque semaine, et vos gagnantes déclinées, pour ne plus jamais manquer de pubs qui marchent.',
  descriptionCourte:
    'Un batch de nouvelles pubs Meta livré chaque vendredi et vos gagnantes déclinées, pour les marques skincare et haircare.',
  nonGarantie:
    "IconFlow ne garantit aucun niveau de chiffre d'affaires, de ROAS ou de coût d'acquisition.",

  // Logo : déposez le fichier dans public/brand/ puis indiquez son chemin,
  // par exemple '/brand/logo.svg'. Vide = pictogramme + nom en texte.
  logo: '',

  // Coordonnées
  email: 'contact@iconflow.fr',
  reseaux: [{ nom: 'Instagram', url: 'https://www.instagram.com/icon_flow.fr/' }] as { nom: string; url: string }[],

  // Logos des marques clientes (fichiers dans public/logos-clientes/), avec leur accord.
  // Pour en ajouter un : { nom: 'Nom de la marque', fichier: '/logos-clientes/marque.svg' }
  // Le premier écran est sombre : les logos sont des fichiers blancs sur fond transparent.
  logosClientes: [
    { nom: 'Doux Cachemire', fichier: '/logos-clientes/doux-cachemire.png', echelle: 1.3 },
    { nom: 'Afrikaan Locks', fichier: '/logos-clientes/afrikaan-locks.png' },
    { nom: 'Kōya Paris', fichier: '/logos-clientes/koya-paris.png' },
    { nom: 'Dry Monday', fichier: '/logos-clientes/dry-monday.png' },
  ] as { nom: string; fichier: string; echelle?: number }[], // echelle : pour grossir ou réduire un logo (1 = normal)

  // Équipe (photos dans public/equipe/).
  // Exemple : { nom: 'Prénom Nom', role: 'Stratège créatif', photo: '/equipe/prenom.webp' }
  // Vide = la section « L'équipe » n'est pas affichée.
  equipe: [] as { nom: string; role: string; photo: string }[],

  liens: {
    agenda: '', // lien de réservation de l'appel de 15 minutes. Vide = « on vous écrit pour fixer l'appel »
    lab: '', // adresse d'IconFlow Lab. Vide = bouton « Nous écrire » (e-mail)
  },

  // IconFlow Studio : l'espace en ligne des marques clientes
  studio: {
    nom: 'IconFlow Studio',
    texte:
      'Chaque marque cliente a accès à IconFlow Studio, son espace en ligne. Vous y retrouvez vos batchs, vous commentez et vous validez.',
    acces: "L'accès est compris dans les trois paliers, pendant toute la durée de votre abonnement.",
    // À CONFIRMER : ce que vos clients font réellement dans le Studio
    points: [
      {
        titre: 'Votre dossier de marque',
        texte: 'Vos produits, votre ton et vos règles d’allégations, réunis une fois pour toutes.',
      },
      {
        titre: 'Les angles et les briefs de la semaine',
        texte: 'Vous voyez ce que nous préparons avant le vendredi.',
      },
      {
        titre: 'Vos batchs, semaine après semaine',
        texte: 'Vidéos, statics et textes de pub, classés et prêts à récupérer.',
      },
      {
        titre: 'Vos retours, créa par créa',
        texte: 'Vous commentez, nous retouchons sous 48 h, vous validez.',
      },
    ],
    // Adresse de connexion pour les clients (facultatif). Vide = aucun lien affiché.
    lien: '',
    libelleLien: 'Ouvrir IconFlow Studio',
  },

  // ————— PUBS (section « Réalisations » de l'accueil et page Réalisations) —————
  // Pour ajouter une pub : déposer le fichier dans public/creas/, puis ajouter une ligne ici.
  //   image     = le visuel (pour une vidéo : sa première image)
  //   titre     = le nom court affiché sur la carte
  //   video     = le fichier mp4, pour une vidéo hébergée sur le site
  //   youtube   = l'identifiant YouTube, pour une vidéo hébergée sur YouTube (video reste vide)
  //   categorie = 'skincare' ou 'haircare'
  //   alt       = ce que montre la pub, en une phrase
  // Les proportions (9:16, 4:5, 1:1) sont lues dans le fichier, rien à indiquer.
  pubs: [
    {
      image: '/creas/iconflow/video-masque.webp',
      titre: 'Le masque visage',
      video: '/creas/iconflow/video-masque.mp4',
      youtube: '',
      categorie: 'skincare',
      alt: 'Pub vidéo skincare : une femme applique un masque sur son visage',
    },
    {
      image: '/creas/iconflow/video-creme.webp',
      titre: 'La crème, décor doré',
      video: '',
      youtube: '_gw0kt2AINg',
      categorie: 'skincare',
      alt: 'Pub vidéo skincare : un pot de crème dans un décor doré',
    },
    {
      image: '/creas/iconflow/static-chute.webp',
      titre: 'L’huile anti-chute',
      video: '',
      youtube: '',
      categorie: 'haircare',
      alt: 'Pub static haircare : une huile contre la chute de cheveux',
    },
    {
      image: '/creas/iconflow/video-hydrate.webp',
      titre: 'Le massage au sérum',
      video: '',
      youtube: 'k2UkcgYXSKg',
      categorie: 'skincare',
      alt: 'Pub vidéo skincare : une femme masse ses joues avec un sérum',
    },
    {
      image: '/creas/iconflow/video-boucles.webp',
      titre: 'Le soin boucles, en rayon',
      video: '',
      youtube: 'ldBFOxMWyOI',
      categorie: 'haircare',
      alt: 'Pub vidéo haircare : une femme présente un soin pour boucles dans un rayon de magasin',
    },
    {
      image: '/creas/iconflow/static-avant-apres.webp',
      titre: 'Boucles : avant, après',
      video: '',
      youtube: '',
      categorie: 'haircare',
      alt: 'Pub static haircare : boucles avant et après',
    },
    {
      image: '/creas/iconflow/video-eclat.webp',
      titre: 'Le soin sur la joue',
      video: '/creas/iconflow/video-eclat.mp4',
      youtube: '',
      categorie: 'skincare',
      alt: 'Pub vidéo skincare : une femme applique un soin sur sa joue',
    },
    {
      image: '/creas/iconflow/video-collagene.webp',
      titre: 'Le sérum anti-âge, animé',
      video: '',
      youtube: 'MihIxNwjX6c',
      categorie: 'skincare',
      alt: 'Pub vidéo skincare : présentation animée d’un sérum anti-âge',
    },
    {
      image: '/creas/iconflow/static-brillance.webp',
      titre: 'La gamme brillance',
      video: '',
      youtube: '',
      categorie: 'haircare',
      alt: 'Pub static haircare : une gamme de soins pour la brillance',
    },
    {
      image: '/creas/iconflow/video-serum.webp',
      titre: 'La présentation du sérum',
      video: '/creas/iconflow/video-serum.mp4',
      youtube: '',
      categorie: 'skincare',
      alt: 'Pub vidéo skincare : une femme présente un sérum',
    },
    {
      image: '/creas/iconflow/video-duo.webp',
      titre: 'Le test à deux',
      video: '',
      youtube: '75OgdpOggnI',
      categorie: 'skincare',
      alt: 'Pub vidéo skincare : deux femmes testent un soin du teint',
    },
    {
      image: '/creas/iconflow/static-rituel.webp',
      titre: 'Le rituel cheveux',
      video: '',
      youtube: '',
      categorie: 'haircare',
      alt: 'Pub static haircare : un rituel de soins pour cheveux',
    },
    {
      image: '/creas/iconflow/video-rougeurs.webp',
      titre: 'Le sérum sur le front',
      video: '',
      youtube: 'p9Cc9e_JLJs',
      categorie: 'skincare',
      alt: 'Pub vidéo skincare : une femme applique un sérum sur son front',
    },
    {
      image: '/creas/iconflow/video-fini.webp',
      titre: 'Le flacon face caméra',
      video: '',
      youtube: 'PDkXfzLEP5M',
      categorie: 'skincare',
      alt: 'Pub vidéo skincare : une femme présente un flacon de sérum face caméra',
    },
  ],

  // Envoi du formulaire d'éligibilité
  formulaire: {
    // Adresse d'un webhook (GoHighLevel, Formspree, autre). Vide = non utilisé.
    url: '',
    // Script PHP d'envoi par e-mail (fonctionne sur Hostinger). false = désactivé.
    scriptPhp: true,
    // Adresse qui reçoit les demandes. Vide = l'adresse « email » ci-dessus.
    destinataire: '',
    // Expéditeur technique des e-mails (doit être une adresse du domaine).
    expediteur: 'no-reply@iconflow.fr',
  },

  boutons: {
    principal: 'Vérifier si ma marque est éligible',
    menu: 'Vérifier mon éligibilité',
    tarifs: 'Voir les tarifs',
    palier: 'Choisir ce palier',
    agenda: 'Réserver mon appel de 15 minutes',
    lab: 'Découvrir IconFlow Lab',
  },

  menu: [
    { nom: 'Réalisations', url: '/realisations/' },
    // Une entrée avec « pages » ouvre un sous-menu.
    {
      nom: 'Services',
      url: '/services/',
      pages: [
        { nom: 'Fresh Batch', url: '/services/fresh-batch/' },
        { nom: 'Watch my Brand', url: '/services/watch-my-brand/' },
      ],
    },
    { nom: 'Comment ça marche', url: '/methode/' },
    { nom: 'À propos', url: '/a-propos/' },
    { nom: 'FAQ', url: '/faq/' },
  ],

  // ————— SERVICE « WATCH MY BRAND » —————
  // Textes repris de la plaquette du service.
  watch: {
    nom: 'Watch my Brand',
    accroche: '4 posts premium par semaine, pensés pour rendre votre marque désirable.',
    prix: 800, // euros par mois
    prixTexte: 'Un Instagram de grande marque, pour un prix fixe chaque mois.',
    constat: [
      'Un feed qui ne fait pas « grande marque » inspire moins confiance.',
      'Et moins de confiance, c’est moins de ventes.',
    ],
    methode: [
      {
        titre: 'Ce qu’on reprend',
        texte: 'L’exigence des grandes maisons : lumière, mise en scène, mise en page.',
      },
      { titre: 'Ce qu’on garde', texte: 'Votre DA, vos couleurs, votre univers.' },
    ],
    resume: [
      { titre: 'Un feed qui inspire confiance', texte: '4 posts premium chaque semaine.' },
      { titre: 'Une marque plus désirable', texte: 'Chaque post est pensé pour donner envie.' },
      { titre: 'Le niveau des grandes marques', texte: 'Leurs codes, dans votre DA et votre univers.' },
      { titre: 'Zéro temps perdu', texte: 'Descriptions fournies : vous postez en 3 minutes chrono.' },
    ],
    bonus: '3 séquences de stories par semaine.',
  },

  // ————— L'OFFRE (service « Fresh Batch ») —————
  offre: {
    nom: 'Fresh Batch',
    jourLivraison: 'vendredi',
    seuilJour: 300, // budget pub minimum, en euros par jour
    calculateur: { min: 150, max: 1200, pas: 50, defaut: 600, joursParMois: 30 },

    paliers: [
      {
        id: 'batch-300',
        nom: 'Batch 300',
        cible: '300 à 500 € par jour',
        budgetMin: 300, // inclus
        budgetMax: 500, // exclu
        concepts: 5,
        declinaisons: 2,
        prix: 1490,
        misEnAvant: false,
      },
      {
        id: 'batch-600',
        nom: 'Batch 600',
        cible: '500 à 800 € par jour',
        budgetMin: 500,
        budgetMax: 800,
        concepts: 9,
        declinaisons: 3,
        prix: 2490,
        misEnAvant: true,
      },
      {
        id: 'batch-1000',
        nom: 'Batch 1000',
        cible: '800 € par jour et plus',
        budgetMin: 800,
        budgetMax: null,
        concepts: 14,
        declinaisons: 4,
        prix: 3490,
        misEnAvant: false,
      },
    ],

    // Chaque bloc : « court » = nom du volet fermé ; « lignes » et « statut » = le petit
    // schéma affiché dans le volet ouvert, sur la page Fresh Batch.
    inclus: [
      {
        court: 'Vidéos et statics',
        titre: 'Vidéos et statics',
        texte: 'Le mix entre vidéos et statics se choisit chaque mois, selon ce qui marche sur votre compte.',
        lignes: [
          { image: '/creas/iconflow/video-masque.webp', titre: 'Vidéo', sous: 'Concept neuf' },
          { image: '/creas/iconflow/static-avant-apres.webp', titre: 'Static', sous: 'Concept neuf' },
          { image: '/creas/iconflow/static-brillance.webp', titre: 'Déclinaison', sous: "D'une pub gagnante" },
        ],
        statut: { nom: 'Le mix', valeur: 'choisi chaque mois' },
      },
      {
        court: '3 hooks',
        titre: '3 hooks par vidéo',
        texte: 'Chaque vidéo arrive avec trois débuts différents, pour tester sans attendre le batch suivant.',
        lignes: [
          { titre: 'Hook 1', sous: 'Même vidéo, premier début' },
          { titre: 'Hook 2', sous: 'Même vidéo, deuxième début' },
          { titre: 'Hook 3', sous: 'Même vidéo, troisième début' },
        ],
        statut: { nom: 'Par vidéo', valeur: '3 hooks' },
      },
      {
        court: '3 formats',
        titre: '3 formats, prêts à publier',
        texte: 'Chaque créa est livrée en 9:16, 4:5 et 1:1, avec le texte de la pub Meta.',
        lignes: [
          { forme: '9:16', titre: '9:16', sous: 'Stories et Reels' },
          { forme: '4:5', titre: '4:5', sous: 'Fil' },
          { forme: '1:1', titre: '1:1', sous: 'Carré' },
          { titre: 'Texte de la pub', sous: 'Livré avec chaque créa' },
        ],
        statut: { nom: 'Prêt à publier', valeur: 'sur Meta' },
      },
      {
        court: 'Stratège créatif',
        titre: 'Un stratège créatif',
        texte: 'Il calcule votre ROAS de rentabilité au démarrage, lit votre compte Meta chaque lundi en lecture seule, choisit les angles de la semaine et décline vos gagnantes.',
        lignes: [
          { titre: 'Au démarrage', sous: 'Votre ROAS de rentabilité' },
          { titre: 'Chaque lundi', sous: 'Lecture de votre compte Meta' },
          { titre: 'Chaque semaine', sous: 'Angles choisis, gagnantes déclinées' },
        ],
        statut: { nom: 'Accès', valeur: 'lecture seule' },
      },
      {
        court: 'Retouches',
        titre: 'Un tour de retouches',
        texte: 'Un tour de retouches par créa, traité sous 48 heures.',
        lignes: [
          { titre: 'Votre retour', sous: 'Créa par créa' },
          { titre: 'Retouche', sous: 'Traitée sous 48 heures' },
          { titre: 'Version finale', sous: 'Prête à publier' },
        ],
        statut: { nom: 'Délai', valeur: '48 heures' },
      },
      {
        court: "Droits d'usage",
        titre: "Droits d'usage illimités",
        texte: 'Les créas sont à vous, sans limite de durée ni de support.',
        lignes: [
          { titre: 'Vos créas', sous: 'Elles sont à vous' },
          { titre: 'Durée', sous: 'Sans limite' },
          { titre: 'Supports', sous: 'Sans limite' },
        ],
        statut: { nom: "Droits d'usage", valeur: 'illimités' },
      },
    ],

    recette: 'Chaque pub qui marche devient une recette réutilisable.',

    garantie: {
      titre: 'Votre batch le vendredi. Sinon, la semaine est offerte.',
      texte:
        'Si votre batch arrive en retard, nous vous livrons en plus un batch du même volume. La compensation se fait toujours en créas, jamais en euros. Le compteur démarre quand vous validez les angles le lundi.',
    },
    sansEngagement: {
      titre: 'Sans engagement.',
      texte: 'Vous arrêtez quand vous voulez, à la fin du mois en cours.',
      detail: 'Paiement au mois. Changement de palier possible au mois suivant.',
    },

    bonus: [
      {
        titre: 'Audit créatif offert',
        texte: 'Nous analysons vos 10 pubs actives et celles de 3 concurrents, et nous listons les angles qui manquent à votre compte.',
      },
      {
        titre: 'Accès à IconFlow Lab',
        texte: "L'accès à la communauté IconFlow Lab est compris pendant toute la durée de votre abonnement.",
      },
      {
        titre: "Banque d'angles beauté",
        texte: 'Une bibliothèque d’angles propres au skincare et au haircare, dans laquelle nous puisons chaque semaine.',
      },
    ],

    campagnes: 'Nous ne gérons pas vos campagnes. Vous ou votre media buyer mettez les pubs en ligne.',

    lab: {
      nom: 'IconFlow Lab',
      prix: 49,
      texte:
        'Votre marque dépense moins de 300 € par jour en pub ? IconFlow Lab est notre communauté pour les marques qui démarrent, à 49 € par mois.',
    },
  },

  // Options du champ « budget pub par jour » du formulaire
  budgets: [
    { valeur: 'moins-de-300', nom: 'Moins de 300 €', eligible: false },
    { valeur: '300-500', nom: '300 à 500 €', eligible: true },
    { valeur: '500-800', nom: '500 à 800 €', eligible: true },
    { valeur: '800-et-plus', nom: '800 € et plus', eligible: true },
  ],

  // Identité légale (mentions légales et confidentialité)
  legal: {
    // Repris des mentions légales de l'ancien site : à confirmer.
    raisonSociale: 'Icon Flow LLC',
    formeJuridique: 'Limited Liability Company (LLC), État du Wyoming, États-Unis',
    adresse: '1309 Coffeen Avenue STE 1200, Sheridan, WY 82801, États-Unis',
    immatriculation: 'N° 2026-002051366 (Wyoming)',
    directeurPublication: 'Ibrahima Gassama',
    telephone: '', // facultatif
    hebergeur: {
      nom: 'Hostinger International Ltd', // à confirmer
      adresse: '61 Lordou Vironos Street, 6023 Larnaca, Chypre', // à confirmer
      site: 'https://www.hostinger.fr',
    },
    dureeConservation: '3 ans après le dernier contact',
    // Outils qui reçoivent les demandes (CRM, agenda en ligne), avec leur pays d'hébergement. Vide = aucun.
    outils: '',
    miseAJour: '23 décembre 2026',
  },
};

export type Palier = (typeof site.offre.paliers)[number];

/** Affiche un prix : 1490 → « 1 490 € » */
export const prix = (n: number) => n.toLocaleString('fr-FR').replace(/\u202f/g, '\u00a0') + '\u00a0€';

/** Palier recommandé pour un budget pub par jour (null sous le seuil). */
export function palierPour(budgetJour: number): Palier | null {
  const p = site.offre.paliers;
  return (
    p.find((x) => budgetJour >= x.budgetMin && (x.budgetMax === null || budgetJour < x.budgetMax)) ?? null
  );
}
