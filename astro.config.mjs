import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// L'adresse du site sert au sitemap, aux liens canoniques et à Open Graph.
export default defineConfig({
  site: 'https://iconflow.fr',
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'auto' },
  // Anciennes adresses, et /services/ qui n'a pas de page propre
  redirects: {
    '/offre': '/services/fresh-batch/',
    '/services': '/services/fresh-batch/',
  },
  integrations: [
    sitemap({
      // Les cas encore vides (fichiers cas-1.md … cas-4.md) restent hors du sitemap.
      filter: (page) => !/\/realisations\/cas-\d+\/$/.test(page),
    }),
  ],
});
