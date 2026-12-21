/*
 * Questions fréquentes. Une réponse vide ('') affiche « [À REMPLIR] ».
 * accueil: true = la question apparaît aussi dans la FAQ courte de l'accueil.
 */
export const faq = [
  {
    question: 'Faut-il connecter mon compte Meta ?',
    reponse: 'Oui, en lecture seule. On voit les résultats, on ne touche à rien.',
    accueil: true,
  },
  {
    question: 'Vous gérez nos campagnes ?',
    reponse:
      'Non. Vous gardez la main sur votre compte et vos budgets. Vous ou votre media buyer mettez les pubs en ligne.',
    accueil: true,
  },
  {
    question: 'Vous garantissez un ROAS ?',
    reponse:
      'Non. Personne ne le peut honnêtement. On garantit le rythme, et on décline ce qui marche chez vous.',
    accueil: true,
  },
  {
    question: 'Que se passe-t-il si le batch est en retard ?',
    reponse: 'La semaine est offerte : on vous livre en plus un batch du même volume.',
    accueil: true,
  },
  {
    question: 'Puis-je changer de palier ?',
    reponse: 'Oui, au mois suivant.',
    accueil: false,
  },
  {
    question: 'Puis-je arrêter ?',
    reponse: 'Oui, à la fin du mois en cours, sans frais.',
    accueil: true,
  },
  {
    question: 'Les créas respectent-elles les règles Meta et cosmétiques ?',
    reponse:
      'Oui, on écrit dans le cadre des règles publicitaires de Meta et des allégations cosmétiques. Vous validez chaque texte.',
    accueil: false,
  },
  {
    question: 'À qui appartiennent les créas ?',
    reponse: 'À vous, sans limite de durée.',
    accueil: false,
  },
  {
    question: 'Vous travaillez seulement en français ?',
    reponse: '', // À REMPLIR : langues de production
    aRemplir: 'réponse sur les langues de production',
    accueil: false,
  },
];
