/*
 * Questions fréquentes. Une question dont la réponse est vide ('') n'est pas affichée.
 */
const questions = [
  {
    question: 'Faut-il connecter mon compte Meta ?',
    reponse: 'Oui, en lecture seule. On voit les résultats, on ne touche à rien.',
  },
  {
    question: 'Vous gérez nos campagnes ?',
    reponse:
      'Non. Vous gardez la main sur votre compte et vos budgets. Vous ou votre media buyer mettez les pubs en ligne.',
  },
  {
    question: 'Vous garantissez un ROAS ?',
    reponse:
      'Non. Personne ne le peut honnêtement. On garantit le rythme, et on décline ce qui marche chez vous.',
  },
  {
    question: 'Que se passe-t-il si le batch est en retard ?',
    reponse: 'La semaine est offerte : on vous livre en plus un batch du même volume.',
  },
  {
    question: 'Puis-je changer de palier ?',
    reponse: 'Oui, au mois suivant.',
  },
  {
    question: 'Puis-je arrêter ?',
    reponse: 'Oui, à la fin du mois en cours, sans frais.',
  },
  {
    question: 'Les créas respectent-elles les règles Meta et cosmétiques ?',
    reponse:
      'Oui, on écrit dans le cadre des règles publicitaires de Meta et des allégations cosmétiques. Vous validez chaque texte.',
  },
  {
    question: 'À qui appartiennent les créas ?',
    reponse: 'À vous, sans limite de durée.',
  },
  {
    question: 'Vous travaillez seulement en français ?',
    reponse: '', // à compléter : langues de production
  },
];

export const faq = questions.filter((q) => q.reponse);
