/*
 * Questions fréquentes. Une question dont la réponse est vide ('') n'est pas affichée.
 * - faq : Fresh Batch (page FAQ et page Fresh Batch)
 * - faqWatch : Watch my Brand (page FAQ et page Watch my Brand)
 * - faqAccueil : la sélection montrée sur l'accueil
 */
import { site, prix } from './site';

export interface Question {
  question: string;
  reponse: string;
  accueil?: boolean; // true = aussi sur l'accueil
}

const { offre, watch } = site;
const concepts = offre.paliers.map((p) => p.concepts);

const difference: Question = {
  question: 'Quelle différence entre Fresh Batch et Watch my Brand ?',
  reponse:
    'Fresh Batch, ce sont des pubs pour votre compte Meta. Watch my Brand, ce sont des posts et des stories pour votre Instagram.',
  accueil: true,
};

const questions: Question[] = [
  {
    question: 'Qu’est-ce que je reçois chaque semaine avec Fresh Batch ?',
    reponse: `Un batch de ${Math.min(...concepts)} à ${Math.max(...concepts)} nouveaux concepts selon votre palier, plus des déclinaisons de vos pubs gagnantes. Tout arrive le ${offre.jourLivraison}, en 9:16, 4:5 et 1:1, avec le texte de la pub.`,
    accueil: true,
  },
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
  },
  {
    question: 'Que se passe-t-il si le batch est en retard ?',
    reponse: 'La semaine est offerte : on vous livre en plus un batch du même volume.',
  },
  {
    question: 'Puis-je demander des retouches ?',
    reponse: 'Oui. Un tour de retouches par créa est compris, traité sous 48 heures.',
  },
  {
    question: 'Puis-je changer de palier ?',
    reponse: 'Oui, au mois suivant.',
  },
  {
    question: 'Puis-je arrêter Fresh Batch ?',
    reponse: 'Oui, à la fin du mois en cours, sans frais.',
    accueil: true,
  },
  {
    question: 'Les créas respectent-elles les règles Meta et cosmétiques ?',
    reponse:
      'Oui, on écrit dans le cadre des règles publicitaires de Meta et des allégations cosmétiques. Vous validez chaque texte.',
  },
  {
    question: 'À qui appartiennent les créas ?',
    reponse: 'À vous, sans limite de durée.',
    accueil: true,
  },
  {
    question: 'Vous travaillez seulement en français ?',
    reponse: '', // à compléter : langues de production
  },
];

// Réponses tirées de la plaquette Watch my Brand
const questionsWatch: Question[] = [
  {
    question: 'Qu’est-ce que je reçois chaque semaine avec Watch my Brand ?',
    reponse: '4 posts premium avec leur description. En bonus : 3 séquences de stories.',
  },
  {
    question: 'Qui publie les posts ?',
    reponse: 'Vous. Chaque post arrive avec sa description, prête à copier. Vous postez en 3 minutes.',
  },
  {
    question: 'Les posts ressembleront-ils à ma marque ?',
    reponse:
      'Oui. On reprend l’exigence des grandes maisons : lumière, mise en scène, mise en page. On garde votre DA, vos couleurs et votre univers.',
  },
  {
    question: 'Combien coûte Watch my Brand ?',
    reponse: `${prix(watch.prix)} par mois. Le prix est fixe.`,
  },
  difference,
  {
    question: 'Comment commencer ?',
    reponse: `Écrivez-nous à ${site.email}. On fixe un appel de 15 minutes.`,
  },
];

const remplies = (liste: Question[]) => liste.filter((q) => q.reponse);
export const faq = remplies(questions);
export const faqWatch = remplies(questionsWatch);
export const faqAccueil = remplies([difference, ...questions]).filter((q) => q.accueil);
