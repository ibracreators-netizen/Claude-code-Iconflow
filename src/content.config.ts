import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/*
 * Cas clients : un fichier .md par cas dans src/content/cas/.
 * Le nom du fichier donne l'adresse de la page (ex. ma-marque.md → /realisations/ma-marque/).
 * Modèle à copier : src/content/cas/modele.txt.
 * Tout champ laissé vide affiche un emplacement « [À REMPLIR] ».
 */
const cas = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/cas' }),
  schema: z.object({
    ordre: z.number().default(99),
    marque: z.string().default(''),
    categorie: z.enum(['skincare', 'haircare']),
    resume: z.string().default(''),
    contexte: z.string().default(''),
    angles: z.array(z.string()).default([]),
    // Trois indicateurs, ex. { libelle: 'CPA', valeur: '…' }
    indicateurs: z
      .array(z.object({ libelle: z.string(), valeur: z.string().default('') }))
      .default([]),
    resultats: z.string().default(''),
    // Petite étiquette à côté de la catégorie, ex. « Visuels test ». Vide pour un vrai cas client.
    statut: z.string().default(''),
    // Images 4:5, fichiers dans public/creas/<marque>/ (avec une version « -540 » plus légère)
    visuels: z.array(z.object({ image: z.string(), alt: z.string() })).default([]),
    // Vidéos, montrées dans un téléphone
    videos: z
      .array(
        z.object({
          interface: z.enum(['story-instagram', 'fil-instagram', 'reel', 'fil-facebook', 'story-facebook']),
          video: z.string(),
          poster: z.string(),
          alt: z.string(),
        }),
      )
      .default([]),
  }),
});

/*
 * Témoignages : un fichier .md par témoignage dans src/content/temoignages/.
 * Le texte du témoignage est le corps du fichier.
 */
const temoignages = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/temoignages' }),
  schema: z.object({
    ordre: z.number().default(99),
    nom: z.string().default(''),
    role: z.string().default(''),
    marque: z.string().default(''),
    photo: z.string().default(''),
    video: z.string().default(''),
    // Identifiant d'une vidéo YouTube (lue seulement après un clic)
    youtube: z.string().default(''),
    poster: z.string().default(''),
    etiquette: z.string().default(''),
    citation: z.string().default(''),
    // Avis écrit repris d'une plateforme d'avis : titre, plateforme, date, note sur 5
    titre: z.string().default(''),
    source: z.string().default(''),
    date: z.string().default(''),
    note: z.number().default(0),
  }),
});

export const collections = { cas, temoignages };
